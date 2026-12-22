using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

/// The full copy in a second place: one zip of all pages per day, and every picture, file and earlier version beside them.
/// With a password everything there is locked, its names ending in .lock.
/// While a password is being changed, change.lock there holds the old key, locked with the new password.
/// Nothing in it is ever overwritten by something older, and a file removed here stays there.
static partial class Backup
{
    /// At: when the last good copy began. Since: when the place was chosen.
    /// Lock: the key made from the password, readable only by this Windows user, so the hourly copy needs no asking.
    record Info(string Folder, long At, long Since, int Missed, string? Lock = null);
    static Seal.Key? key;
    const string Locked = ".lock";
    static string ChangeOf(string folder) => Path.Combine(folder, "change.lock");
    static string StatePath => Path.Combine(Store.Root, "backup.json");
    static Info? info;
    static string[] offers = [];
    static Task? busy;
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    [GeneratedRegex(@"^\d{4}-\d\d-\d\d\.zip(\.lock)?$")] private static partial Regex DayRx();

    public static void Init()
    {
        try { info = JsonSerializer.Deserialize<Info>(File.ReadAllText(StatePath)); if (string.IsNullOrEmpty(info?.Folder)) info = null; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { }
        try { if (info?.Lock is { } k) { var b = ProtectedData.Unprotect(Convert.FromBase64String(k), null, DataProtectionScope.CurrentUser); key = new(b[..16], b[16..]); } }
        catch (Exception e) when (e is CryptographicException or FormatException) { } // the password is asked for again
    }
    /// One place has one password: what is locked there already decides which.
    static string? AnyLock(string folder)
    {
        if (!Directory.Exists(folder)) return null;
        var files = Path.Combine(folder, "assets");
        return Days(folder).Where(f => f.EndsWith(Locked)).Prepend(ChangeOf(folder)).Where(File.Exists).Concat(Directory.Exists(files) ? Directory.EnumerateFiles(files, "*" + Locked) : []).FirstOrDefault(f =>
        {
            try { return Seal.SaltOf(f) is not null; } catch (Exception e) when (e is InvalidDataException or EndOfStreamException) { return false; } // a damaged one decides nothing
        });
    }
    static bool Shut(Info i)
    {
        if (i.Lock is not null && key is null) return true;
        try { return AnyLock(i.Folder) is { } f && !(key is { } k && Seal.SaltOf(f).AsSpan().SequenceEqual(k.Salt)); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidDataException) { return true; }
    }
    /// All keys of a place: the one of its password and, in the middle of a change, the old one.
    static Seal.Key[] Ring(string folder, Seal.Key k)
    {
        if (!File.Exists(ChangeOf(folder)) || !Seal.SaltOf(ChangeOf(folder)).AsSpan().SequenceEqual(k.Salt)) return [k];
        using var a = File.OpenRead(ChangeOf(folder));
        using var m = new MemoryStream();
        Seal.Open(a, m, [k]);
        var b = m.ToArray();
        // Several changes in a row, none of them finished, leave several old keys.
        return [k, .. b.Chunk(48).Select(o => new Seal.Key(o[..16], o[16..]))];
    }
    static void Rekey(string folder, Seal.Key k, Action<int, int> progress)
    {
        var ring = Ring(folder, k);
        if (ring.Length == 1) return;
        var all = Ours(folder).Where(f => f.EndsWith(Locked)).ToArray();
        for (var n = 0; n < all.Length; n++)
        {
            progress(n, all.Length);
            try
            {
                if (Seal.SaltOf(all[n]).AsSpan().SequenceEqual(k.Salt)) continue;
                var tmp = all[n] + ".new.tmp";
                using (var a = File.OpenRead(all[n]))
                using (var b = File.Create(tmp)) { Seal.Relock(a, b, ring, k); b.Flush(true); }
                if (!Whole(tmp, k)) throw new IOException("not locked again: " + all[n]);
                File.Move(tmp, all[n], true);
            }
            catch (Exception e) when (e is CryptographicException or InvalidDataException or EndOfStreamException) { File.Delete(all[n] + ".new.tmp"); } // damaged: no password opens it
        }
        File.Delete(ChangeOf(folder));
    }
    /// Sets the password of the place, or opens a place that has one. `change` puts a new one in place of the one this computer knows.
    public static void Password(string word, bool change)
    {
        try { busy?.Wait(); } catch (AggregateException) { } // a copy already on its way would finish without the lock
        var i = info ?? throw new InvalidOperationException("no place");
        if (!Directory.Exists(i.Folder)) throw new DirectoryNotFoundException(i.Folder);
        if (change && key is { } old && !Shut(i))
        {
            var fresh = Seal.Derive(word);
            var tmp = ChangeOf(i.Folder) + ".tmp";
            using (var b = File.Create(tmp)) { Seal.Lock(new MemoryStream([.. Ring(i.Folder, old).SelectMany(o => (byte[])[.. o.Salt, .. o.Bytes])]), b, fresh); b.Flush(true); }
            if (!Whole(tmp, fresh)) throw new IOException("the change could not be written");
            File.Move(tmp, ChangeOf(i.Folder), true);
            Know(i, fresh);
            return;
        }
        var there = AnyLock(i.Folder);
        var k = Seal.Derive(word, there is null ? null : Seal.SaltOf(there));
        if (there is not null && !Seal.Opens(there, k)) throw new ArgumentException("password");
        Know(i, k);
    }
    static void Know(Info i, Seal.Key k)
    {
        key = k;
        Keep(i with { At = 0, Lock = Convert.ToBase64String(ProtectedData.Protect([.. k.Salt, .. k.Bytes], null, DataProtectionScope.CurrentUser)) });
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
    public static bool Due() => info is { } i && busy is null && Now - i.At > (Program.Test ? 1500 : 3_600_000) && Changed(i) && Directory.Exists(i.Folder) && !Shut(i);
    public static bool Late() => info is { } i && Now - Math.Max(i.At, i.Since) > 7 * 86_400_000L && Changed(i);
    public static object Status() => info is not { } i ? new { folder = "" } : new
    {
        folder = i.Folder, at = i.At, missed = i.Missed, here = Directory.Exists(i.Folder), busy = busy is not null, changed = Changed(i), locked = key is not null, shut = Shut(i),
        same = string.Equals(Path.GetPathRoot(i.Folder), Path.GetPathRoot(Store.Root), StringComparison.OrdinalIgnoreCase),
    };

    public static void Choose(string folder)
    {
        var mine = $"Kashkool backup ({Environment.MachineName})"; // two computers may share one disk
        var to = Path.GetFileName(folder.TrimEnd('\\')) == mine ? folder : Path.Combine(folder, mine);
        if ((Path.GetFullPath(to) + "\\").StartsWith(Path.GetFullPath(Store.Root) + "\\", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("inside");
        Directory.CreateDirectory(Path.Combine(to, "assets"));
        Keep(new(to, 0, Now, 0, info?.Lock));
    }
    public static void Stop() { Keep(null); key = null; }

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
        if (Shut(i)) throw new InvalidOperationException("shut");
        var (at, k) = (Now, key);
        var pack = Path.Combine(Store.Root, "backup.zip.tmp");
        try
        {
            await queue(() => Store.ZipPages(pack));
            if (k is not null) Rekey(i.Folder, k, progress);
            if (k is not null) LockRest(i.Folder, k, progress);
            // Files first: a page in the copy never points to a picture that is not there yet.
            var missed = CopyMissing(Store.Assets, Path.Combine(i.Folder, "assets"), null, k, progress);
            foreach (var d in Directory.Exists(Store.Versions) ? Directory.EnumerateDirectories(Store.Versions) : [])
            {
                if (!Directory.Exists(d)) continue; // its page was just deleted for good
                var there = Path.Combine(i.Folder, "versions", Path.GetFileName(d));
                missed += CopyMissing(d, there, null, k, (_, _) => { });
                foreach (var t in Store.Extra(Directory.EnumerateFiles(there).Select(f => Store.VersionTime(Path.GetFileName(f))).Where(t => t > 0).Distinct()))
                    foreach (var end in new[] { "", Locked }) File.Delete(Path.Combine(there, t + ".json.gz" + end));
            }
            var to = Path.Combine(i.Folder, DateTime.Now.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) + ".zip" + (k is null ? "" : Locked));
            Put(pack, to, null, k);
            foreach (var old in Days(i.Folder).Skip(30)) File.Delete(old);
            if (info is { } last && last.Folder == i.Folder) Keep(last with { At = key == k ? at : 0, Missed = missed });
        }
        finally { File.Delete(pack); }
    }

    /// Copies one file, opening it with `open` or locking it with `shut` on the way. The name appears only when the file is whole.
    static void Put(string from, string to, Seal.Key[]? open, Seal.Key? shut)
    {
        var tmp = to + ".tmp";
        try
        {
            if (open is null && shut is null) File.Copy(from, tmp, true);
            else
            {
                using var a = File.OpenRead(from);
                using var b = File.Create(tmp);
                if (open is not null) Seal.Open(a, b, open); else Seal.Lock(a, b, shut!);
                b.Flush(true);
            }
            File.Move(tmp, to, true);
        }
        catch { try { File.Delete(tmp); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { } throw; }
    }

    static bool Whole(string file, Seal.Key k)
    {
        try { using var f = File.OpenRead(file); Seal.Open(f, Stream.Null, [k]); return true; }
        catch (Exception e) when (e is FileNotFoundException or EndOfStreamException or CryptographicException or InvalidDataException) { return false; }
    }

    /// Kashkool's own files in the place, and nothing else that may lie there. Half copies, left by a disk that was pulled out, are removed on the way.
    static string[] Ours(string folder)
    {
        static bool Mine(string f) => Path.GetFileName(f) is var n && (n.EndsWith(Locked) ? n[..^Locked.Length] : n) is var m && (DayRx().IsMatch(m) || Store.AssetRx().IsMatch(m) || Store.VersionTime(m) > 0);
        var all = Directory.EnumerateFiles(folder).Concat(new[] { "assets", "versions" }.Select(d => Path.Combine(folder, d)).Where(Directory.Exists).SelectMany(d => Directory.EnumerateFiles(d, "*", SearchOption.AllDirectories))).ToArray();
        foreach (var f in all) if (f.EndsWith(".tmp") && Mine(f.EndsWith(".new.tmp") ? f[..^8] : f[..^4])) File.Delete(f);
        return [.. all.Where(Mine)];
    }

    /// What was copied before there was a password is locked too. The open one goes only after the locked one has been read back.
    static void LockRest(string folder, Seal.Key k, Action<int, int> progress)
    {
        var plain = Ours(folder).Where(f => !f.EndsWith(Locked)).ToArray();
        for (var n = 0; n < plain.Length; n++)
        {
            progress(n, plain.Length);
            if (!Whole(plain[n] + Locked, k)) { Put(plain[n], plain[n] + Locked, null, k); if (!Whole(plain[n] + Locked, k)) throw new IOException("not locked: " + plain[n]); }
            File.Delete(plain[n]);
        }
    }

    /// Files never change once they are in the library, so only missing ones travel, and a longer one is never replaced by a shorter: that one was cut. Returns how many could not be copied.
    static int CopyMissing(string from, string to, Seal.Key[]? open, Seal.Key? shut, Action<int, int> progress)
    {
        Directory.CreateDirectory(to);
        var have = new DirectoryInfo(to).EnumerateFiles().ToDictionary(f => f.Name, f => f.Length, StringComparer.OrdinalIgnoreCase);
        var list = new DirectoryInfo(from).EnumerateFiles().Select(f => (f, locked: f.Name.EndsWith(Locked), name: f.Name.EndsWith(Locked) ? f.Name[..^Locked.Length] : f.Name))
            .Where(x => Store.AssetRx().IsMatch(x.name) || Store.VersionTime(x.name) > 0)
            .Select(x => (x.f, x.locked, name: x.name + (shut is null ? "" : Locked)))
            .Where(x => !(have.TryGetValue(x.name, out var n) && (x.locked ? Seal.Length(n) >= x.f.Length : n >= (shut is null ? x.f.Length : Seal.Length(x.f.Length))))).ToArray();
        var missed = 0;
        for (var k = 0; k < list.Length; k++)
        {
            progress(k, list.Length);
            if (list[k].locked && open is null) { missed++; continue; }
            try { Put(list[k].f.FullName, Path.Combine(to, list[k].name), list[k].locked ? open : null, shut); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or CryptographicException or InvalidDataException)
            {
                missed++;
                if (!Directory.Exists(to)) throw;
            }
        }
        return missed;
    }

    static IEnumerable<string> Days(string folder) => Directory.EnumerateFiles(folder).Where(f => DayRx().IsMatch(Path.GetFileName(f))).OrderByDescending(Path.GetFileName);

    /// The days one can go back to: in the second place and in this computer's own daily copies, or in a folder the owner points at.
    public static object Offers(string? folder)
    {
        string[] places = folder is null ? [info?.Folder ?? "", Store.Backups]
            : [folder, .. Directory.Exists(folder) ? Directory.EnumerateDirectories(folder, "*", new EnumerationOptions { IgnoreInaccessible = true }) : []];
        var all = new List<string>();
        foreach (var p in places)
            try { if (Directory.Exists(p)) all.AddRange(Days(p)); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        offers = [.. all.OrderByDescending(Path.GetFileName)];
        return offers.Select((f, n) => new { n, day = Path.GetFileName(f)[..10], locked = f.EndsWith(Locked), here = Path.GetDirectoryName(f) == Store.Backups, from = Path.GetFileName(Path.GetDirectoryName(f)) });
    }

    /// Adds what is missing here and takes what is newer there. What is newer here stays; the older one joins the earlier versions of its page.
    public static async Task<object> Restore(int n, string? word, Func<Action, Task> queue, Action<int, int> progress)
    {
        string day = offers[n], from = Path.GetDirectoryName(day)!, files = Path.Combine(from, "assets"), past = Path.Combine(from, "versions"), zip = day;
        int added = 0, newer = 0, older = 0, missed = 0;
        Seal.Key[]? open = null;
        if (AnyLock(from) is { } sealed_)
        {
            if (day.EndsWith(Locked) && sealed_ != ChangeOf(from)) sealed_ = day;
            var one = key is { } mine && Seal.Opens(sealed_, mine) ? mine : word is { Length: > 0 } ? await Task.Run(() => Seal.Derive(word, Seal.SaltOf(sealed_))) : null;
            if (one is null || !Seal.Opens(sealed_, one)) throw new ArgumentException("password");
            open = Ring(from, one);
            if (day.EndsWith(Locked)) zip = Path.Combine(Store.Root, "restore.zip.tmp");
        }
        try {
        await Task.Run(() => { if (zip != day) Put(day, zip, open, null); if (Directory.Exists(files)) missed = CopyMissing(files, Store.Assets, open, null, progress); });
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
            foreach (var d in Directory.Exists(past) ? Directory.EnumerateDirectories(past) : [])
            {
                var id = Path.GetFileName(d);
                if (!Store.IsId(id) || !File.Exists(Path.Combine(Store.Pages, id + ".json"))) continue;
                try { missed += CopyMissing(d, Path.Combine(Store.Versions, id), open, null, (_, _) => { }); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { missed++; }
                Store.Thin(id);
            }
        });
        } finally { if (zip != day) File.Delete(zip); }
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
