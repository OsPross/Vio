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
        [STAThread]
        public static int Main()
        {
            var app = new Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            var win = new SetupWindow();
            return app.Run(win);
        }
    }

    public class SetupWindow : Window
    {
        readonly Grid root;
        readonly bool motion;
        readonly Random rng = new Random();
        string installDir;
        readonly bool isUpdate;
        Grid currentPage;
        bool installing;
        double shownProgress;
        double targetProgress;
        DispatcherTimer progressTimer;
        DispatcherTimer tipTimer;
        int tipIndex;
        DateTime orbitStart = DateTime.Now;

        static readonly string[] Tips =
        {
            "Kliknij kłódkę w pasku adresu, żeby zobaczyć uprawnienia strony",
            "Ctrl+F szuka tekstu na stronie",
            "Przeciągnij kartę poza okno, żeby otworzyć ją osobno",
            "Mini odtwarzacz w pasku bocznym steruje muzyką z każdej karty",
            "Prawy klik na karcie pozwala ją przypiąć albo wyciszyć",
        };

        public SetupWindow()
        {
            Title = "Instalator Vio";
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

            // Test hook: VIO_SETUP_DIR installs into another folder.
            var testDir = Environment.GetEnvironmentVariable("VIO_SETUP_DIR");
            var existing = string.IsNullOrEmpty(testDir) ? ExistingInstallDir() : null;
            isUpdate = existing != null;
            installDir = !string.IsNullOrEmpty(testDir) ? testDir : existing ?? System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Vio");

            var orb = new BitmapImage();
            using (var s = Res("orb.png"))
            {
                orb.BeginInit();
                orb.CacheOption = BitmapCacheOption.OnLoad;
                orb.StreamSource = s;
                orb.EndInit();
            }
            El<Image>("Orb").Source = orb;
            El<TextBlock>("VersionText").Text = "wersja " + Config.Version;
            El<TextBlock>("DirText").Text = installDir;
            if (isUpdate)
            {
                El<TextBlock>("WelcomeTitle").Text = "Aktualizacja Vio";
                El<TextBlock>("WelcomeText").Text =
                    "Masz już Vio. Zainstaluję nową wersję, a zakładki, hasła i ustawienia zostaną na miejscu.";
                El<Button>("InstallBtn").Content = "Zaktualizuj";
                El<FrameworkElement>("OptionsBtn").Visibility = Visibility.Collapsed;
            }

            Wire();
            currentPage = El<Grid>("PageWelcome");
            Loaded += delegate
            {
                ClipBody();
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

        void Wire()
        {
            El<UIElement>("DragBar").MouseLeftButtonDown += delegate { DragMove(); };
            El<UIElement>("Hero").MouseLeftButtonDown += delegate { DragMove(); };
            El<Button>("MinBtn").Click += delegate { WindowState = WindowState.Minimized; };
            El<Button>("XBtn").Click += delegate { if (!installing) Close(); };
            El<Button>("CloseBtn").Click += delegate { Close(); };
            El<Button>("ErrorCloseBtn").Click += delegate { Close(); };
            El<Button>("InstallBtn").Click += delegate { BeginInstall(); };
            El<Button>("RetryBtn").Click += delegate { ShowPage(El<Grid>("PageWelcome")); };
            El<Button>("LaunchBtn").Click += delegate { Launch(); Close(); };
            El<Button>("OptionsBtn").Click += delegate { ToggleOptions(); };
            El<Button>("ChangeDir").Click += delegate { PickDir(); };
            KeyDown += delegate (object s, KeyEventArgs e)
            {
                if (e.Key == Key.Escape && !installing && currentPage == El<Grid>("PageWelcome")) Close();
            };
        }

        // ── ambient animation ────────────────────────────────────

        void StartAmbient()
        {
            if (!motion) { PlaceDot(0); return; }

            // Orb floats; glow breathes.
            var orb = El<Image>("Orb");
            var lift = new TranslateTransform();
            var pulse = new ScaleTransform(1, 1);
            var group = new TransformGroup();
            group.Children.Add(pulse);
            group.Children.Add(lift);
            orb.RenderTransform = group;
            lift.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(-7, 7, Ms(3800))
            {
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
            });

            var glow = El<Ellipse>("Glow");
            var glowScale = new ScaleTransform(1, 1);
            glow.RenderTransform = glowScale;
            var breathe = new DoubleAnimation(0.92, 1.1, Ms(4200))
            {
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
            };
            glowScale.BeginAnimation(ScaleTransform.ScaleXProperty, breathe);
            glowScale.BeginAnimation(ScaleTransform.ScaleYProperty, breathe);
            glow.BeginAnimation(OpacityProperty, new DoubleAnimation(0.55, 0.95, Ms(4200))
            {
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
            });

            // Aurora drifts.
            Drift(El<Rectangle>("Aurora1"), new Point(0.22, 0.4), new Point(0.34, 0.55), 9000);
            Drift(El<Rectangle>("Aurora2"), new Point(0.85, 0.95), new Point(0.7, 0.8), 11000);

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

        void Drift(Rectangle rect, Point a, Point b, double ms)
        {
            var brush = (RadialGradientBrush)rect.Fill;
            var anim = new PointAnimation(a, b, Ms(ms))
            {
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
            };
            brush.BeginAnimation(RadialGradientBrush.CenterProperty, anim);
            brush.BeginAnimation(RadialGradientBrush.GradientOriginProperty, anim);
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
                    Fill = new SolidColorBrush(Color.FromArgb((byte)(70 + rng.Next(110)), 220, 210, 255)),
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
                var twinkle = new DoubleAnimation(0.2, 1, new Duration(TimeSpan.FromSeconds(1.5 + rng.NextDouble() * 2.5)))
                {
                    AutoReverse = true,
                    RepeatBehavior = RepeatBehavior.Forever,
                };
                dot.BeginAnimation(OpacityProperty, twinkle);
            }
        }

        void OnFrame(object sender, EventArgs e)
        {
            PlaceDot((DateTime.Now - orbitStart).TotalSeconds);
        }

        // A small moon circles the orb on a tilted ellipse, passing behind it.
        void PlaceDot(double seconds)
        {
            var dot = El<Ellipse>("Dot");
            var layer = El<Canvas>("DotLayer");
            double t = seconds * (2 * Math.PI / 9.0);
            double a = 145, b = 46, tilt = -16 * Math.PI / 180;
            double x = a * Math.Cos(t), y = b * Math.Sin(t);
            double rx = x * Math.Cos(tilt) - y * Math.Sin(tilt);
            double ry = x * Math.Sin(tilt) + y * Math.Cos(tilt);
            Canvas.SetLeft(dot, 160 + rx - dot.Width / 2);
            Canvas.SetTop(dot, 160 + ry - dot.Height / 2);
            bool front = Math.Sin(t) > 0;
            Panel.SetZIndex(layer, front ? 3 : 1);
            dot.Opacity = front ? 1 : 0.45;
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
            var fade = new DoubleAnimation(0, Ms(160));
            fade.Completed += delegate { old.Visibility = Visibility.Collapsed; };
            old.BeginAnimation(OpacityProperty, fade);
            var shift = new TranslateTransform();
            old.RenderTransform = shift;
            shift.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(-18, Ms(160)));
            EnterPage(next, 0.12);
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
                var begin = TimeSpan.FromSeconds(delaySec + i * 0.06);
                child.Opacity = 0;
                child.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, Ms(420)) { BeginTime = begin });
                var move = new TranslateTransform(0, 14);
                child.RenderTransform = move;
                move.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(14, 0, Ms(520))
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
            El<Button>("OptionsBtn").Content = open ? "Ukryj opcje" : "Opcje instalacji";
            var shown = open ? opts : features;
            if (!motion) return;
            shown.Opacity = 0;
            shown.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, Ms(260)));
            var move = new TranslateTransform(0, 8);
            shown.RenderTransform = move;
            move.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(8, 0, Ms(320)) { EasingFunction = EaseOut() });
        }

        void PickDir()
        {
            using (var dlg = new System.Windows.Forms.FolderBrowserDialog())
            {
                dlg.Description = "Wybierz folder, w którym ma się znaleźć Vio";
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
        bool VioRunning()
        {
            var target = System.IO.Path.GetFullPath(installDir).TrimEnd('\\') + "\\";
            bool found = false;
            foreach (var p in Process.GetProcessesByName("Vio"))
            {
                try
                {
                    var exe = p.MainModule.FileName;
                    if (exe.StartsWith(target, StringComparison.OrdinalIgnoreCase)) found = true;
                }
                catch { found = true; } // can't inspect it: be safe
                finally { p.Dispose(); }
            }
            return found;
        }

        void BeginInstall()
        {
            var note = El<FrameworkElement>("RunningNote");
            if (VioRunning())
            {
                note.Visibility = Visibility.Visible;
                if (motion)
                {
                    var shake = new TranslateTransform();
                    note.RenderTransform = shake;
                    var anim = new DoubleAnimationUsingKeyFrames { Duration = Ms(360) };
                    foreach (var v in new double[] { 0, -6, 6, -4, 4, 0 })
                        anim.KeyFrames.Add(new EasingDoubleKeyFrame(v));
                    shake.BeginAnimation(TranslateTransform.XProperty, anim);
                }
                return;
            }
            note.Visibility = Visibility.Collapsed;

            installing = true;
            El<Button>("XBtn").IsEnabled = false;
            El<TextBlock>("ProgressTitle").Text = isUpdate ? "Aktualizuję Vio" : "Instaluję Vio";
            El<TextBlock>("StatusText").Text = "Przygotowuję pliki";
            shownProgress = 0;
            targetProgress = 0;
            UpdateBar();
            ShowPage(El<Grid>("PageProgress"));

            progressTimer = new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(16) };
            progressTimer.Tick += delegate
            {
                shownProgress += (targetProgress - shownProgress) * 0.08;
                UpdateBar();
            };
            progressTimer.Start();

            tipIndex = 0;
            tipTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3.6) };
            tipTimer.Tick += delegate { NextTip(); };
            tipTimer.Start();

            var dir = installDir;
            var thread = new Thread(() => RunInstall(dir)) { IsBackground = true };
            thread.Start();
        }

        void NextTip()
        {
            var status = El<TextBlock>("StatusText");
            var text = Tips[tipIndex % Tips.Length];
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
            double p = Math.Max(0, Math.Min(100, shownProgress));
            El<Border>("Fill").Width = track.ActualWidth * p / 100;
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

                // 1. Unpack the embedded installer (0–8%).
                using (var src = Res("payload.exe"))
                using (var dst = File.Create(payload))
                {
                    var buf = new byte[1 << 20];
                    long total = src.Length, done = 0;
                    int n;
                    while ((n = src.Read(buf, 0, buf.Length)) > 0)
                    {
                        dst.Write(buf, 0, n);
                        done += n;
                        SetTarget(8.0 * done / total);
                    }
                }

                // 2. Run it silently; progress = bytes written into the install folder (8–98%).
                var started = DateTime.UtcNow.AddSeconds(-2);
                var psi = new ProcessStartInfo(payload, "/S /D=" + dir)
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
                        double bytes = Math.Min(1.0, (double)written / Config.TotalBytes);
                        // NSIS unpacks its archive before copying anything: ease forward by time meanwhile.
                        double secs = (DateTime.UtcNow - started).TotalSeconds;
                        double byTime = 1 - Math.Exp(-secs / 12.0);
                        SetTarget(8 + 90.0 * Math.Max(bytes, 0.55 * byTime));
                    }
                    exit = proc.ExitCode;
                }
                if (exit != 0)
                    throw new Exception("Instalator zakończył się kodem " + exit + ".");
                if (!File.Exists(System.IO.Path.Combine(dir, "Vio.exe")))
                    throw new Exception("Nie znaleziono Vio w wybranym folderze po instalacji.");
                SetTarget(100);
                Dispatcher.BeginInvoke(new Action(() => Finish(dir)));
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
            if (El<CheckBox>("DesktopShortcut").IsChecked != true && !isUpdate)
            {
                try
                {
                    var lnk = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Vio.lnk");
                    if (File.Exists(lnk)) File.Delete(lnk);
                }
                catch { }
                El<TextBlock>("DoneText").Text = "Vio znajdziesz w menu Start. Miłego przeglądania.";
            }
            if (isUpdate)
            {
                El<TextBlock>("DoneTitle").Text = "Vio jest aktualne";
                El<TextBlock>("DoneText").Text = "Nowa wersja jest zainstalowana. Wszystkie Twoje dane zostały na miejscu.";
            }

            // Let the bar reach 100% before switching.
            var wait = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(motion ? 700 : 50) };
            wait.Tick += delegate
            {
                wait.Stop();
                if (progressTimer != null) progressTimer.Stop();
                if (El<CheckBox>("LaunchAfter").IsChecked == true && !isUpdate)
                {
                    // Still show the done screen briefly, then hand over to the browser.
                    ShowDone();
                    var go = new DispatcherTimer { Interval = TimeSpan.FromSeconds(motion ? 2.2 : 0.8) };
                    go.Tick += delegate { go.Stop(); Launch(); Close(); };
                    go.Start();
                    El<Button>("LaunchBtn").Content = "Otwieram Vio…";
                    El<Button>("LaunchBtn").IsEnabled = false;
                    return;
                }
                ShowDone();
            };
            wait.Start();
        }

        void ShowDone()
        {
            ShowPage(El<Grid>("PageDone"));
            DrawCheck();
            Celebrate();
        }

        void DrawCheck()
        {
            var circle = El<System.Windows.Shapes.Path>("CheckCircle");
            var mark = El<System.Windows.Shapes.Path>("CheckMark");
            double c = 2 * Math.PI * 36 / circle.StrokeThickness;
            double m = 48.0 / mark.StrokeThickness;
            circle.StrokeDashArray = new DoubleCollection(new[] { c, c });
            mark.StrokeDashArray = new DoubleCollection(new[] { m, m });
            if (!motion) return;
            circle.StrokeDashOffset = c;
            mark.StrokeDashOffset = m;
            circle.BeginAnimation(Shape.StrokeDashOffsetProperty, new DoubleAnimation(c, 0, Ms(700))
            {
                BeginTime = TimeSpan.FromMilliseconds(150),
                EasingFunction = EaseOut(),
            });
            mark.BeginAnimation(Shape.StrokeDashOffsetProperty, new DoubleAnimation(m, 0, Ms(380))
            {
                BeginTime = TimeSpan.FromMilliseconds(720),
                EasingFunction = EaseOut(),
            });
        }

        // The orb swells once and throws a ring of light.
        void Celebrate()
        {
            if (!motion) return;
            var group = El<Image>("Orb").RenderTransform as TransformGroup;
            if (group != null)
            {
                var scale = (ScaleTransform)group.Children[0];
                var pop = new DoubleAnimation(1, 1.08, Ms(320))
                {
                    AutoReverse = true,
                    EasingFunction = new BackEase { EasingMode = EasingMode.EaseOut, Amplitude = 0.4 },
                };
                scale.BeginAnimation(ScaleTransform.ScaleXProperty, pop);
                scale.BeginAnimation(ScaleTransform.ScaleYProperty, pop);
            }
            var stage = El<Grid>("Stage");
            var wave = new Ellipse
            {
                Width = 170,
                Height = 170,
                StrokeThickness = 2,
                Stroke = new SolidColorBrush(Color.FromRgb(196, 181, 253)),
                RenderTransformOrigin = new Point(0.5, 0.5),
                IsHitTestVisible = false,
            };
            Panel.SetZIndex(wave, 0);
            var grow = new ScaleTransform(1, 1);
            wave.RenderTransform = grow;
            stage.Children.Add(wave);
            var spread = new DoubleAnimation(1, 2.1, Ms(1100)) { EasingFunction = EaseOut() };
            grow.BeginAnimation(ScaleTransform.ScaleXProperty, spread);
            grow.BeginAnimation(ScaleTransform.ScaleYProperty, spread);
            var vanish = new DoubleAnimation(0.9, 0, Ms(1100));
            vanish.Completed += delegate { stage.Children.Remove(wave); };
            wave.BeginAnimation(OpacityProperty, vanish);
        }

        void Fail(string message)
        {
            StopTimers();
            if (progressTimer != null) progressTimer.Stop();
            El<TextBlock>("ErrorText").Text = message + " Spróbuj jeszcze raz. Jeśli to się powtarza, uruchom ponownie komputer.";
            ShowPage(El<Grid>("PageError"));
        }

        void Launch()
        {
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
