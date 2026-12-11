// Vio installer front-end (WPF, .NET Framework 4.8 — built into Windows 10/11).
// Shows its own animated UI and runs the embedded electron-builder NSIS installer silently,
// so auto-updates and the uninstaller keep working exactly as before.
// C# 5 on purpose: compiled by the csc.exe that ships with Windows (no SDK needed).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Microsoft.Win32;

namespace VioSetup
{
    public static class Program
    {
        // NSIS convention: "/D=path" comes last, unquoted, and may contain spaces.
        static string TargetFromCommandLine()
        {
            var line = Environment.CommandLine;
            int at = line.IndexOf(" /D=", StringComparison.OrdinalIgnoreCase);
            if (at < 0) return null;
            var path = line.Substring(at + 4).Trim().Trim('"');
            return path.Length == 0 ? null : path;
        }

        [STAThread]
        public static int Main(string[] args)
        {
            bool uninstall = false, silent = false;
            string dir = null;
            foreach (var a in args)
            {
                if (a.Equals("/uninstall", StringComparison.OrdinalIgnoreCase)) uninstall = true;
                else if (a.Equals("/S", StringComparison.OrdinalIgnoreCase)) silent = true;
                else if (a.StartsWith("/dir=", StringComparison.OrdinalIgnoreCase)) dir = a.Substring(5);
            }
            // One code base, three builds: full installer, web installer, uninstaller.
            if (Config.Mode == "uninstall") uninstall = true;
            else if (!uninstall) dir = TargetFromCommandLine();
            // "/S": install without any window. Vio is never started afterwards.
            if (silent && !uninstall) return SetupWindow.RunSilent(dir);
            // Never keep a handle on the folder that is about to be removed.
            Environment.CurrentDirectory = System.IO.Path.GetTempPath();

            var app = new Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            var win = new SetupWindow(uninstall, dir);
            return app.Run(win);
        }
    }

    public class SetupWindow : Window
    {
        // Unpacks the embedded NSIS installer into a file, reporting 0..1.
        static void ExtractPayload(string path, Action<double> progress)
        {
            using (var src = Res("payload.exe"))
            using (var dst = File.Create(path))
            {
                var buf = new byte[1 << 20];
                long total = src.Length, done = 0;
                int n;
                while ((n = src.Read(buf, 0, buf.Length)) > 0)
                {
                    dst.Write(buf, 0, n);
                    done += n;
                    if (progress != null) progress((double)done / total);
                }
            }
        }

        static bool Web
        {
            get { return Config.Mode == "web"; }
        }

        // NSIS gets only /S and /D. Without "--force-run" it never starts Vio afterwards.
        static string PayloadArgs(string dir)
        {
            return dir == null ? "/S" : "/S /D=" + dir;
        }

        public static int RunSilent(string dir)
        {
            string tempDir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "vio-setup-" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(tempDir);
                var payload = System.IO.Path.Combine(tempDir, "Vio-Setup.exe");
                if (Web) WebRelease.Download(WebRelease.Latest(), payload, null);
                else ExtractPayload(payload, null);
                using (var proc = Process.Start(new ProcessStartInfo(payload, PayloadArgs(dir)) { UseShellExecute = false }))
                {
                    proc.WaitForExit();
                    return proc.ExitCode;
                }
            }
            catch { return 1; }
            finally
            {
                try { Directory.Delete(tempDir, true); } catch { }
            }
        }

        readonly Grid root;
        readonly bool motion;
        readonly Random rng = new Random();
        string installDir;
        readonly bool isUpdate;
        bool repair;
        readonly bool uninstallOnly;
        bool removing;
        // Choices frozen when the user clicks Install; nothing reads the toggles after that.
        bool wantLaunch, wantShortcut, wantDefault;
        // The only gate for starting Vio: the toggle (frozen above) or the "Open Vio" button.
        bool launchAllowed;
        // Web installer: what GitHub offers (null until known) and its version.
        Release release;
        string targetVersion = Web ? null : Config.Version;
        bool latestInstalled;
        Grid currentPage;
        bool installing;
        double shownProgress;
        double targetProgress;
        DispatcherTimer progressTimer;
        DispatcherTimer tipTimer;
        int tipIndex;
        double dotAngle;
        TimeSpan lastFrame;

        readonly bool light = LightTheme();

