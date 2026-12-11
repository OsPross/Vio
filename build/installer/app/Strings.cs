// All texts of the installer, Polish and English. The language follows Windows.
using System.Collections.Generic;
using System.Globalization;

namespace VioSetup
{
    static class L
    {
        public static readonly bool Pl = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";

        // key -> { Polish, English }
        static readonly Dictionary<string, string[]> Map = new Dictionary<string, string[]>
        {
            { "window", new[] { "Instalator Vio", "Vio Setup" } },
            { "version", new[] { "wersja {0}", "version {0}" } },
            { "minimize", new[] { "Minimalizuj", "Minimize" } },
            { "close", new[] { "Zamknij", "Close" } },
            { "welcome.title", new[] { "Witaj w Vio", "Welcome to Vio" } },
            { "welcome.text", new[] {
                "Spokojna, prywatna przeglądarka. Instalacja zajmie mniej niż minutę.",
                "A calm, private browser. Installing takes less than a minute." } },
            { "feature.private", new[] { "Tryb prywatny, który niczego nie zapisuje", "A private mode that saves nothing" } },
            { "feature.tor", new[] { "Karty Tor jednym kliknięciem", "Tor tabs in one click" } },
            { "feature.block", new[] { "Blokowanie reklam i zaszyfrowany sejf haseł", "Ad blocking and an encrypted password vault" } },
            { "options.folder", new[] { "Folder instalacji", "Install folder" } },
            { "options.change", new[] { "Zmień", "Change" } },
            { "options.shortcut", new[] { "Skrót na pulpicie", "Desktop shortcut" } },
            { "options.launch", new[] { "Uruchom Vio po instalacji", "Open Vio after installing" } },
            { "options.default", new[] { "Ustaw jako domyślną przeglądarkę", "Make Vio my default browser" } },
            { "options.show", new[] { "Opcje instalacji", "Install options" } },
            { "options.hide", new[] { "Ukryj opcje", "Hide options" } },
            { "options.pick", new[] { "Wybierz folder, w którym ma się znaleźć Vio", "Choose where Vio should go" } },
            { "running", new[] {
                "Vio jest teraz otwarte. Zamknij je, a potem kliknij jeszcze raz.",
                "Vio is open right now. Close it, then click again." } },
            { "install", new[] { "Zainstaluj", "Install" } },
            { "installed.title", new[] { "Vio jest już zainstalowane", "Vio is already installed" } },
            { "installed.newer", new[] {
                "Masz wersję {0}, a ten instalator ma wersję {1}.",
                "You have version {0}; this installer has version {1}." } },
            { "installed.same", new[] { "Masz już wersję {0}, tę samą co ten instalator.", "You already have version {0}, the same as this installer." } },
            { "installed.note", new[] {
                "Napraw wgrywa pliki programu od nowa. Zakładki, hasła i ustawienia zostają.",
                "Repair puts the program files back. Bookmarks, passwords and settings stay." } },
            { "update.button", new[] { "Aktualizuj", "Update" } },
            { "repair.button", new[] { "Napraw", "Repair" } },
            { "uninstall.button", new[] { "Odinstaluj", "Uninstall" } },
            { "progress.repair", new[] { "Naprawiam Vio", "Repairing Vio" } },
            { "done.repaired.title", new[] { "Vio jest naprawione", "Vio is repaired" } },
            { "done.repaired.text", new[] {
                "Pliki programu są wgrane od nowa. Twoje dane zostały na miejscu.",
                "The program files are fresh again. Your data is where you left it." } },
            { "news.title", new[] { "Co nowego w {0}", "What's new in {0}" } },
            { "news.next", new[] { "Dalej", "Next" } },
            { "progress.install", new[] { "Instaluję Vio", "Installing Vio" } },
            { "progress.update", new[] { "Aktualizuję Vio", "Updating Vio" } },
            { "progress.prepare", new[] { "Przygotowuję pliki", "Preparing files" } },
            { "done.title", new[] { "Vio jest gotowe", "Vio is ready" } },
            { "done.text", new[] {
                "Skrót czeka na pulpicie i w menu Start. Miłego przeglądania.",
                "You will find it on the desktop and in the Start menu. Enjoy." } },
            { "done.noshortcut", new[] {
                "Vio znajdziesz w menu Start. Miłego przeglądania.",
                "You will find Vio in the Start menu. Enjoy." } },
            { "done.updated.title", new[] { "Vio jest aktualne", "Vio is up to date" } },
            { "done.updated.text", new[] {
                "Nowa wersja jest zainstalowana. Wszystkie Twoje dane zostały na miejscu.",
                "The new version is installed. All your data is where you left it." } },
            { "done.launch", new[] { "Uruchom Vio", "Open Vio" } },
            { "done.launching", new[] { "Otwieram Vio…", "Opening Vio…" } },
            { "uninstall.window", new[] { "Odinstaluj Vio", "Uninstall Vio" } },
            { "uninstall.title", new[] { "Odinstalować Vio?", "Uninstall Vio?" } },
            { "uninstall.keep", new[] { "Zachowaj moje dane", "Keep my data" } },
            { "uninstall.keepNote", new[] {
                "Zakładki, hasła i ustawienia wrócą po ponownej instalacji.",
                "Bookmarks, passwords and settings come back if you reinstall." } },
            { "uninstall.why", new[] { "Dlaczego odchodzisz? (nieobowiązkowe)", "Why are you leaving? (optional)" } },
            { "why.missing", new[] { "Brakuje mi funkcji", "Missing a feature" } },
            { "why.sites", new[] { "Strony nie działają", "Sites don't work" } },
            { "why.slow", new[] { "Działa za wolno", "Too slow" } },
            { "why.other", new[] { "Wolę inną przeglądarkę", "I prefer another browser" } },
            { "why.test", new[] { "To był tylko test", "Just trying it out" } },
            { "uninstall.local", new[] { "Odpowiedź zostaje tylko na tym komputerze.", "Your answer stays on this computer only." } },
            { "uninstall.cancel", new[] { "Anuluj", "Cancel" } },
            { "confirm.title", new[] { "Usunąć też dane?", "Delete your data too?" } },
            { "confirm.text", new[] {
                "Zakładki, hasła i ustawienia znikną na zawsze. Tego nie da się cofnąć.",
                "Bookmarks, passwords and settings will be gone for good. This cannot be undone." } },
            { "confirm.delete", new[] { "Usuń razem z danymi", "Delete everything" } },
            { "confirm.back", new[] { "Wróć", "Go back" } },
            { "progress.uninstall", new[] { "Odinstalowuję Vio", "Uninstalling Vio" } },
            { "progress.removing", new[] { "Usuwam pliki programu", "Removing program files" } },
            { "removed.title", new[] { "Vio zostało odinstalowane", "Vio has been uninstalled" } },
            { "removed.kept", new[] { "Twoje dane zostały na tym komputerze.", "Your data is still on this computer." } },
            { "removed.deleted", new[] { "Twoje dane też zostały usunięte.", "Your data was deleted too." } },
            { "removed.partial", new[] { "Części danych nie udało się usunąć.", "Some of your data could not be deleted." } },
            { "version.latest", new[] { "najnowsza wersja", "latest version" } },
            { "web.checking", new[] { "Sprawdzam, jaka wersja Vio jest najnowsza…", "Checking for the newest Vio…" } },
            { "web.newer", new[] { "Masz wersję {0}, a najnowsza to {1}.", "You have version {0}; the newest is {1}." } },
            { "web.latest.title", new[] { "Masz najnowsze Vio", "You have the newest Vio" } },
            { "web.latest.text", new[] {
                "Wersja {0} jest aktualna. Jeśli coś nie działa, Napraw wgra pliki programu od nowa.",
                "Version {0} is current. If something is off, Repair puts the program files back." } },
            { "web.download", new[] { "Pobieram Vio", "Downloading Vio" } },
            { "web.progress", new[] { "{0} z {1} MB · {2} MB/s · zostało {3}", "{0} of {1} MB · {2} MB/s · {3} left" } },
            { "web.progress.start", new[] { "Łączę się z serwerem", "Connecting" } },
            { "web.seconds", new[] { "ok. {0} s", "about {0} s" } },
            { "web.minutes", new[] { "ok. {0} min", "about {0} min" } },
            { "web.offline", new[] { "Nie mogę połączyć się z internetem, sprawdź połączenie.", "Vio can't reach the internet; check your connection." } },
            { "web.limit", new[] { "GitHub chwilowo ogranicza pobieranie, spróbuj za kilka minut.", "GitHub is limiting downloads for a moment; try again in a few minutes." } },
            { "web.norelease", new[] { "Nie znalazłem wersji Vio do pobrania.", "No Vio version is available to download." } },
            { "web.server", new[] { "Serwer z Vio nie odpowiada tak, jak powinien.", "The Vio download server is not responding properly." } },
            { "web.broken", new[] {
                "Pobrany plik nie przeszedł sprawdzenia, więc go nie zainstalowałem.",
                "The downloaded file failed its check, so it was not installed." } },
            { "error.uninstall", new[] { "Nie udało się odinstalować Vio.", "Vio could not be uninstalled." } },
            { "error.title", new[] { "Coś poszło nie tak", "Something went wrong" } },
            { "error.retry", new[] { "Spróbuj ponownie", "Try again" } },
            { "error.hint", new[] {
                "Spróbuj jeszcze raz. Jeśli to się powtarza, uruchom ponownie komputer.",
                "Try again. If it keeps happening, restart your computer." } },
            { "error.files", new[] { "Nie udało się wgrać plików Vio.", "Vio's files could not be installed." } },
        };

        public static readonly string[] Tips = Pl
            ? new[]
            {
                "Kliknij kłódkę w pasku adresu, żeby zobaczyć uprawnienia strony",
                "Ctrl+F szuka tekstu na stronie",
                "Przeciągnij kartę poza okno, żeby otworzyć ją osobno",
                "Mini odtwarzacz w pasku bocznym steruje muzyką z każdej karty",
                "Prawy klik na karcie pozwala ją przypiąć albo wyciszyć",
            }
            : new[]
            {
                "Click the lock in the address bar to see a site's permissions",
                "Ctrl+F finds text on the page",
                "Drag a tab out of the window to open it on its own",
                "The mini player in the sidebar controls music from any tab",
                "Right-click a tab to pin or mute it",
            };

        public static string S(string key)
        {
            return Map[key][Pl ? 0 : 1];
        }

        public static string F(string key, params object[] args)
        {
            return string.Format(S(key), args);
        }
    }
}
