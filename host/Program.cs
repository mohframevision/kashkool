using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    public static readonly bool Test = Environment.GetEnvironmentVariable("KASHKOOL_TEST") == "1";

    [STAThread]
    static void Main()
    {
        var key = Test ? "KashkoolTest" + Path.GetFileName(Store.Root) : "Kashkool"; // tests with separate data may run side by side
        using var mutex = new Mutex(true, key + ".One", out var first);
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, key + ".Show");
        if (!first)
        {
            Native.AllowSetForegroundWindow(-1);
            show.Set();
            return;
        }
        ApplicationConfiguration.Initialize();
        if (Test) Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException); // a test must die on an error, not show a dialog
        Store.Init();
        Backup.Init();
        var w = new MainWindow();
        ThreadPool.RegisterWaitForSingleObject(show, (_, _) => { if (w.IsHandleCreated) w.BeginInvoke(w.Reveal); }, null, -1, false);
        Application.Run(w);
    }
}

static class Native
{
    [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int v, int size);
    public static void Caption(IntPtr h, Color c)
    {
        int bg = ColorTranslator.ToWin32(c), fg = ColorTranslator.ToWin32(Color.White), dark = 1;
        DwmSetWindowAttribute(h, 20, ref dark, 4);
        DwmSetWindowAttribute(h, 35, ref bg, 4);
        DwmSetWindowAttribute(h, 36, ref fg, 4);
    }
}

sealed class MainWindow : Form
{
    const string AppHost = "app.kashkool.example", AssetHost = "assets.kashkool.example";
    static readonly Color Cover = Color.FromArgb(0x16, 0x42, 0x3A);
    static readonly string StatePath = Path.Combine(Store.Root, "window.json");
    static readonly Icon AppIcon = new(typeof(Program).Assembly.GetManifestResourceStream("icon")!);

