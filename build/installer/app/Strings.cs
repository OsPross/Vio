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
