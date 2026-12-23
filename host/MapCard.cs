using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

/// A picture of one place, drawn once from OpenStreetMap and kept as an image, so the card needs no connection afterwards.
static partial class MapCard
{
    const int W = 640, H = 400, Tile = 256;
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(12), DefaultRequestVersion = System.Net.HttpVersion.Version20 };
    static readonly Dictionary<string, string> Asked = [];
    static (string tiles, string search)? servers;

    static MapCard() => Http.DefaultRequestHeaders.UserAgent.ParseAdd("Kashkool/1.2.1 (+https://torilu.com)"); // the map service asks every app to name itself

    /// A small file from the app's own site.
    public static async Task<string> Get(string url) { using var stop = new CancellationTokenSource(4000); return await Http.GetStringAsync(url, stop.Token); }

    /// The service may ask an app to move elsewhere. A file on the app's site does that for everyone without a new build,
    /// and map.json in the data folder does it for one computer. Asked for only when a map is, once each run.
    static async Task<(string tiles, string search)> Servers()
    {
        if (servers is { } known) return known;
        foreach (var read in new Func<Task<string>>[] {
            () => File.ReadAllTextAsync(Path.Combine(Store.Root, "map.json")),
            () => Get("https://torilu.com/assets/project100/kashkool-map.json") })
            try
            {
                using var d = JsonDocument.Parse(await read());
                var (tiles, search) = (d.RootElement.GetProperty("tiles").GetString()!, d.RootElement.GetProperty("search").GetString()!);
                return (servers = (tiles, search)).Value;
            }
            catch (Exception e) when (e is IOException or JsonException or KeyNotFoundException or HttpRequestException or OperationCanceledException or InvalidOperationException) { }
        return (servers = ("https://tile.openstreetmap.org", "https://nominatim.openstreetmap.org/search")).Value;
    }

    /// One square of the map, kept for a week as the service asks.
    static async Task<byte[]> Square(string server, string at)
    {
        var file = new FileInfo(Path.Combine(Path.GetTempPath(), "Kashkool-map", $"{new Uri(server).Authority.Replace(':', '-')}-{at.Replace('/', '-')}"));
        if (file.Exists && file.LastWriteTimeUtc > DateTime.UtcNow.AddDays(-7)) return await File.ReadAllBytesAsync(file.FullName);
        var data = await Http.GetByteArrayAsync($"{server}/{at}");
        try { file.Directory!.Create(); await File.WriteAllBytesAsync(file.FullName, data); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return data;
    }

    static double Num(string s) => double.Parse(string.Concat(s.Select(c => char.IsDigit(c) ? (char)('0' + CharUnicodeInfo.GetDecimalDigitValue(c)) : c == '٫' ? '.' : c)), CultureInfo.InvariantCulture); // ٢٦٫٢ too
    static string Str(double d) => d.ToString("0.######", CultureInfo.InvariantCulture);

    public static async Task<object?> Find(string q, string lang)
    {
        q = q.Trim();
        var name = "";
        if (Uri.TryCreate(q, UriKind.Absolute, out var u) && u.Scheme is "http" or "https")
        {
            if (u!.Host is "maps.app.goo.gl" or "goo.gl" or "g.co")
            {
                using var r = await Http.GetAsync(u, HttpCompletionOption.ResponseHeadersRead);
                u = r.RequestMessage!.RequestUri!;
            }
            q = Uri.UnescapeDataString(Uri.UnescapeDataString(u.AbsoluteUri));
            if (PlaceRx().Match(q) is { Success: true } p) name = p.Groups[1].Value.Replace('+', ' ');
            var m = PinRx().Match(q);
            if (!m.Success) m = AtRx().Match(q);
            if (m.Success) return await Draw(Num(m.Groups[1].Value), Num(m.Groups[2].Value), 15, name);
            if (name == "") return null;
            q = name;
        }
        else if (PairRx().Match(q) is { Success: true } c) return await Draw(Num(c.Groups[1].Value), Num(c.Groups[2].Value), 15, "");
        var ask = $"{(await Servers()).search}?format=jsonv2&limit=1&accept-language={lang}&q={Uri.EscapeDataString(q)}";
        if (!Asked.TryGetValue(ask, out var found)) Asked[ask] = found = await Http.GetStringAsync(ask);
        using var d = JsonDocument.Parse(found);
        if (d.RootElement.GetArrayLength() == 0) return null;
        var hit = d.RootElement[0];
        var label = hit.TryGetProperty("name", out var n) && n.GetString() is { Length: > 0 } s ? s : q;
        return await Draw(Num(hit.GetProperty("lat").GetString()!), Num(hit.GetProperty("lon").GetString()!), 15, label);
    }

    public static async Task<object?> Draw(double lat, double lon, int z, string name)
    {
        if (!(Math.Abs(lat) < 85 && Math.Abs(lon) <= 180)) return null;
        z = Math.Clamp(z, 2, 18);
        double size = Tile * Math.Pow(2, z), rad = lat * Math.PI / 180;
        double x0 = (lon + 180) / 360 * size - W / 2.0, y0 = (1 - Math.Asinh(Math.Tan(rad)) / Math.PI) / 2 * size - H / 2.0;
        int count = 1 << z, tx = (int)Math.Floor(x0 / Tile), ty = (int)Math.Floor(y0 / Tile);
        var tiles = (await Servers()).tiles;
        var jobs = new List<(int x, int y, Task<byte[]> data)>();
        for (var x = tx; x * Tile < x0 + W; x++)
            for (var y = Math.Max(0, ty); y * Tile < y0 + H && y < count; y++)
                jobs.Add((x, y, Square(tiles, $"{z}/{(x % count + count) % count}/{y}.png")));
        await Task.WhenAll(jobs.Select(j => j.data));
        using var bmp = new Bitmap(W, H, PixelFormat.Format24bppRgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.Clear(Color.FromArgb(0xAA, 0xD3, 0xDF));
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            foreach (var (x, y, data) in jobs)
            {
                using var img = Image.FromStream(new MemoryStream(data.Result));
                g.DrawImage(img, (int)Math.Round(x * Tile - x0), (int)Math.Round(y * Tile - y0), Tile, Tile);
            }
        }
        using var png = new MemoryStream();
        bmp.Save(png, ImageFormat.Png);
        return new { lat = Str(lat), lon = Str(lon), zoom = z, name, image = Store.SaveAsset("png", png.ToArray()) };
    }

    [GeneratedRegex(@"/place/([^/@]+)")] private static partial Regex PlaceRx();
    [GeneratedRegex(@"!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)")] private static partial Regex PinRx();
    [GeneratedRegex(@"(?:@|[?&](?:q|query|ll|center|destination)=|#map=\d+/)(-?\d+\.?\d*)[,/]\s*(-?\d+\.?\d*)")] private static partial Regex AtRx();
    [GeneratedRegex(@"^(-?\d+[.٫]?\d*)\s*[,،\s]\s*(-?\d+[.٫]?\d*)$")] private static partial Regex PairRx();
}