        public SetupWindow(bool uninstall, string targetDir)
        {
            uninstallOnly = uninstall;
            Title = L.S(uninstall ? "uninstall.window" : "window");
            Width = 860;
            Height = 548;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            motion = SystemParameters.ClientAreaAnimation;

            using (var s = Res("icon.ico")) Icon = BitmapFrame.Create(s, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
            using (var s = Res("Main.xaml")) root = (Grid)XamlReader.Load(s);
            Content = root;
            if (light) ApplyLightTheme();
            ApplyTexts();

            // targetDir: "/D=" for the installer, "/dir=" for the uninstaller.
            var existing = ExistingInstallDir();
            installDir = !string.IsNullOrEmpty(targetDir) ? targetDir : existing ?? System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Vio");
            isUpdate = existing != null && SameDir(existing, installDir);

            var orb = new BitmapImage();
            using (var s = Res("orb.png"))
            {
                orb.BeginInit();
                orb.CacheOption = BitmapCacheOption.OnLoad;
                orb.StreamSource = s;
                orb.EndInit();
            }
            // Light theme: the same planet, a bit more pastel.
            var planet = light ? Tint(orb, 0.0, 0.25) : (BitmapSource)orb;
            El<Image>("Orb").Source = planet;
            El<Image>("OrbGray").Source = Tint(planet, 1.0, 0.0);
            El<TextBlock>("DirText").Text = installDir;
            if (isUpdate) ShowInstalledChoices();

            Wire();
            currentPage = El<Grid>("PageWelcome");
            if (uninstallOnly)
            {
                currentPage.Visibility = Visibility.Collapsed;
                currentPage = El<Grid>("PageUninstall");
                currentPage.Visibility = Visibility.Visible;
            }
            Loaded += delegate
            {
                ClipBody();
                El<Grid>("Body").SizeChanged += delegate { ClipBody(); };
                El<Grid>("Track").SizeChanged += delegate { ClipTrack(); };
                StartAmbient();
                EnterPage(currentPage, 0.25);
            };
        }

        // ── helpers ──────────────────────────────────────────────

        static Stream Res(string name)
        {
            return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        }

        T El<T>(string name) where T : class
        {
            return root.FindName(name) as T;
        }

        static Duration Ms(double ms)
        {
            return new Duration(TimeSpan.FromMilliseconds(ms));
        }

        static IEasingFunction EaseOut()
        {
            return new CubicEase { EasingMode = EasingMode.EaseOut };
        }

        void ClipBody()
        {
            var body = El<Grid>("Body");
            body.Clip = new RectangleGeometry(new Rect(0, 0, body.ActualWidth, body.ActualHeight), 20, 20);
        }

        void ClipTrack()
        {
            var track = El<Grid>("Track");
            track.Clip = new RectangleGeometry(new Rect(0, 0, track.ActualWidth, track.ActualHeight), 3, 3);
            UpdateBar();
        }

        // Copy of a bitmap pushed towards grey (gray) and towards white (white), alpha kept.
        static BitmapSource Tint(BitmapSource src, double gray, double white)
        {
            var bgra = new FormatConvertedBitmap(src, PixelFormats.Bgra32, null, 0);
            int w = bgra.PixelWidth, h = bgra.PixelHeight, stride = w * 4;
            var px = new byte[stride * h];
            bgra.CopyPixels(px, stride, 0);
            for (int i = 0; i < px.Length; i += 4)
            {
                double l = 0.114 * px[i] + 0.587 * px[i + 1] + 0.299 * px[i + 2];
                for (int c = 0; c < 3; c++)
                {
                    double v = px[i + c] + (l - px[i + c]) * gray;
                    px[i + c] = (byte)(v + (255 - v) * white);
                }
            }
            var result = BitmapSource.Create(w, h, src.DpiX, src.DpiY, PixelFormats.Bgra32, null, px, stride);
            result.Freeze();
            return result;
        }

        void Wire()
        {
            El<UIElement>("DragBar").MouseLeftButtonDown += delegate { DragMove(); };
            El<UIElement>("Hero").MouseLeftButtonDown += delegate { DragMove(); };
            El<Button>("MinBtn").Click += delegate { WindowState = WindowState.Minimized; };
            El<Button>("XBtn").Click += delegate { if (!installing) Close(); };
            El<Button>("CloseBtn").Click += delegate { Close(); };
            El<Button>("ErrorCloseBtn").Click += delegate { Close(); };
            El<Button>("InstallBtn").Click += delegate
            {
                repair = latestInstalled;
                if (isUpdate && !repair && !VioRunning() && ShowNews()) return;
                BeginInstall();
            };
            El<Button>("NextBtn").Click += delegate { BeginInstall(); };
            El<Button>("RepairBtn").Click += delegate { repair = true; BeginInstall(); };
            El<Button>("UninstallBtn").Click += delegate { ShowPage(El<Grid>("PageUninstall")); };
            El<Button>("CancelBtn").Click += delegate
            {
                if (uninstallOnly) Close();
                else ShowPage(El<Grid>("PageWelcome"));
            };
            El<Button>("RemoveBtn").Click += delegate
            {
                if (El<CheckBox>("KeepData").IsChecked == true) BeginUninstall(true);
                else ShowPage(El<Grid>("PageConfirm"));
            };
            El<Button>("DeleteBtn").Click += delegate { BeginUninstall(false); };
            El<Button>("BackBtn").Click += delegate { ShowPage(El<Grid>("PageUninstall")); };
            // The reason is optional: pick one, or click it again to clear.
            var reasons = El<Panel>("Reasons");
            foreach (UIElement child in reasons.Children)
            {
                var chip = (System.Windows.Controls.Primitives.ToggleButton)child;
                chip.Checked += delegate
                {
                    foreach (System.Windows.Controls.Primitives.ToggleButton other in reasons.Children)
                        if (other != chip) other.IsChecked = false;
                };
            }
            El<Button>("RetryBtn").Click += delegate
            {
                Restore();
                ShowPage(El<Grid>(removing ? "PageUninstall" : "PageWelcome"));
                if (Web && isUpdate && !removing && release == null) ShowInstalledChoices();
            };
            El<Button>("LaunchBtn").Click += delegate { launchAllowed = true; Launch(); Close(); };
            El<Button>("OptionsBtn").Click += delegate { ToggleOptions(); };
            El<Button>("ChangeDir").Click += delegate { PickDir(); };
            KeyDown += delegate (object s, KeyEventArgs e)
            {
                if (e.Key == Key.Escape && !installing && currentPage == El<Grid>("PageWelcome")) Close();
            };
        }

        // ── language and theme ───────────────────────────────────

        void Say(string name, string key)
        {
            El<TextBlock>(name).Text = L.S(key);
        }

        void Label(string name, string key)
        {
            El<ContentControl>(name).Content = L.S(key);
        }

        void ApplyTexts()
        {
            El<TextBlock>("VersionText").Text = targetVersion == null ? L.S("version.latest") : L.F("version", targetVersion);
            El<Button>("MinBtn").ToolTip = L.S("minimize");
            El<Button>("XBtn").ToolTip = L.S("close");
            Say("WelcomeTitle", "welcome.title");
            Say("WelcomeText", "welcome.text");
            Say("Feature1", "feature.private");
            Say("Feature2", "feature.tor");
            Say("Feature3", "feature.block");
            Say("FolderLabel", "options.folder");
            Label("ChangeDir", "options.change");
            Label("DesktopShortcut", "options.shortcut");
            Label("LaunchAfter", "options.launch");
            Label("DefaultBrowser", "options.default");
            Say("RunningNote", "running");
            Label("InstallBtn", "install");
            Label("OptionsBtn", "options.show");
            Say("ProgressTitle", "progress.install");
            Say("StatusText", "progress.prepare");
            Say("DoneTitle", "done.title");
            Say("DoneText", "done.text");
            Label("LaunchBtn", "done.launch");
            Label("CloseBtn", "close");
            Say("ErrorTitle", "error.title");
            Label("RetryBtn", "error.retry");
            Label("ErrorCloseBtn", "close");
            Say("UninstallTitle", "uninstall.title");
            Label("KeepData", "uninstall.keep");
            Say("KeepNote", "uninstall.keepNote");
            Say("WhyLabel", "uninstall.why");
            Label("WhyMissing", "why.missing");
            Label("WhySites", "why.sites");
            Label("WhySlow", "why.slow");
            Label("WhyOther", "why.other");
            Label("WhyTest", "why.test");
            Say("LocalNote", "uninstall.local");
            Say("UninstallRunningNote", "running");
            Label("RemoveBtn", "uninstall.button");
            Label("CancelBtn", "uninstall.cancel");
            Say("ConfirmTitle", "confirm.title");
            Say("ConfirmText", "confirm.text");
            Label("DeleteBtn", "confirm.delete");
            Label("BackBtn", "confirm.back");
        }

        static bool LightTheme()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
                {
                    var value = key == null ? null : key.GetValue("AppsUseLightTheme");
                    return value is int && (int)value == 1;
                }
            }
            catch { return false; }
        }

        static Color Hex(string hex)
        {
            return (Color)ColorConverter.ConvertFromString(hex);
        }

        void Paint(string key, string hex)
        {
            root.Resources[key] = new SolidColorBrush(Hex(hex));
        }

        void ApplyLightTheme()
        {
            // Same composition on a warm light grey (Vio's "Paper" theme colours).
            Paint("BgBrush", "#F3F3F7");
            Paint("TextBrush", "#1C1C1E");
            Paint("SoftBrush", "#3A3A42");
            Paint("BodyBrush", "#6C6C74");
            Paint("MutedBrush", "#8E8E96");
            Paint("TitleBtnBrush", "#6C6C74");
            Paint("HoverBrush", "#0F000000");
            Paint("TrackBrush", "#14000000");
            Paint("OffBrush", "#2E000000");
            Paint("LinkBrush", "#5B4BD6");
            Paint("WarnBrush", "#B45309");
            Paint("EdgeBrush", "#14000000");

            // Weaker glow and aurora, stars barely visible.
            El<Rectangle>("Aurora1").Opacity = 0.35;
            El<Rectangle>("Aurora2").Opacity = 0.35;
            El<Canvas>("Particles").Opacity = 0.18;
            var glow = (RadialGradientBrush)El<Ellipse>("Glow").Fill.Clone();
            glow.GradientStops[0].Color = Hex("#558B5CF6");
            glow.GradientStops[1].Color = Hex("#008B5CF6");
            El<Ellipse>("Glow").Fill = glow;
            var ring = (LinearGradientBrush)El<Ellipse>("Ring").Stroke.Clone();
            ring.GradientStops[0].Color = Hex("#007C3AED");
            ring.GradientStops[1].Color = Hex("#557C3AED");
            ring.GradientStops[2].Color = Hex("#007C3AED");
            El<Ellipse>("Ring").Stroke = ring;
            El<Ellipse>("Dot").Fill = new SolidColorBrush(Hex("#8B7CF6"));
        }

        // First page when Vio is already on this computer: update, repair or uninstall.
        void ShowInstalledChoices()
        {
            var installed = InstalledVersion();
            El<TextBlock>("WelcomeTitle").Text = L.S("installed.title");
            El<TextBlock>("InstalledNote").Text = L.S("installed.note");
            El<TextBlock>("InstalledNote").Visibility = Visibility.Visible;
            El<FrameworkElement>("Features").Visibility = Visibility.Collapsed;
            El<Button>("InstallBtn").Content = L.S("update.button");
            El<Button>("RepairBtn").Content = L.S("repair.button");
            El<Button>("RepairBtn").Visibility = Visibility.Visible;
            El<Button>("UninstallBtn").Content = L.S("uninstall.button");
            El<Button>("UninstallBtn").Visibility = Visibility.Visible;
            El<FrameworkElement>("OptionsBtn").Visibility = Visibility.Collapsed;

            if (targetVersion == null)
            {
                // Web installer: ask GitHub which version is the newest first.
                El<TextBlock>("WelcomeText").Text = L.S("web.checking");
                El<Button>("InstallBtn").IsEnabled = false;
                El<Button>("RepairBtn").IsEnabled = false;
                var thread = new Thread(() =>
                {
                    try
                    {
                        var rel = WebRelease.Latest();
                        Dispatcher.BeginInvoke(new Action(() => { UseRelease(rel); ShowInstalledChoices(); }));
                    }
                    catch (Exception ex)
                    {
                        var msg = ex is SetupError ? ex.Message : L.S("web.server");
                        Dispatcher.BeginInvoke(new Action(() => Fail(msg, false)));
                    }
                }) { IsBackground = true };
                thread.Start();
                return;
            }

            El<Button>("InstallBtn").IsEnabled = true;
            El<Button>("RepairBtn").IsEnabled = true;
            latestInstalled = Web && installed == targetVersion;
            if (latestInstalled)
            {
                // Newest already here: the main button repairs, nothing else to download.
                El<TextBlock>("WelcomeTitle").Text = L.S("web.latest.title");
                El<TextBlock>("WelcomeText").Text = L.F("web.latest.text", installed);
                El<TextBlock>("InstalledNote").Visibility = Visibility.Collapsed;
                El<Button>("InstallBtn").Content = L.S("repair.button");
                El<Button>("RepairBtn").Visibility = Visibility.Collapsed;
                return;
            }
            El<TextBlock>("WelcomeText").Text = installed == targetVersion
                ? L.F("installed.same", installed)
                : L.F(Web ? "web.newer" : "installed.newer", installed, targetVersion);
        }

        void UseRelease(Release rel)
        {
            release = rel;
            targetVersion = rel.Version;
            El<TextBlock>("VersionText").Text = L.F("version", targetVersion);
        }

        static string InstalledVersion()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Config.Guid))
                {
                    var v = key == null ? null : key.GetValue("DisplayVersion") as string;
                    if (!string.IsNullOrEmpty(v)) return v;
                }
            }
            catch { }
            return "?";
        }

        // Points for this version from CHANGELOG.md (at most four), in the Windows language.
        List<string> NewsItems()
        {
            var items = new List<string>();
            var stream = Res("changelog.md");
            if (stream == null) return release != null ? release.Notes : items;
            using (var reader = new StreamReader(stream, System.Text.Encoding.UTF8))
            {
                bool inVersion = false, inLanguage = false;
                string line;
                while ((line = reader.ReadLine()) != null)
                {
                    line = line.Trim();
                    if (line.StartsWith("## ")) inVersion = line.Substring(3).Trim() == targetVersion;
                    else if (line.StartsWith("### ")) inLanguage = line.Substring(4).Trim() == (L.Pl ? "PL" : "EN");
                    else if (inVersion && inLanguage && line.StartsWith("- ") && items.Count < 4) items.Add(line.Substring(2));
                }
            }
            if (items.Count == 0 && release != null) return release.Notes;
            return items;
        }

        // False when there is nothing to show, so the update starts right away.
        bool ShowNews()
        {
            var items = NewsItems();
            if (items.Count == 0) return false;
            El<TextBlock>("NewsTitle").Text = L.F("news.title", targetVersion);
            El<Button>("NextBtn").Content = L.S("news.next");
            var list = El<Panel>("NewsList");
            list.Children.Clear();
            foreach (var item in items)
            {
                var row = new DockPanel { Margin = new Thickness(0, 0, 0, 12) };
                var dot = new Ellipse { Width = 6, Height = 6, Margin = new Thickness(0, 7, 12, 0), VerticalAlignment = VerticalAlignment.Top };
                dot.SetResourceReference(Shape.FillProperty, "AccentBrush");
                DockPanel.SetDock(dot, Dock.Left);
                var text = new TextBlock { Text = item, FontSize = 13.5, TextWrapping = TextWrapping.Wrap };
                text.SetResourceReference(TextBlock.ForegroundProperty, "SoftBrush");
                row.Children.Add(dot);
                row.Children.Add(text);
                list.Children.Add(row);
            }
            ShowPage(El<Grid>("PageNews"));
            return true;
        }

        // ── uninstall ────────────────────────────────────────────

        void BeginUninstall(bool keepData)
        {
            if (installing) return;
            // Deleting the profile is only safe when no Vio at all is using it.
            if (VioRunning(!keepData))
            {
                ShowPage(El<Grid>("PageUninstall"));
                var note = El<FrameworkElement>("UninstallRunningNote");
                note.Visibility = Visibility.Visible;
                Shake(note);
                return;
            }
            El<FrameworkElement>("UninstallRunningNote").Visibility = Visibility.Collapsed;
            SaveReason();

            removing = true;
            installing = true;
            El<Button>("XBtn").IsEnabled = false;
            El<TextBlock>("ProgressTitle").Text = L.S("progress.uninstall");
            El<TextBlock>("StatusText").Text = L.S("progress.removing");
            StartProgress();

            var dir = installDir;
            var thread = new Thread(() => RunUninstall(dir, keepData)) { IsBackground = true };
            thread.Start();
        }

        // Written only to a local file, never sent anywhere.
        void SaveReason()
        {
            try
            {
                foreach (System.Windows.Controls.Primitives.ToggleButton chip in El<Panel>("Reasons").Children)
                {
                    if (chip.IsChecked != true) continue;
                    var folder = System.IO.Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Vio-feedback");
                    Directory.CreateDirectory(folder);
                    File.AppendAllText(System.IO.Path.Combine(folder, "uninstall.txt"),
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm") + "\t" + InstalledVersion() + "\t" + chip.Content + Environment.NewLine);
                }
            }
            catch { }
        }

        void RunUninstall(string dir, bool keepData)
        {
            string tempDir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "vio-remove-" + Guid.NewGuid().ToString("N"));
            try
            {
                var source = System.IO.Path.Combine(dir, "Uninstall Vio.exe");
                if (!File.Exists(source)) throw new Exception(L.S("error.uninstall"));
                // Run a copy so the install folder can be removed; "_?=" makes NSIS wait.
                Directory.CreateDirectory(tempDir);
                var copy = System.IO.Path.Combine(tempDir, "un.exe");
                File.Copy(source, copy);
                var psi = new ProcessStartInfo(copy, "/S /currentuser _?=" + dir) { UseShellExecute = false };
                var started = DateTime.UtcNow;
                using (var proc = Process.Start(psi))
                {
                    while (!proc.WaitForExit(200))
                        SetTarget(90 * (1 - Math.Exp(-(DateTime.UtcNow - started).TotalSeconds / 5.0)));
                    if (proc.ExitCode != 0) throw new Exception(L.S("error.uninstall"));
                }
                if (File.Exists(System.IO.Path.Combine(dir, "Vio.exe"))) throw new Exception(L.S("error.uninstall"));
                bool dataGone = keepData || DeleteUserData();
                SetTarget(100);
                Dispatcher.BeginInvoke(new Action(() => FinishUninstall(keepData, dataGone)));
            }
            catch (Exception ex)
            {
                var msg = ex.Message;
                Dispatcher.BeginInvoke(new Action(() => Fail(msg)));
            }
            finally
            {
                try { Directory.Delete(tempDir, true); } catch { }
            }
        }

        static bool DeleteUserData()
        {
            try
            {
                var data = System.IO.Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "moja-przegladarka");
                if (Directory.Exists(data)) Directory.Delete(data, true);
                return true;
            }
            catch { return false; }
        }

        void FinishUninstall(bool keptData, bool dataGone)
        {
            StopTimers();
            El<TextBlock>("DoneTitle").Text = L.S("removed.title");
            El<TextBlock>("DoneText").Text = L.S(keptData ? "removed.kept" : dataGone ? "removed.deleted" : "removed.partial");
            El<FrameworkElement>("CheckArt").Visibility = Visibility.Collapsed;
            El<FrameworkElement>("LaunchBtn").Visibility = Visibility.Collapsed;
            if (progressTimer != null) progressTimer.Stop();
            ShowPage(El<Grid>("PageDone"));
            // The planet goes out.
            Fade(El<Grid>("Planet"), 0.12, 1400);
            Fade(El<Grid>("GlowHost"), 0, 1400);
            Fade(El<Canvas>("DotLayer"), 0, 900);
            Fade(El<Ellipse>("Ring"), 0.25, 1400);
        }

        // ── ambient animation ────────────────────────────────────

        void StartAmbient()
        {
            if (!motion) { PlaceDot(0); return; }

            // At rest the planet breathes very slowly (5 s cycle); nothing else pulses.
            var breath = new ScaleTransform(1, 1);
            El<Grid>("Planet").RenderTransform = breath;
            var breathe = new DoubleAnimation(1.0, 1.02, Ms(2500))
            {
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
            };
            breath.BeginAnimation(ScaleTransform.ScaleXProperty, breathe);
            breath.BeginAnimation(ScaleTransform.ScaleYProperty, breathe);

            // Aurora drifts (transform only).
            Drift(El<Rectangle>("Aurora1"), 40, 26, 9000);
            Drift(El<Rectangle>("Aurora2"), -36, -22, 11000);

            // Shimmer on the progress bar.
            var shimmer = (TranslateTransform)root.FindName("ShimmerMove");
            shimmer.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(-90, 520, Ms(1600))
            {
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
            });

            SpawnParticles();
            CompositionTarget.Rendering += OnFrame;
        }

        void Drift(Rectangle rect, double dx, double dy, double ms)
        {
            var move = new TranslateTransform();
            rect.RenderTransform = move;
            var ease = new SineEase { EasingMode = EasingMode.EaseInOut };
            move.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(0, dx, Ms(ms))
            { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = ease });
            move.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(0, dy, Ms(ms))
            { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = ease });
        }

        void SpawnParticles()
        {
            var canvas = El<Canvas>("Particles");
            double w = 812, h = 500;
            for (int i = 0; i < 34; i++)
            {
                double size = 1.2 + rng.NextDouble() * 2.2;
                var dot = new Ellipse
                {
                    Width = size,
                    Height = size,
                    Fill = new SolidColorBrush(light
                        ? Color.FromArgb((byte)(70 + rng.Next(110)), 90, 70, 170)
                        : Color.FromArgb((byte)(70 + rng.Next(110)), 220, 210, 255)),
                };
                Canvas.SetLeft(dot, rng.NextDouble() * w);
                var move = new TranslateTransform();
                dot.RenderTransform = move;
                canvas.Children.Add(dot);
                double secs = 14 + rng.NextDouble() * 16;
                var rise = new DoubleAnimation(h + 10, -10, new Duration(TimeSpan.FromSeconds(secs)))
                {
                    RepeatBehavior = RepeatBehavior.Forever,
                    BeginTime = TimeSpan.FromSeconds(-rng.NextDouble() * secs),
                };
                move.BeginAnimation(TranslateTransform.YProperty, rise);
                var sway = new DoubleAnimation(-8, 8, new Duration(TimeSpan.FromSeconds(3 + rng.NextDouble() * 4)))
                {
                    AutoReverse = true,
                    RepeatBehavior = RepeatBehavior.Forever,
                    EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
                };
                move.BeginAnimation(TranslateTransform.XProperty, sway);
            }
        }

        void OnFrame(object sender, EventArgs e)
        {
            var now = ((RenderingEventArgs)e).RenderingTime;
            if (now == lastFrame) return;
            double dt = lastFrame == TimeSpan.Zero ? 0 : (now - lastFrame).TotalSeconds;
            lastFrame = now;
            // The moon speeds up a little as the work progresses.
            double boost = installing ? 0.6 * shownProgress / 100 : 0;
            dotAngle += dt * (2 * Math.PI / 9.0) * (1 + boost);
            PlaceDot(dotAngle);
        }

        // A small moon circles the orb on a tilted ellipse, passing behind it.
        void PlaceDot(double t)
        {
            var dot = El<Ellipse>("Dot");
            var layer = El<Canvas>("DotLayer");
            var move = (TranslateTransform)dot.RenderTransform;
            double a = 145, b = 46, tilt = -16 * Math.PI / 180;
            double x = a * Math.Cos(t), y = b * Math.Sin(t);
            move.X = x * Math.Cos(tilt) - y * Math.Sin(tilt);
            move.Y = x * Math.Sin(tilt) + y * Math.Cos(tilt);
            bool front = Math.Sin(t) > 0;
            Panel.SetZIndex(layer, front ? 3 : 1);
            dot.Opacity = front ? 1 : 0.45;
        }

        // ── planet states ────────────────────────────────────────

        // The glow grows gently with the percentage.
        void SetGlow(double p)
        {
            var host = El<Grid>("GlowHost");
            host.BeginAnimation(OpacityProperty, null);
            host.RenderTransform = new ScaleTransform(1 + 0.2 * p, 1 + 0.2 * p);
            host.Opacity = 1;
            El<Ellipse>("Glow").Opacity = 0.75 + 0.25 * p;
        }

        void Fade(UIElement element, double to, double ms)
        {
            if (!motion) { element.BeginAnimation(OpacityProperty, null); element.Opacity = to; return; }
            element.BeginAnimation(OpacityProperty, new DoubleAnimation(to, Ms(ms)) { EasingFunction = EaseOut() });
        }

        // Error: the planet dims and loses some colour. No red, no blinking.
        void Dim()
        {
            Fade(El<Image>("OrbGray"), 0.75, 600);
            Fade(El<Grid>("Planet"), 0.6, 600);
            Fade(El<Grid>("GlowHost"), 0.25, 600);
        }

        void Restore()
        {
            Fade(El<Image>("OrbGray"), 0, 240);
            Fade(El<Grid>("Planet"), 1, 240);
            Fade(El<Grid>("GlowHost"), 1, 240);
            SetGlow(0);
        }

        // One soft flash when the work is done.
        void Flash()
        {
            if (!motion) return;
            var anim = new DoubleAnimationUsingKeyFrames { Duration = Ms(400) };
            anim.KeyFrames.Add(new EasingDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.Zero)));
            anim.KeyFrames.Add(new EasingDoubleKeyFrame(0.75, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(140))));
            anim.KeyFrames.Add(new EasingDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(400))));
            El<Ellipse>("Flash").BeginAnimation(OpacityProperty, anim);
        }

        // ── pages ────────────────────────────────────────────────

        void ShowPage(Grid next)
        {
            if (next == currentPage) return;
            var old = currentPage;
            currentPage = next;
            if (!motion)
            {
                old.Visibility = Visibility.Collapsed;
                next.Visibility = Visibility.Visible;
                next.Opacity = 1;
                return;
            }
            var fade = new DoubleAnimation(0, Ms(120));
            fade.Completed += delegate { old.Visibility = Visibility.Collapsed; };
            old.BeginAnimation(OpacityProperty, fade);
            var shift = new TranslateTransform();
            old.RenderTransform = shift;
            shift.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(-12, Ms(120)));
            EnterPage(next, 0.08);
        }

        // Children of the page's panel slide in one after another.
        void EnterPage(Grid page, double delaySec)
        {
            page.Visibility = Visibility.Visible;
            page.BeginAnimation(OpacityProperty, null);
            page.Opacity = 1;
            page.RenderTransform = Transform.Identity;
            var panel = page.Children.Count > 0 ? page.Children[0] as Panel : null;
            if (panel == null || !motion) return;
            int i = 0;
            foreach (UIElement child in panel.Children)
            {
                if (child.Visibility != Visibility.Visible) continue;
                var begin = TimeSpan.FromSeconds(delaySec + i * 0.03);
                child.Opacity = 0;
                child.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, Ms(240)) { BeginTime = begin });
                var move = new TranslateTransform(0, 14);
                child.RenderTransform = move;
                move.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(14, 0, Ms(240))
                {
                    BeginTime = begin,
                    EasingFunction = EaseOut(),
                });
                i++;
            }
        }

        void ToggleOptions()
        {
            var opts = El<FrameworkElement>("Options");
            var features = El<FrameworkElement>("Features");
            bool open = opts.Visibility != Visibility.Visible;
            opts.Visibility = open ? Visibility.Visible : Visibility.Collapsed;
            features.Visibility = open ? Visibility.Collapsed : Visibility.Visible;
            El<Button>("OptionsBtn").Content = L.S(open ? "options.hide" : "options.show");
            var shown = open ? opts : features;
            if (!motion) return;
            shown.Opacity = 0;
            shown.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, Ms(240)));
            var move = new TranslateTransform(0, 8);
            shown.RenderTransform = move;
            move.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(8, 0, Ms(240)) { EasingFunction = EaseOut() });
        }

        void PickDir()
        {
            using (var dlg = new System.Windows.Forms.FolderBrowserDialog())
            {
                dlg.Description = L.S("options.pick");
                dlg.SelectedPath = Directory.Exists(installDir) ? installDir : System.IO.Path.GetDirectoryName(installDir);
                if (dlg.ShowDialog() != System.Windows.Forms.DialogResult.OK) return;
                var chosen = dlg.SelectedPath;
                if (!chosen.TrimEnd('\\').EndsWith("Vio", StringComparison.OrdinalIgnoreCase))
                    chosen = System.IO.Path.Combine(chosen, "Vio");
                installDir = chosen;
                El<TextBlock>("DirText").Text = installDir;
            }
        }

        // ── install ──────────────────────────────────────────────

        static bool SameDir(string a, string b)
        {
            return string.Equals(a.TrimEnd('\\'), b.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        }

        static string ExistingInstallDir()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey("Software\\" + Config.Guid))
                {
                    var dir = key == null ? null : key.GetValue("InstallLocation") as string;
                    if (!string.IsNullOrEmpty(dir) && File.Exists(System.IO.Path.Combine(dir, "Vio.exe"))) return dir;
                }
            }
            catch { }
            return null;
        }

        // Only a Vio running from the target folder locks files we are about to overwrite.
        bool VioRunning(bool anywhere = false)
        {
            var target = System.IO.Path.GetFullPath(installDir).TrimEnd('\\') + "\\";
            bool found = false;
            foreach (var p in Process.GetProcessesByName("Vio"))
            {
                try
                {
                    var exe = p.MainModule.FileName;
                    if (anywhere || exe.StartsWith(target, StringComparison.OrdinalIgnoreCase)) found = true;
                }
                catch { found = true; } // can't inspect it: be safe
                finally { p.Dispose(); }
            }
            return found;
        }

        void Shake(FrameworkElement element)
        {
            if (!motion) return;
            var shake = new TranslateTransform();
            element.RenderTransform = shake;
            var anim = new DoubleAnimationUsingKeyFrames { Duration = Ms(360) };
            foreach (var v in new double[] { 0, -6, 6, -4, 4, 0 })
                anim.KeyFrames.Add(new EasingDoubleKeyFrame(v));
            shake.BeginAnimation(TranslateTransform.XProperty, anim);
        }

        // Smooth bar towards targetProgress; the planet's glow follows while installing.
        void StartProgress()
        {
            shownProgress = 0;
            targetProgress = 0;
            UpdateBar();
            ShowPage(El<Grid>("PageProgress"));
            progressTimer = new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(16) };
            progressTimer.Tick += delegate
            {
                shownProgress += (targetProgress - shownProgress) * 0.08;
                UpdateBar();
                if (!removing) SetGlow(shownProgress / 100);
            };
            progressTimer.Start();
        }

        void BeginInstall()
        {
            if (installing) return;
            var note = El<FrameworkElement>("RunningNote");
            if (VioRunning())
            {
                ShowPage(El<Grid>("PageWelcome"));
                note.Visibility = Visibility.Visible;
                Shake(note);
                return;
            }
            note.Visibility = Visibility.Collapsed;

            // Update and repair hide the options, so they never start Vio by themselves.
            wantLaunch = !isUpdate && El<CheckBox>("LaunchAfter").IsChecked == true;
            wantShortcut = isUpdate || El<CheckBox>("DesktopShortcut").IsChecked == true;
            wantDefault = !isUpdate && El<CheckBox>("DefaultBrowser").IsChecked == true;
            launchAllowed = false;
            installing = true;
            El<Button>("XBtn").IsEnabled = false;
            El<TextBlock>("ProgressTitle").Text = L.S(repair ? "progress.repair" : isUpdate ? "progress.update" : "progress.install");
            El<TextBlock>("StatusText").Text = L.S("progress.prepare");
            removing = false;
            StartProgress();

            if (Web)
            {
                El<TextBlock>("ProgressTitle").Text = L.S("web.download");
                El<TextBlock>("StatusText").Text = L.S("web.progress.start");
            }
            else StartTips();

            var dir = installDir;
            var thread = new Thread(() => RunInstall(dir)) { IsBackground = true };
            thread.Start();
        }

        void StartTips()
        {
            tipIndex = 0;
            if (tipTimer != null) tipTimer.Stop();
            tipTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3.6) };
            tipTimer.Tick += delegate { NextTip(); };
            tipTimer.Start();
        }

        // Web installer: download finished and verified, now the same install as the full one.
        void BeginInstallPhase()
        {
            targetProgress = 0;
            shownProgress = 0;
            UpdateBar();
            El<TextBlock>("ProgressTitle").Text = L.S(repair ? "progress.repair" : isUpdate ? "progress.update" : "progress.install");
            El<TextBlock>("StatusText").Text = L.S("progress.prepare");
            StartTips();
        }

        static string Mb(long bytes)
        {
            return (bytes / 1048576.0).ToString(bytes < 10 * 1048576L ? "0.0" : "0");
        }

        string DownloadStatus(long done, long total, double bytesPerSec)
        {
            string left = "…";
            if (bytesPerSec > 1 && total > done)
            {
                double secs = (total - done) / bytesPerSec;
                left = secs < 60 ? L.F("web.seconds", Math.Max(1, (int)Math.Ceiling(secs))) : L.F("web.minutes", (int)Math.Ceiling(secs / 60));
            }
            return L.F("web.progress", Mb(done), Mb(Math.Max(total, done)), (bytesPerSec / 1048576.0).ToString("0.0"), left);
        }

        // Downloads the newest release into tempDir (bar 0–100%, speed and time left), verified.
        string DownloadRelease(string tempDir)
        {
            var rel = release ?? WebRelease.Latest();
            Dispatcher.BeginInvoke(new Action(() => UseRelease(rel)));
            var file = System.IO.Path.Combine(tempDir, "Vio-Setup.exe");
            var lastUi = DateTime.MinValue;
            var lastTime = DateTime.UtcNow;
            long lastBytes = 0;
            double speed = 0;
            WebRelease.Download(rel, file, (done, total) =>
            {
                var now = DateTime.UtcNow;
                double dt = (now - lastTime).TotalSeconds;
                if (dt >= 0.5)
                {
                    double sample = (done - lastBytes) / dt;
                    speed = speed == 0 ? sample : speed * 0.7 + sample * 0.3;
                    lastTime = now;
                    lastBytes = done;
                }
                if ((now - lastUi).TotalMilliseconds < 200 && done != total) return;
                lastUi = now;
                if (total > 0) SetTarget(100.0 * done / total);
                var text = DownloadStatus(done, total, speed);
                Dispatcher.BeginInvoke(new Action(() => El<TextBlock>("StatusText").Text = text));
            });
            // FIFO with the progress updates above, so the reset is not overtaken.
            Dispatcher.Invoke(new Action(BeginInstallPhase), DispatcherPriority.Normal);
            return file;
        }

        void NextTip()
        {
            var status = El<TextBlock>("StatusText");
            var text = L.Tips[tipIndex % L.Tips.Length];
            tipIndex++;
            if (!motion) { status.Text = text; return; }
            var outAnim = new DoubleAnimation(0, Ms(180));
            outAnim.Completed += delegate
            {
                status.Text = text;
                status.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, Ms(320)));
            };
            status.BeginAnimation(OpacityProperty, outAnim);
        }

        void UpdateBar()
        {
            var track = El<Grid>("Track");
            var fill = El<Border>("Fill");
            double p = Math.Max(0, Math.Min(100, shownProgress));
            // The full-width fill slides in from the left: transform only, no relayout.
            ((TranslateTransform)fill.RenderTransform).X = -track.ActualWidth * (1 - p / 100);
            fill.Opacity = track.ActualWidth > 0 && p > 0 ? 1 : 0;
            El<TextBlock>("PercentText").Text = ((int)Math.Round(p)) + "%";
        }

        void SetTarget(double p)
        {
            Dispatcher.BeginInvoke(new Action(() =>
            {
                if (p > targetProgress) targetProgress = p;
            }));
        }

        void RunInstall(string dir)
        {
            string tempDir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "vio-setup-" + Guid.NewGuid().ToString("N"));
            try
            {
                Directory.CreateDirectory(tempDir);
                string payload = System.IO.Path.Combine(tempDir, "Vio-Setup.exe");

                // 1. Web: download and verify first. Full: unpack the embedded installer (0–8%).
                if (Web) payload = DownloadRelease(tempDir);
                else ExtractPayload(payload, part => SetTarget(8 * part));
                // Expected size on disk; the web build estimates it from the download.
                long expected = !Web && Config.TotalBytes > 0 ? Config.TotalBytes : Math.Max(1, new FileInfo(payload).Length * 4);

                // 2. Run it silently; progress = bytes written into the install folder (8–98%).
                var started = DateTime.UtcNow.AddSeconds(-2);
                var psi = new ProcessStartInfo(payload, PayloadArgs(dir))
                {
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                int exit;
                using (var proc = Process.Start(psi))
                {
                    while (!proc.WaitForExit(250))
                    {
                        long written = WrittenSince(dir, started);
                        double bytes = Math.Min(1.0, (double)written / expected);
                        // NSIS unpacks its archive before copying anything: ease forward by time meanwhile.
                        double secs = (DateTime.UtcNow - started).TotalSeconds;
                        double byTime = 1 - Math.Exp(-secs / 12.0);
                        SetTarget(8 + 90.0 * Math.Max(bytes, 0.55 * byTime));
                    }
                    exit = proc.ExitCode;
                }
                if (exit != 0)
                    throw new Exception(L.S("error.files"));
                if (!File.Exists(System.IO.Path.Combine(dir, "Vio.exe")))
                    throw new Exception(L.S("error.files"));
                SetTarget(100);
                Dispatcher.BeginInvoke(new Action(() => Finish(dir)));
            }
            catch (Exception ex)
            {
                // Web errors are one plain sentence already; ask GitHub again on retry.
                bool plain = ex is SetupError;
                var msg = plain || !Web ? ex.Message : L.S("web.server");
                Dispatcher.BeginInvoke(new Action(() =>
                {
                    if (Web) release = null;
                    Fail(msg, !plain && !Web);
                }));
            }
            finally
            {
                // The downloaded or unpacked installer never stays behind.
                try { Directory.Delete(tempDir, true); } catch { }
            }
        }

        static long WrittenSince(string dir, DateTime sinceUtc)
        {
            long sum = 0;
            try
            {
                if (!Directory.Exists(dir)) return 0;
                foreach (var f in new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories))
                {
                    try
                    {
                        if (f.CreationTimeUtc >= sinceUtc || f.LastWriteTimeUtc >= sinceUtc) sum += f.Length;
                    }
                    catch { }
                }
            }
            catch { }
            return sum;
        }

        void StopTimers()
        {
            if (tipTimer != null) tipTimer.Stop();
            installing = false;
            El<Button>("XBtn").IsEnabled = true;
        }

        void Finish(string dir)
        {
            StopTimers();
            installDir = dir;
            if (!wantShortcut)
            {
                try
                {
                    var lnk = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Vio.lnk");
                    if (File.Exists(lnk)) File.Delete(lnk);
                }
                catch { }
                El<TextBlock>("DoneText").Text = L.S("done.noshortcut");
            }
            if (isUpdate)
            {
                El<TextBlock>("DoneTitle").Text = L.S(repair ? "done.repaired.title" : "done.updated.title");
                El<TextBlock>("DoneText").Text = L.S(repair ? "done.repaired.text" : "done.updated.text");
            }

            // Let the bar reach 100% before switching.
            var wait = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(motion ? 700 : 50) };
            wait.Tick += delegate
            {
                wait.Stop();
                if (progressTimer != null) progressTimer.Stop();
                if (wantLaunch)
                {
                    // Still show the done screen briefly, then hand over to the browser.
                    ShowDone();
                    var go = new DispatcherTimer { Interval = TimeSpan.FromSeconds(motion ? 2.2 : 0.8) };
                    go.Tick += delegate { go.Stop(); launchAllowed = true; Launch(); OfferDefaultBrowser(); Close(); };
                    go.Start();
                    El<Button>("LaunchBtn").Content = L.S("done.launching");
                    El<Button>("LaunchBtn").IsEnabled = false;
                    return;
                }
                ShowDone();
                OfferDefaultBrowser();
            };
            wait.Start();
        }

        // Windows only lets the user choose: open the Default apps page, change nothing ourselves.
        void OfferDefaultBrowser()
        {
            if (!wantDefault) return;
            try { Process.Start(new ProcessStartInfo("ms-settings:defaultapps") { UseShellExecute = true }); }
            catch { }
        }

        void ShowDone()
        {
            Flash();
            ShowPage(El<Grid>("PageDone"));
            El<Button>("CloseBtn").Focus();
            ShowCheck();
        }

        // The check mark eases in right after the flash.
        void ShowCheck()
        {
            var art = El<Canvas>("CheckArt");
            if (!motion) return;
            var scale = new ScaleTransform(0.8, 0.8);
            art.RenderTransform = scale;
            var grow = new DoubleAnimation(0.8, 1, Ms(240)) { BeginTime = TimeSpan.FromMilliseconds(220), EasingFunction = EaseOut() };
            scale.BeginAnimation(ScaleTransform.ScaleXProperty, grow);
            scale.BeginAnimation(ScaleTransform.ScaleYProperty, grow);
            var mark = El<System.Windows.Shapes.Path>("CheckMark");
            mark.Opacity = 0;
            mark.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, Ms(240)) { BeginTime = TimeSpan.FromMilliseconds(340) });
        }

        void Fail(string message, bool hint = true)
        {
            StopTimers();
            if (progressTimer != null) progressTimer.Stop();
            El<TextBlock>("ErrorText").Text = hint ? message + " " + L.S("error.hint") : message;
            Dim();
            ShowPage(El<Grid>("PageError"));
        }

        void Launch()
        {
            if (!launchAllowed) return;
            launchAllowed = false;
            try
            {
                var exe = System.IO.Path.Combine(installDir, "Vio.exe");
                if (File.Exists(exe)) Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true, WorkingDirectory = installDir });
            }
            catch { }
        }

        protected override void OnClosing(System.ComponentModel.CancelEventArgs e)
        {
            if (installing) { e.Cancel = true; return; }
            CompositionTarget.Rendering -= OnFrame;
            base.OnClosing(e);
        }
    }
}
