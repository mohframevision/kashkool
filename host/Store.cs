using System.IO.Compression;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

/// One JSON file per page, plain image files beside them. Everything the user owns is in Root.
static partial class Store
{
    public static readonly string Root = Environment.GetEnvironmentVariable("KASHKOOL_DATA")
        ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Kashkool");
    public static string Pages => Path.Combine(Root, "pages");
    public static string Assets => Path.Combine(Root, "assets");
    public static string Versions => Path.Combine(Root, "versions");
    public static string Backups => Path.Combine(Root, "backups");
    static DateTime backedUp, tryAgain;
    static readonly string[] ImageExt = ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"];

    [GeneratedRegex("^[a-z0-9]{6,40}$")] private static partial Regex IdRx();

    public static void Init()
    {
        Directory.CreateDirectory(Pages);
        Directory.CreateDirectory(Assets);
        Directory.CreateDirectory(Backups);
    }

    public static bool IsId(string id) => IdRx().IsMatch(id);
    static string PagePath(string id) =>
        IdRx().IsMatch(id) ? Path.Combine(Pages, id + ".json") : throw new ArgumentException("bad page id");

    /// Returns {"pages":[...],"bad":["file"]}. A damaged file is reported and left untouched, never dropped silently.
    public static string LoadAll()
    {
        var files = Directory.GetFiles(Pages, "*.json");
        var texts = new string?[files.Length];
        Parallel.For(0, files.Length, i =>
        {
            try
            {
                var s = File.ReadAllText(files[i]);
                using var d = JsonDocument.Parse(s, new() { MaxDepth = 512 });
                if (d.RootElement.ValueKind == JsonValueKind.Object) texts[i] = s;
            }
            catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException) { }
        });
        var bad = files.Where((_, i) => texts[i] is null).Select(Path.GetFileName);
        return $"{{\"pages\":[{string.Join(",", texts.Where(t => t is not null))}],\"bad\":{JsonSerializer.Serialize(bad)}}}";
    }

    /// Write to a temp file, flush to disk, then swap: a power cut leaves either the old page or the new one.
    public static void Save(string id, string json)
    {
        // The app lives in the tray for weeks, so the day's backup is taken before the day's first change, not at start.
        if (backedUp != DateTime.Today && DateTime.Now > tryAgain) { if (DailyBackup()) backedUp = DateTime.Today; else tryAgain = DateTime.Now.AddMinutes(10); }
        var path = PagePath(id);
        Keep(id);
        var tmp = path + ".tmp";
        for (var i = 0; ; i++)
            try
            {
                using (var f = new FileStream(tmp, FileMode.Create, FileAccess.Write))
                {
                    f.Write(Encoding.UTF8.GetBytes(json));
                    f.Flush(true);
                }
                File.Move(tmp, path, true);
                return;
            }
            catch (Exception e) when (i < 4 && (e is IOException or UnauthorizedAccessException)) { Thread.Sleep(60); } // antivirus and indexers hold a file for a moment
    }

    public static void Delete(string id)
    {
        File.Delete(PagePath(id));
        if (Directory.Exists(Path.Combine(Versions, id))) Directory.Delete(Path.Combine(Versions, id), true);
        kept.Remove(id);
    }

    // ---- earlier versions: versions/<page>/<time of its last change>.json.gz ----
    static readonly Dictionary<string, DateTime> kept = [];
    static readonly TimeSpan Gap = TimeSpan.FromMinutes(10);
    static string VersionPath(string id, long at) => Path.Combine(Versions, Path.GetFileNameWithoutExtension(PagePath(id)), at + ".json.gz");
    [GeneratedRegex(@"^(\d{1,15})\.json\.gz(\.lock)?$")] private static partial Regex VersionRx();
    public static long VersionTime(string file) => VersionRx().Match(file) is { Success: true } m ? long.Parse(m.Groups[1].Value) : 0;
    /// Times of the earlier versions of a page, newest first.
    public static long[] VersionList(string id)
    {
        var dir = Path.GetDirectoryName(VersionPath(id, 0))!;
        return !Directory.Exists(dir) ? [] : [.. Directory.GetFiles(dir, "*.json.gz").Select(f => VersionTime(Path.GetFileName(f))).Where(t => t > 0).OrderDescending()];
    }
    public static string Version(string id, long at)
    {
        using var r = new StreamReader(new GZipStream(File.OpenRead(VersionPath(id, at)), CompressionMode.Decompress));
        var s = r.ReadToEnd();
        using var d = JsonDocument.Parse(s, new() { MaxDepth = 512 }); // a damaged one is refused here
        return s;
    }
    /// Before a page is overwritten: keeps what is on the disk, every ten minutes of steady work and whenever work starts again after a rest.
    static void Keep(string id)
    {
        try
        {
            var path = PagePath(id);
            if (!File.Exists(path)) return;
            var at = File.GetLastWriteTimeUtc(path);
            if (!kept.TryGetValue(id, out var last))
                last = kept[id] = DateTimeOffset.FromUnixTimeMilliseconds(VersionList(id) is [var t, ..] ? t : Stamp(File.ReadAllBytes(path), "created")).UtcDateTime;
            if (at - last < Gap && DateTime.UtcNow - at < Gap) return;
            KeepNow(id);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException or ArgumentException) { /* a version that cannot be kept must not stop the save */ }
    }
    static long Stamp(byte[] json, string name)
    {
        using var d = JsonDocument.Parse(json, new() { MaxDepth = 512 });
        return d.RootElement.TryGetProperty(name, out var x) && x.TryGetDouble(out var t) ? (long)Math.Clamp(t, 1, 4e12) : 1;
    }
    public static void KeepNow(string id)
    {
        KeepText(id, File.ReadAllBytes(PagePath(id)));
        kept[id] = File.GetLastWriteTimeUtc(PagePath(id));
    }
    public static void KeepText(string id, byte[] json)
    {
        var to = VersionPath(id, Stamp(json, "updated"));
        if (!File.Exists(to))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            using (var z = new GZipStream(File.Create(to + ".tmp"), CompressionLevel.Fastest)) z.Write(json);
            File.Move(to + ".tmp", to, true);
        }
        Thin(id);
    }
    public static void Thin(string id) { foreach (var t in Extra(VersionList(id))) File.Delete(VersionPath(id, t)); }
    /// All of the last day, one an hour for a week, one a day for three months, then one a month for good: the rest is extra.
    public static long[] Extra(IEnumerable<long> times)
    {
        const long hour = 3_600_000, day = 24 * hour;
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        return [.. times.OrderDescending().GroupBy(t => (now - t) switch { < day => (0, t), < 7 * day => (1, t / hour), < 90 * day => (2, t / day), _ => (3, t / (30 * day)) }).SelectMany(g => g.Skip(1))];
    }

    // ---- files no page needs any more ----
    [GeneratedRegex("[0-9a-f]{32}\\.[a-z0-9]{1,10}")] private static partial Regex NameRx();
    /// Counts them, or deletes them. Needed means named in any page, also in the trash, in any earlier version, on the clipboard (`copied`), or in the daily copies on this computer.
    /// Whatever cannot be read may name a file, so then nothing is deleted at all.
    public static object Unused(bool delete, string copied)
    {
        var needed = new HashSet<string>();
        void Look(Stream s, bool whole) { using var r = new StreamReader(s, Encoding.UTF8); var t = r.ReadToEnd(); if (whole) JsonDocument.Parse(t, new() { MaxDepth = 512 }).Dispose(); foreach (Match m in NameRx().Matches(t)) needed.Add(m.Value); }
        foreach (Match m in NameRx().Matches(copied)) needed.Add(m.Value);
        foreach (var f in Directory.EnumerateFiles(Pages)) Look(File.OpenRead(f), f.EndsWith(".json"));
        if (Directory.Exists(Versions)) foreach (var f in Directory.EnumerateFiles(Versions, "*.gz", SearchOption.AllDirectories)) Look(new GZipStream(File.OpenRead(f), CompressionMode.Decompress), true);
        foreach (var f in Directory.EnumerateFiles(Backups, "*.zip")) { using var z = ZipFile.OpenRead(f); foreach (var e in z.Entries) Look(e.Open(), false); }
        var fresh = DateTime.UtcNow.AddHours(Program.Test ? 0 : -1); // a file being added now may not be in its page yet
        var extra = new DirectoryInfo(Assets).EnumerateFiles().Where(f => AssetRx().IsMatch(f.Name) && !needed.Contains(f.Name) && f.CreationTimeUtc < fresh).ToArray();
        int count = 0; long size = 0;
        foreach (var f in extra)
        {
            var n = f.Length;
            if (delete) try { f.Delete(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }
            count++; size += n;
        }
        return new { count, size };
    }

    [GeneratedRegex("^[0-9a-f]{32}\\.[a-z0-9]{1,10}$")] public static partial Regex AssetRx();
    [GeneratedRegex("^[a-z0-9]{1,10}$")] private static partial Regex ExtRx();
    // Only plain documents and media are opened directly; anything that could run is shown in its folder instead.
    static readonly HashSet<string> Opens = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "txt", "csv", "md", "epub", "zip", "rar", "7z", "psd", "ai", "svg", "srt",
        "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "heic", "tif", "tiff", "mp3", "m4a", "wav", "ogg", "flac", "opus", "aac", "mp4", "m4v", "mov", "webm", "mkv", "avi"];

    /// Copies a file of any size into the assets folder; the temp name keeps a half-copied file from ever being used.
    public static object AddFile(string path)
    {
        var ext = Path.GetExtension(path).TrimStart('.').ToLowerInvariant();
        var name = Guid.NewGuid().ToString("N") + "." + (ExtRx().IsMatch(ext) ? ext : "bin");
        var to = Path.Combine(Assets, name);
        try { File.Copy(path, to + ".tmp"); File.SetAttributes(to + ".tmp", FileAttributes.Normal); File.Move(to + ".tmp", to); }
        catch { File.Delete(to + ".tmp"); throw; }
        return new { src = name, name = Path.GetFileName(path), size = new FileInfo(to).Length };
    }
    public static void OpenFile(string name)
    {
        if (!AssetRx().IsMatch(name)) throw new ArgumentException("bad file name");
        var path = Path.Combine(Assets, name);
        if (!File.Exists(path)) throw new FileNotFoundException(name);
        if (Program.Test) return;
        if (Opens.Contains(name[33..]))
            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(path) { UseShellExecute = true }); return; }
            catch (System.ComponentModel.Win32Exception) { } // no program for this kind: it is shown in its folder
        System.Diagnostics.Process.Start("explorer.exe", $"/select,\"{path}\"");
    }

    public static string SaveAsset(string ext, byte[] data)
    {
        ext = ext.ToLowerInvariant();
        if (!ImageExt.Contains(ext)) throw new ArgumentException("unsupported image type");
        var name = Guid.NewGuid().ToString("N") + "." + ext;
        File.WriteAllBytes(Path.Combine(Assets, name), data);
        return name;
    }

    /// One zip of all pages per day, newest 14 kept. Images are not included: they are never modified.
    static bool DailyBackup()
    {
        var tmp = "";
        try
        {
            var zip = Path.Combine(Backups, DateTime.Now.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture) + ".zip");
            if (File.Exists(zip) || !Directory.EnumerateFiles(Pages, "*.json").Any()) return true;
            tmp = zip + ".tmp";
            ZipPages(tmp);
            File.Move(tmp, zip);
            foreach (var old in Directory.GetFiles(Backups, "*.zip").OrderDescending().Skip(14)) File.Delete(old);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // A failed backup must not stop the save, nor keep the last free space for itself.
            try { if (tmp != "") File.Delete(tmp); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { }
            return false;
        }
    }

    public static void ZipPages(string to)
    {
        File.Delete(to);
        using var z = ZipFile.Open(to, ZipArchiveMode.Create);
        foreach (var f in Directory.GetFiles(Pages, "*.json"))
        {
            byte[] data;
            try { data = File.ReadAllBytes(f); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; } // one locked page must not cost the others their backup
            using var s = z.CreateEntry(Path.GetFileName(f), CompressionLevel.Fastest).Open();
            s.Write(data);
        }
    }

    static readonly HttpClient Http = new(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.All })
    {
        Timeout = TimeSpan.FromSeconds(8),
        DefaultRequestHeaders = { { "User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }, { "Accept", "text/html,image/*;q=0.9,*/*;q=0.5" } }
    };

    public static async Task<object> LinkInfo(string url)
    {
        var uri = new Uri(url);
        if (uri.Scheme is not ("http" or "https")) throw new ArgumentException("not a web link");
        using var res = await Http.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead);
        res.EnsureSuccessStatusCode();
        if (res.Content.Headers.ContentType?.MediaType is string mt && !mt.Contains("html")) return new { title = "", desc = "", image = "" };
        var raw = await ReadMax(res, 1_000_000, true);
        // Many older Arabic sites are not UTF-8; they name their encoding in the header or the first lines.
        var name = res.Content.Headers.ContentType?.CharSet ?? CharsetRx().Match(Encoding.Latin1.GetString(raw, 0, Math.Min(raw.Length, 2048))).Groups[1].Value;
        Encoding enc;
        try { enc = CodePagesEncodingProvider.Instance.GetEncoding(name.Trim('"', '\'')) ?? Encoding.GetEncoding(name.Trim('"', '\'')); } catch (ArgumentException) { enc = Encoding.UTF8; }
        var html = enc.GetString(raw);
        string Meta(string p)
        {
            foreach (Match m in MetaRx().Matches(html))
                if (Regex.IsMatch(m.Value, $"(property|name)\\s*=\\s*[\"']?{Regex.Escape(p)}[\"'\\s]", RegexOptions.IgnoreCase))
                {
                    var c = ContentRx().Match(m.Value);
                    if (c.Success) return WebUtility.HtmlDecode(c.Groups[2].Value).Trim();
                }
            return "";
        }
        var title = Meta("og:title");
        if (title == "") title = WebUtility.HtmlDecode(TitleRx().Match(html).Groups[1].Value).Trim();
        var desc = Meta("og:description");
        if (desc == "") desc = Meta("description");
        var image = "";
        try
        {
            if (Meta("og:image") is { Length: > 0 } src && new Uri(res.RequestMessage!.RequestUri!, src) is { Scheme: "http" or "https" } iu)
            {
                using var ir = await Http.GetAsync(iu, HttpCompletionOption.ResponseHeadersRead);
                var ext = ir.Content.Headers.ContentType?.MediaType?.Split('/')[^1] ?? "";
                if (ir.IsSuccessStatusCode && ImageExt.Contains(ext)) image = SaveAsset(ext, await ReadMax(ir, 4_000_000, false));
            }
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or UriFormatException or IOException) { }
        return new { title = Cut(title, 200), desc = Cut(desc, 300), image };
    }

    static string Cut(string s, int n) => s.Length > n ? s[..n] + "…" : s;

    static async Task<byte[]> ReadMax(HttpResponseMessage r, int max, bool truncate)
    {
        using var s = await r.Content.ReadAsStreamAsync();
        using var ms = new MemoryStream();
        var buf = new byte[65536];
        int n;
        while ((n = await s.ReadAsync(buf)) > 0)
        {
            ms.Write(buf, 0, n);
            if (ms.Length > max) { if (truncate) break; throw new IOException("too large"); }
        }
        return ms.ToArray();
    }

    [GeneratedRegex("<meta[^>]*charset\\s*=\\s*[\"']?([\\w-]+)", RegexOptions.IgnoreCase)] private static partial Regex CharsetRx();
    [GeneratedRegex("<meta\\b[^>]*>", RegexOptions.IgnoreCase)] private static partial Regex MetaRx();
    [GeneratedRegex("content\\s*=\\s*([\"'])(.*?)\\1", RegexOptions.IgnoreCase | RegexOptions.Singleline)] private static partial Regex ContentRx();
    [GeneratedRegex("<title[^>]*>(.*?)</title>", RegexOptions.IgnoreCase | RegexOptions.Singleline)] private static partial Regex TitleRx();
}
