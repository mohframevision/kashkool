using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

/// The full copy in a second place: one zip of all pages per day, and every picture and file beside them.
/// Nothing in it is ever overwritten by something older, and a file removed here stays there.
static partial class Backup
{
    /// At: when the last good copy began. Since: when the place was chosen.
    record Info(string Folder, long At, long Since, int Missed);
    static string StatePath => Path.Combine(Store.Root, "backup.json");
    static Info? info;
    static string[] offers = [];
    static Task? busy;
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    [GeneratedRegex(@"^\d{4}-\d\d-\d\d\.zip$")] private static partial Regex DayRx();

    public static void Init()
    {
        try { info = JsonSerializer.Deserialize<Info>(File.ReadAllText(StatePath)); if (string.IsNullOrEmpty(info?.Folder)) info = null; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { }
    }
    static void Keep(Info? i)
    {
        info = i;
        if (i is null) { File.Delete(StatePath); return; }
        File.WriteAllText(StatePath + ".tmp", JsonSerializer.Serialize(i));
        File.Move(StatePath + ".tmp", StatePath, true);
    }

    // Every save and every new file renames something into these folders, which stamps them.
    static bool Changed(Info i) => i.Missed > 0 || new[] { Store.Pages, Store.Assets }.Any(d => new DateTimeOffset(Directory.GetLastWriteTimeUtc(d)).ToUnixTimeMilliseconds() > i.At);
    public static bool Due() => info is { } i && busy is null && Now - i.At > (Program.Test ? 1500 : 3_600_000) && Changed(i) && Directory.Exists(i.Folder);
    public static bool Late() => info is { } i && Now - Math.Max(i.At, i.Since) > 7 * 86_400_000L && Changed(i);
    public static object Status() => info is not { } i ? new { folder = "" } : new
    {
        folder = i.Folder, at = i.At, missed = i.Missed, here = Directory.Exists(i.Folder), busy = busy is not null, changed = Changed(i),
        same = string.Equals(Path.GetPathRoot(i.Folder), Path.GetPathRoot(Store.Root), StringComparison.OrdinalIgnoreCase),
    };

    public static void Choose(string folder)
    {
        var mine = $"Kashkool backup ({Environment.MachineName})"; // two computers may share one disk
        var to = Path.GetFileName(folder.TrimEnd('\\')) == mine ? folder : Path.Combine(folder, mine);
        if ((Path.GetFullPath(to) + "\\").StartsWith(Path.GetFullPath(Store.Root) + "\\", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("inside");
        Directory.CreateDirectory(Path.Combine(to, "assets"));
        Keep(new(to, 0, Now, 0));
    }
    public static void Stop() => Keep(null);

    /// `queue` runs a job between two saves. Only the pages need that, and only for the moment it takes to pack them on this disk.
    public static Task Run(Func<Action, Task> queue, Action<int, int> progress)
    {
        if (busy is not null) return busy;
        return busy = Go();
        async Task Go()
        {
            try { await Task.Run(() => Work(queue, progress)); } finally { busy = null; }
        }
    }
    static async Task Work(Func<Action, Task> queue, Action<int, int> progress)
    {
        var i = info ?? throw new InvalidOperationException("no place");
        // Never made here: if the disk is away, its letter may belong to another one.
        if (!Directory.Exists(i.Folder)) throw new DirectoryNotFoundException(i.Folder);
        var at = Now;
        var pack = Path.Combine(Store.Root, "backup.zip.tmp");
        try
        {
            await queue(() => Store.ZipPages(pack));
            // Files first: a page in the copy never points to a picture that is not there yet.
            var missed = CopyMissing(Store.Assets, Path.Combine(i.Folder, "assets"), progress);
            var to = Path.Combine(i.Folder, DateTime.Now.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) + ".zip");
            File.Copy(pack, to + ".tmp", true);
            File.Move(to + ".tmp", to, true);
            foreach (var old in Days(i.Folder).Skip(30)) File.Delete(old);
            if (info?.Folder == i.Folder) Keep(i with { At = at, Missed = missed });
        }
        finally { File.Delete(pack); }
    }

    /// Files never change once they are in the library, so only missing ones travel. Returns how many could not be copied.
    static int CopyMissing(string from, string to, Action<int, int> progress)
    {
        Directory.CreateDirectory(to);
        var have = new DirectoryInfo(to).EnumerateFiles().ToDictionary(f => f.Name, f => f.Length, StringComparer.OrdinalIgnoreCase);
        var list = new DirectoryInfo(from).EnumerateFiles().Where(f => Store.AssetRx().IsMatch(f.Name) && !(have.TryGetValue(f.Name, out var n) && n == f.Length)).ToArray();
        var missed = 0;
        for (var k = 0; k < list.Length; k++)
        {
            progress(k, list.Length);
            var dest = Path.Combine(to, list[k].Name);
            try { File.Copy(list[k].FullName, dest + ".tmp", true); File.Move(dest + ".tmp", dest, true); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                missed++;
                try { File.Delete(dest + ".tmp"); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { }
                if (!Directory.Exists(to)) throw;
            }
        }
        return missed;
    }

    static IEnumerable<string> Days(string folder) => Directory.EnumerateFiles(folder, "*.zip").Where(f => DayRx().IsMatch(Path.GetFileName(f))).OrderByDescending(Path.GetFileName);

    /// The days one can go back to: in the second place and in this computer's own daily copies, or in a folder the owner points at.
    public static object Offers(string? folder)
    {
        string[] places = folder is null ? [info?.Folder ?? "", Store.Backups]
            : [folder, .. Directory.Exists(folder) ? Directory.EnumerateDirectories(folder, "*", new EnumerationOptions { IgnoreInaccessible = true }) : []];
        var all = new List<string>();
        foreach (var p in places)
            try { if (Directory.Exists(p)) all.AddRange(Days(p)); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        offers = [.. all.OrderByDescending(Path.GetFileName)];
        return offers.Select((f, n) => new { n, day = Path.GetFileNameWithoutExtension(f), here = Path.GetDirectoryName(f) == Store.Backups, from = Path.GetFileName(Path.GetDirectoryName(f)) });
    }

    /// Adds what is missing here and takes what is newer there. What is newer here stays; the older one joins the earlier versions of its page.
    public static async Task<object> Restore(int n, Func<Action, Task> queue, Action<int, int> progress)
    {
        var zip = offers[n];
        int added = 0, newer = 0, older = 0, missed = 0;
        var files = Path.Combine(Path.GetDirectoryName(zip)!, "assets");
        await Task.Run(() => { if (Directory.Exists(files)) missed = CopyMissing(files, Store.Assets, progress); });
        await queue(() =>
        {
            using var z = ZipFile.OpenRead(zip);
            foreach (var e in z.Entries)
            {
                var id = Path.GetFileNameWithoutExtension(e.FullName);
                if (e.FullName != id + ".json" || !Store.IsId(id)) continue;
                string text;
                try { using var r = new StreamReader(e.Open(), Encoding.UTF8); text = r.ReadToEnd(); } catch (InvalidDataException) { missed++; continue; }
                if (Read(text, id) is not { } there) { missed++; continue; }
                var path = Path.Combine(Store.Pages, id + ".json");
                if (!File.Exists(path)) { Store.Save(id, text); added++; continue; }
                var now = Read(File.ReadAllText(path), id);
                if (now is null) { File.Copy(path, path + ".bad", true); Store.Save(id, text); added++; } // the damaged file is kept beside it
                else if (there > now) { Store.KeepNow(id); Store.Save(id, text); newer++; }
                else if (there < now) { Store.KeepText(id, Encoding.UTF8.GetBytes(text)); older++; }
            }
        });
        return new { added, newer, older, missed };
    }
    /// The time of the page's last change, or null when this is not a whole page.
    static double? Read(string text, string id)
    {
        try
        {
            using var d = JsonDocument.Parse(text, new() { MaxDepth = 512 });
            var r = d.RootElement;
            return r.ValueKind == JsonValueKind.Object && r.TryGetProperty("id", out var i) && i.ValueKind == JsonValueKind.String && i.GetString() == id && r.TryGetProperty("body", out var b) && b.ValueKind == JsonValueKind.Object
                && r.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.String && t.GetString() is "doc" or "board" or "table"
                ? r.TryGetProperty("updated", out var u) && u.TryGetDouble(out var ms) ? ms : 0 : null;
        }
        catch (JsonException) { return null; }
    }
}