    static WebView2 NewWeb() => new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Cover };
    WebView2 web = NewWeb();
    readonly NotifyIcon tray = new() { Icon = AppIcon, Text = "كشكول" };
    Task io = Task.CompletedTask;
    bool quitting, ready, toldTray, ending, flushed;
    System.Windows.Forms.Timer? quitTimer;
    DateTime lostView;
    Capture? capture;

    protected override bool ShowWithoutActivation => Program.Test;

    public MainWindow()
    {
        Text = "كشكول";
        Icon = AppIcon;
        BackColor = Cover;
        MinimumSize = new Size(760, 520);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1360, 860);
        if (Screen.PrimaryScreen is { WorkingArea: var a }) Size = new Size(Math.Min(Width, a.Width), Math.Min(Height, a.Height));
        RestoreWindow();
        if (Program.Test)
        {
            StartPosition = FormStartPosition.Manual;
            WindowState = FormWindowState.Normal;
            Location = new Point(-6000, 0);
            ShowInTaskbar = false;
        }
        Controls.Add(web);
        Native.Caption(Handle, Cover);

        SetLang(En);
        tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) Reveal(); };
        tray.Visible = !Program.Test;
        if (!Program.Test) Native.RegisterHotKey(Handle, 1, 0x0001 | 0x0002 | 0x4000, (uint)Keys.N);
        _ = Start();
        backupTimer.Tick += async (_, _) => await AutoBackup();
        backupTimer.Start();
    }

    // ---- the full copy in a second place ----
    readonly System.Windows.Forms.Timer backupTimer = new() { Interval = Program.Test ? 1000 : 300_000 };
    DateTime toldLate;
    long lastStep;
    Task Between(Action a) => Queue(() => { a(); return 0; });
    void Step(int done, int all)
    {
        if (Environment.TickCount64 - lastStep < 150 || !IsHandleCreated) return;
        lastStep = Environment.TickCount64;
        BeginInvoke(() => Send(new { op = "backup", done, all }));
    }
    async Task AutoBackup()
    {
        try
        {
            if (await Task.Run(Backup.Due)) await Backup.Run(Between, Step);
            else if (ready && DateTime.Now - toldLate > TimeSpan.FromDays(1) && await Task.Run(Backup.Late)) { toldLate = DateTime.Now; Send(new { op = "late" }); }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException or InvalidDataException or System.Security.Cryptography.CryptographicException) { } // tried again at the next tick; the page speaks up after a week
    }
    string? PickFolder(string title)
    {
        if (Program.Test) return File.ReadAllText(Path.Combine(Store.Root, "pick.txt"));
        using var d = new FolderBrowserDialog { Description = title, UseDescriptionForTitle = true };
        return d.ShowDialog(this) == DialogResult.OK ? d.SelectedPath : null;
    }

    /// The texts outside the page follow the language chosen in it; it is kept with the window's place for the next start.
    static bool En;
    static string T(string ar, string en) => En ? en : ar;
    void SetLang(bool en)
    {
        En = en;
        Text = tray.Text = T("كشكول", "Kashkool");
        var menu = new ContextMenuStrip { RightToLeft = en ? RightToLeft.No : RightToLeft.Yes };
        menu.Items.Add(T("فتح كشكول", "Open Kashkool"), null, (_, _) => Reveal());
        menu.Items.Add(T("ملاحظة سريعة  (Ctrl+Alt+N)", "Quick note  (Ctrl+Alt+N)"), null, (_, _) => QuickNote());
        menu.Items.Add(T("إغلاق نهائي", "Quit"), null, (_, _) => Quit());
        tray.ContextMenuStrip = menu;
        capture?.SetLang(en);
    }

    async Task Start()
    {
        try
        {
            var cache = Program.Test ? Path.Combine(Store.Root, "cache")
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Kashkool");
            var env = await CoreWebView2Environment.CreateAsync(null, cache, new CoreWebView2EnvironmentOptions { Language = En ? "en-GB" : "ar-BH", IsCustomCrashReportingEnabled = true /* a crash report can hold what was being written: it stays here */ });
            await web.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            Fail(T("يحتاج كشكول إلى مكوّن مجاني من مايكروسوفت اسمه WebView2 Runtime.\nنزّله من موقع مايكروسوفت وثبّته، ثم افتح كشكول.", "Kashkool needs a free Microsoft component, WebView2 Runtime.\nDownload it from Microsoft, install it, then open Kashkool."));
            return;
        }
        catch (Exception e) when (!IsDisposed)
        {
            Fail(T("تعذّر فتح كشكول. ملفاتك سليمة في مكانها.\nأعد تشغيل الجهاز وجرّب مرة أخرى.\n\n", "Kashkool could not open. Your files are safe.\nRestart the computer and try again.\n\n") + e.Message);
            return;
        }
        var c = web.CoreWebView2;
        c.Settings.IsZoomControlEnabled = false;
        c.Settings.IsStatusBarEnabled = false;
        c.Settings.AreDefaultContextMenusEnabled = true;
        c.Settings.IsSwipeNavigationEnabled = false;
        c.Settings.AreDevToolsEnabled = Program.Test;
        c.SetVirtualHostNameToFolderMapping(AppHost, Path.Combine(AppContext.BaseDirectory, "ui"), CoreWebView2HostResourceAccessKind.DenyCors);
        c.SetVirtualHostNameToFolderMapping(AssetHost, Store.Assets, CoreWebView2HostResourceAccessKind.Allow);
        c.NavigationStarting += (_, e) => { if (!IsApp(e.Uri)) { e.Cancel = true; OpenLink(e.Uri); } };
        c.NewWindowRequested += (_, e) => { e.Handled = true; if (IsApp(e.Uri)) c.Navigate(e.Uri); else OpenLink(e.Uri); };
        c.WebMessageReceived += OnMessage;
        c.ProcessFailed += (_, e) => { 
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) { ready = false; c.Reload(); }
            else if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) BeginInvoke(Revive);
        };
        c.Navigate($"https://{AppHost}/index.html");
    }

    void Fail(string text)
    {
        if (!Program.Test) MessageBox.Show(this, text, T("كشكول", "Kashkool"), MessageBoxButtons.OK, MessageBoxIcon.Information, 0, En ? 0 : MessageBoxOptions.RtlReading | MessageBoxOptions.RightAlign);
        ReallyQuit();
    }

    /// The browser engine died: a fresh one takes its place in the same window. Twice in half a minute means something is really wrong.
    void Revive()
    {
        if (IsDisposed || quitting) return;
        if (DateTime.Now - lostView < TimeSpan.FromSeconds(30)) { Fail(T("توقف محرك العرض أكثر من مرة. كل ما كُتب محفوظ. افتح كشكول من جديد.", "The display engine stopped more than once. Your work is saved. Open Kashkool again.")); return; }
        lostView = DateTime.Now;
        ready = false;
        var old = web;
        Controls.Remove(old);
        old.Dispose();
        Controls.Add(web = NewWeb());
        _ = Start();
    }

    static bool IsApp(string uri) => Uri.TryCreate(uri, UriKind.Absolute, out var u) && u.Scheme == "https" && u.Host == AppHost;

    /// The newest version, if it is newer than this one: what was heard before, or what the site says now. Only the app's name and version leave the computer.
    static async Task<string> News(bool ask, string known)
    {
        if (ask)
            try { known = JsonDocument.Parse(Program.Test ? File.ReadAllText(Path.Combine(Store.Root, "news.json")) : await MapCard.Get("https://torilu.com/assets/project100/kashkool-version.json")).RootElement.GetProperty("version").GetString() ?? ""; }
            catch (Exception e) when (e is IOException or HttpRequestException or OperationCanceledException or JsonException or KeyNotFoundException or InvalidOperationException) { }
        return Version.TryParse(known, out var v) && v > typeof(Store).Assembly.GetName().Version! ? v.ToString() : "";
    }

    static void OpenLink(string url)
    {
        if (Program.Test) return; // a test must never open anything on the desktop
        if (Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme is "http" or "https" or "mailto")
            Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
    }

    void Post(string json) { if (!IsDisposed && web.CoreWebView2 is { } c) c.PostWebMessageAsJson(json); }
    void Send(object o) => Post(JsonSerializer.Serialize(o));

    async void OnMessage(object? _, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!IsApp(e.Source)) return;
        using var doc = JsonDocument.Parse(e.WebMessageAsJson, new() { MaxDepth = 600 });
        var m = doc.RootElement;
        var id = m.GetProperty("id").GetInt32();
        string S(string k) => m.GetProperty(k).GetString()!;
        double N(string k) => m.TryGetProperty(k, out var x) ? x.GetDouble() : 0;
        try
        {
            string raw = "null";
            switch (S("op"))
            {
                case "load": raw = await Queue(Store.LoadAll); ready = true; break;
                case "save": { var (p, j) = (S("page"), S("json")); await Queue(() => { Store.Save(p, j); return 0; }); break; }
                case "versions": { var p = S("page"); raw = JsonSerializer.Serialize(await Queue(() => Store.VersionList(p))); break; }
                case "version": { var (p, t) = (S("page"), (long)N("at")); raw = await Queue(() => Store.Version(p, t)); break; }
                case "keep": { var p = S("page"); await Queue(() => { Store.KeepNow(p); return 0; }); break; }
                case "backup":
                    if (N("off") > 0) Backup.Stop();
                    else if (N("pick") > 0 && PickFolder(T("أين تُحفظ النسخة الاحتياطية؟", "Where should the backup go?")) is { } to) await Task.Run(() => Backup.Choose(to));
                    else if (m.TryGetProperty("word", out var w)) { var (word, change) = (w.GetString()!, N("change") > 0); await Task.Run(() => Backup.Password(word, change)); }
                    else if (N("now") > 0) await Backup.Run(Between, Step);
                    raw = JsonSerializer.Serialize(await Task.Run(Backup.Status));
                    break;
                case "backups":
                {
                    string? from = null;
                    if (N("pick") > 0 && (from = PickFolder(T("أين النسخة الاحتياطية؟", "Where is the backup?"))) is null) break;
                    raw = JsonSerializer.Serialize(await Task.Run(() => Backup.Offers(from)));
                    break;
                }
                case "restore": raw = JsonSerializer.Serialize(await Backup.Restore((int)N("n"), m.TryGetProperty("word", out var pw) ? pw.GetString() : null, Between, Step)); break;
                case "unused": { var (gone, keep) = (N("clean") > 0, S("keep")); raw = JsonSerializer.Serialize(await Queue(() => Store.Unused(gone, keep))); break; }
                case "news": raw = JsonSerializer.Serialize(await News(N("ask") > 0, S("known"))); break;
                case "delete": { var p = S("page"); await Queue(() => { Store.Delete(p); return 0; }); break; }
                case "asset": { var (x, b) = (S("ext"), m.GetProperty("data").GetBytesFromBase64()); raw = JsonSerializer.Serialize(await Queue(() => Store.SaveAsset(x, b))); break; }
                case "link": { var u = S("url"); raw = JsonSerializer.Serialize(await Task.Run(() => Store.LinkInfo(u))); break; }
                case "files":
                {
                    // The browser hands over real file handles here; a page can never name a path itself.
                    var paths = e.AdditionalObjects.OfType<CoreWebView2File>().Select(f => f.Path).ToArray();
                    raw = JsonSerializer.Serialize(await Task.Run(() => paths.Select(p => { try { return string.IsNullOrEmpty(p) ? null : Store.AddFile(p); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { return null; } }).ToArray()));
                    break;
                }
                case "openfile": Store.OpenFile(S("name")); break;
                case "map":
                {
                    var (q, lang) = (S("q"), S("lang"));
                    raw = JsonSerializer.Serialize(m.TryGetProperty("zoom", out var z) ? await MapCard.Draw(m.GetProperty("lat").GetDouble(), m.GetProperty("lon").GetDouble(), z.GetInt32(), q) : await MapCard.Find(q, lang));
                    break;
                }
                case "open": OpenLink(S("url")); break;
                case "folder": if (!Program.Test) Process.Start(new ProcessStartInfo(Store.Root) { UseShellExecute = true }); break;
                case "pdf": raw = JsonSerializer.Serialize(await Pdf(S("title"), N("w"), N("h"))); break;
                case "cover": Native.Caption(Handle, ColorTranslator.FromHtml(S("color"))); break;
                case "stay": quitTimer?.Stop(); Reveal(); break; // something could not be saved: the page explains
                case "lang": SetLang(S("lang") == "en"); break;
                case "flushed": try { await Queue(() => 0); } finally { flushed = true; if (!ending) ReallyQuit(); } return;
            }
            Post($"{{\"id\":{id},\"ok\":true,\"data\":{raw}}}");
        }
        catch (Exception ex) { Send(new { id, ok = false, error = ex.Message }); }
    }

    /// Disk work runs off the window thread, one job at a time, in the order it was asked for.
    Task<T> Queue<T>(Func<T> job)
    {
        var t = io.ContinueWith(_ => job(), TaskScheduler.Default);
        io = t;
        return t;
    }

    /// With a size, the whole page is one sheet that large (a board); without one, ordinary paper.
    async Task<bool> Pdf(string title, double w, double h)
    {
        var s = web.CoreWebView2.Environment.CreatePrintSettings();
        s.ShouldPrintBackgrounds = true;
        if (w > 0 && h > 0) { s.PageWidth = w / 96; s.PageHeight = h / 96; s.MarginTop = s.MarginBottom = s.MarginLeft = s.MarginRight = 0; }
        var file = Path.Combine(Store.Root, "test.pdf");
        if (!Program.Test)
        {
            using var d = new SaveFileDialog { Filter = "PDF|*.pdf", FileName = string.Concat(title.Split(Path.GetInvalidFileNameChars())) };
            if (d.ShowDialog(this) != DialogResult.OK) return false;
            file = d.FileName;
        }
        if (!await web.CoreWebView2.PrintToPdfAsync(file, s)) throw new IOException("PDF");
        return true;
    }

    public void Reveal()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) Native.ShowWindow(Handle, 9); // SW_RESTORE: back to maximized if it was
        if (web.CoreWebView2 is { } c) c.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Normal;
        if (Program.Test) return;
        Activate();
        Native.SetForegroundWindow(Handle);
        web.Focus();
    }

    void QuickNote()
    {
        if (!ready) return;
        capture ??= new Capture(text => { if (ready) Send(new { op = "capture", text }); return ready; }, En) { Icon = AppIcon };
        capture.Open();
    }

    void Quit()
    {
        if (!ready) { ReallyQuit(); return; }
        Send(new { op = "flush" });
        quitTimer?.Dispose();
        quitTimer = new() { Interval = 4000, Enabled = true };
        var idle = false;
        quitTimer.Tick += (_, _) => { if (idle && io.IsCompleted) ReallyQuit(); idle = io.IsCompleted; }; // not while pages are being written, nor before the page hears how it went
    }

    void ReallyQuit()
    {
        if (quitting) return;
        quitting = true;
        quitTimer?.Stop();
        tray.Visible = false;
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        SaveWindow();
        // The X button keeps the app in the tray: reopening is instant and the quick note keeps working.
        if (!quitting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Send(new { op = "save" });
            Hide();
            if (web.CoreWebView2 is { } c) c.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;
            if (!toldTray && !Program.Test)
            {
                toldTray = true;
                SaveWindow();
                tray.ShowBalloonTip(5000, T("كشكول", "Kashkool"), T("ما زال كشكول يعمل بجانب الساعة ليُفتح فوراً. لإغلاقه نهائياً، اضغط على أيقونته بزر الفأرة الأيمن.", "Still running near the clock so it opens at once. To quit, right-click its icon."), ToolTipIcon.None);
            }
        }
        else
        {
            // Windows is shutting down: the page gets a moment to hand over the last words.
            if (!quitting && ready && !ending)
            {
                ending = true;
                Send(new { op = "flush" });
                for (var t = Stopwatch.StartNew(); !flushed && t.ElapsedMilliseconds < 2500; Thread.Sleep(5)) Application.DoEvents();
                ending = flushed = false; // another program may still call the shutdown off
            }
            try { io.Wait(2000); } catch (AggregateException) { } // a failed job was already reported to the page
        }
        base.OnFormClosing(e);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x0312) QuickNote();
        if (m.Msg == 0x8001 && Program.Test) Quit();
        base.WndProc(ref m);
    }

    record WinState(int X, int Y, int W, int H, bool Max, bool ToldTray, bool En = false);

    void SaveWindow()
    {
        if (Program.Test) return;
        var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        try { File.WriteAllText(StatePath, JsonSerializer.Serialize(new WinState(b.X, b.Y, b.Width, b.Height, WindowState == FormWindowState.Maximized, toldTray, En))); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    void RestoreWindow()
    {
        try
        {
            var s = JsonSerializer.Deserialize<WinState>(File.ReadAllText(StatePath))!;
            toldTray = s.ToldTray;
            En = s.En;
            var b = new Rectangle(s.X, s.Y, s.W, s.H);
            // Enough of its title bar to take hold of must be on a screen that is there.
            var bar = new Rectangle(b.X + 60, b.Y + 8, b.Width - 120, 24);
            if (!Screen.AllScreens.Any(x => Rectangle.Intersect(x.WorkingArea, bar) is { Width: >= 100, Height: >= 10 })) return;
            StartPosition = FormStartPosition.Manual;
            Bounds = b;
            if (s.Max) WindowState = FormWindowState.Maximized;
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { }
    }
}

/// The quick note is a plain native window, so it opens with no page to load.
sealed class Capture : Form
{
    readonly TextBox box = new() { Multiline = true, MaxLength = 0, BorderStyle = BorderStyle.None, Dock = DockStyle.Fill, Font = new Font("Segoe UI", 13), RightToLeft = RightToLeft.Yes };
    protected override bool ShowWithoutActivation => Program.Test;
    readonly Label hint = new() { Dock = DockStyle.Bottom, AutoSize = false, ForeColor = Color.FromArgb(0x5B, 0x6B, 0x73) };
    public void SetLang(bool en)
    {
        Text = en ? "Quick note to Inbox" : "ملاحظة سريعة إلى الوارد";
        hint.Text = en ? "Enter to save, Shift + Enter for a new line, Esc to close" : "\u200FEnter للحفظ، وShift + Enter لسطر جديد، وEsc للإغلاق";
        hint.RightToLeft = box.RightToLeft = en ? RightToLeft.No : RightToLeft.Yes;
    }
    /// `save` returns false when the page is not there to take the note; the text then stays in the box.
    public Capture(Func<string, bool> save, bool en)
    {
        FormBorderStyle = FormBorderStyle.FixedToolWindow;
        StartPosition = FormStartPosition.CenterScreen;
        TopMost = true;
        ShowInTaskbar = false;
        ClientSize = new Size(LogicalToDeviceUnits(520), LogicalToDeviceUnits(150));
        Padding = new Padding(LogicalToDeviceUnits(14));
        BackColor = box.BackColor = Color.White;
        hint.Height = LogicalToDeviceUnits(22);
        SetLang(en);
        Controls.Add(box);
        Controls.Add(hint);
        Native.Caption(Handle, Color.FromArgb(0x16, 0x42, 0x3A));
        box.KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Escape) { e.SuppressKeyPress = true; Hide(); }
            else if (e.KeyCode == Keys.Enter && !e.Shift)
            {
                e.SuppressKeyPress = true;
                if (box.Text.Trim() is { Length: > 0 } t && !save(t)) return;
                box.Clear();
                Hide();
            }
        };
        FormClosing += (_, e) => { if (e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; Hide(); } };
    }
    public void Open() { if (Program.Test) { StartPosition = FormStartPosition.Manual; Location = new Point(-6000, 0); Show(); return; } Show(); Activate(); Native.SetForegroundWindow(Handle); box.Focus(); }
}
