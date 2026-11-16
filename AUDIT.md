# AUDIT — Vio (2026-11-16)

Audyt całego repo przed fazami 1–5. Stan wyjściowy: `npm run typecheck` OK, `npm test` OK (26 plików), `npm run lint` 0 błędów / 16 ostrzeżeń.

## Mapa projektu

Ścieżki z briefu, które są w innym miejscu niż zakładano:

| Z briefu | Prawdziwa ścieżka |
|---|---|
| `create-window.cjs` | `electron/windows/create-window.cjs` |
| `wire-guest.cjs` | `electron/windows/wire-guest.cjs` |
| `link-preview-guests.cjs` | `electron/lib/link-preview-guests.cjs` |
| `preload.cjs` | `electron/preload.cjs` |
| `channels.cjs` | `electron/ipc/channels.cjs` |
| `src/store.ts` | `src/store/` (slices: `tabsSlice`, `settingsSlice`, `sessionSlice`, `uiSlice`, `homeSlice`; wejście `store/index.ts`) |
| `src/HomeSearch.tsx` | `src/components/HomeSearch.tsx` |
| `src/AppSidebar.tsx` | `src/components/AppSidebar.tsx` |
| `src/SettingsPage.tsx` | `src/components/settings/SettingsPage.tsx` |
| `src/tabSessionHistory.ts` | `src/lib/tabSessionHistory.ts` |
| `src/ipc-channels.ts` | `src/lib/ipc-channels.ts` (lustro `channels.cjs`, nigdzie nieimportowane) |
| repo instalatorów `OsPross/vio-releases` | nieużywane — `package.json` `build.publish` i `release.yml` publikują do `OsPross/Vio` |

Bez zmian: `electron/main.cjs`, `electron/perf.cjs`, `src/App.tsx`, `src/vite-env.d.ts`, `src/styles.css`, `src/styles/motion.css`, `src/styles/personalize.css`, `build/icon.ico`.

| Obszar | Pliki |
|---|---|
| Adblock Ghostery + boot-gate | `electron/adblock-plus.cjs` (silnik, `installBootGate`, `installRequestGate`, cache `engine.bin` w `userData/adblock-lists/`), `resources/adblock-engine.bin` (silnik dołączony do instalatora), `electron/ipc/register-adblock.cjs`, boot w `electron/main.cjs` (setImmediate po `createWindow`), UI `src/components/settings/sections/AdblockSection.tsx`, `src/components/ShieldPanel.tsx`, pomiar `scripts/measure-yt-adblock.cjs` |
| Tor (chroniony) | `electron/tor.cjs`, `tor-daemon.cjs`, `tor-control.cjs`, `tor-bridges-builtin.cjs`, `tor-keys/`, `src/hooks/useTorSession.ts`, `src/components/TorLanding.tsx`, `src/styles/tor.css` |
| Sejf haseł (chroniony) | `electron/passwords.cjs`, `electron/ipc/register-passwords.cjs`, `electron/webview-preload.cjs` (most autofill), `src/components/PasswordsPanel.tsx`, `src/styles/passwords.css` |
| Rozszerzenia | `electron/extensions.cjs` (electron-chrome-extensions, CRX/ZIP, Web Store), `electron/lib/chrome-extension-id.cjs`, `electron/lib/chrome-webstore-companion.cjs`, `electron/ipc/register-extensions.cjs`, UI `src/components/ExtensionsPage.tsx`, `ExtensionsPopup.tsx`, `ExtToolbarActions.tsx`, `src/styles/extensions-menu.css` |
| Spotify | `electron/spotify.cjs` (PKCE, loopback, API), `electron/spotify-app-config.cjs` (wbudowany Client ID + porty 47831–47835), `electron/ipc/register-spotify.cjs`, `src/widgets/SpotifyWidget.tsx`, `SpotifyGlyph.tsx` |
| Usypianie kart | `src/lib/tabDiscard.ts`, `src/hooks/useTabLifecycle.ts`, `src/features/tabs/TabWebview.tsx` (scroll restore), `TabContent.tsx`, `PerformanceSection.tsx` |
| Widgety | `src/widgets/*` (`registry.ts`, `WidgetStrip.tsx`, `WidgetFrame.tsx`, `snapMath.ts`, `AddWidgetGallery.tsx`, `*Widget.tsx`), `src/store/homeSlice.ts`, `src/styles/widgets.css` |
| Panel Personalizacji | `src/components/personalize/PersonalizeSheet.tsx`, `personalize/tabs/{Look,Layout,Widgets,Sounds}Tab.tsx`, `PzRows.tsx`, `src/styles/personalize.css` |
| Pasek zakładek | `src/components/BookmarksBar.tsx`, `BookmarkPopover.tsx`, `src/lib/bookmarksSync.ts`, `electron/bookmarks.cjs` |
| Strony `about:*` | `src/components/InternalPage.tsx` (router), `BookmarksPage.tsx`, `HistoryPage.tsx`, `DownloadsUI.tsx`, `ExtensionsPage.tsx`, `LibrarySwitcher.tsx`, `AboutPage.tsx`, styl `src/styles/chrome-pages.css` |
| Menu `≡` | `src/components/AppMenu.tsx`, `src/hooks/useAppMenuActions.ts`, styl `src/styles/chrome-flyouts.css` |
| i18n PL/EN | `src/i18n/` (`core.ts`, `useT.ts`, `locales/pl.json`, `locales/en.json`), proces główny `electron/lib/locale.cjs` |
| Sesja / baner awarii | `electron/session.cjs` (`markDirtyOnBoot`, `markCleanExit`), `electron/windows/create-window.cjs` (close), `electron/main.cjs` (before-quit), `src/hooks/useSessionPersist.ts`, `src/features/dialogs/AppOverlays.tsx` |
| Historia kart (back/forward) | `src/lib/tabSessionHistory.ts`, `src/hooks/useBrowserNav.ts` |
| Podgląd linku | `src/features/tabs/LinkPreviewPopover.tsx`, `src/hooks/useLinkPreview.ts`, `electron/lib/link-preview-guests.cjs`, `electron/security.cjs` (`will-attach-webview`), `electron/windows/wire-guest.cjs` |
| Motyw stron | `src/lib/page-scrollbars.ts` (`nativeThemeSource`), `src/store/settingsHelpers.ts` (`applyThemeToDom`), `electron/ipc/register-tabs.cjs` (`nativeTheme.themeSource`) |
| Testy | `test/*.test.{mjs,cjs}` (26 plików, łańcuch w `npm test`), skrypty live w `scripts/` |
| Build | `package.json` `build`, `vite.config.ts`, `.github/workflows/release*.yml` |

## FAZA 0 — lista problemów

Format: **plik:linia** — objaw → przyczyna → poprawka → ryzyko.

### Błędy krytyczne

1. **electron/main.cjs (brak `requestSingleInstanceLock`)** — drugie uruchomienie Vio (skrót na pasku zadań, „uruchom po aktualizacji”) startuje drugi proces na tym samym profilu. Ten proces czyta `session.json` z `dirtyExit:true` (pierwszy proces jeszcze działa) i pokazuje fałszywy baner „Vio została nieoczekiwanie zamknięta”. Dwa procesy piszą też naraz `session.json`, historię i LevelDB `persist:main`. → Dodać blokadę jednej instancji. Drugie uruchomienie fokusuje istniejące okno i otwiera przekazany URL. → Ryzyko niskie.
2. **electron/main.cjs:547 + create-window.cjs:131 (zamknięcie systemu)** — na Windows przy wylogowaniu lub wyłączeniu komputera Electron **nie** wysyła `before-quit`/`will-quit` (to udokumentowane), a okno nie przechodzi przez `close`. `markCleanExit` się nie wykonuje, więc po starcie pojawia się baner awarii. → Obsłużyć `session-end` na oknie (Windows) i `powerMonitor` `shutdown` (Linux/macOS). → Ryzyko niskie.
3. **electron/updater.cjs:107 (`quitAndInstall`)** — instalator NSIS może zabić proces, zanim `before-quit` zapisze czyste wyjście. To możliwy fałszywy baner po aktualizacji. → Wywołać `markCleanExit` przed `quitAndInstall`. → Ryzyko niskie.
4. **electron/main.cjs:300/315 + adblock-plus.cjs:1029 (jeden słuchacz webRequest na zdarzenie)** — Electron trzyma tylko jeden słuchacz na zdarzenie na sesję. Na `persist:main`:
   - `privacy.attachToSession` rejestruje `onHeadersReceived` (blokada ciasteczek stron trzecich), a potem Ghostery `enableBlockingInSession` go **nadpisuje**. Przy wyłączeniu adblocka Ghostery wywołuje `onHeadersReceived(null)` i kasuje go na stałe. **Blokada ciasteczek stron trzecich nie działa, gdy adblock jest włączony.**
   - `metrics.attachNetwork` (`onCompleted`, ruch sieciowy kart w menedżerze zadań) zostaje nadpisany przez hak `noteFirstGuestRequest` w `enableGhostery`. Licznik sieci zatrzymuje się po załadowaniu silnika.
   → Mały hub (`electron/lib/web-request-hub.cjs`), który łączy słuchacze `onHeadersReceived` i `onCompleted` w łańcuch. Ghostery i privacy dostają fasadę sesji, więc kodu `privacy.cjs` nie zmieniam. → Ryzyko średnie (ścieżka sieci). Test jednostkowy huba + test live.

### Błędy funkcjonalne

5. **electron/adblock-plus.cjs:340–400 (cache decyzji)** — cache jest kluczowany samym URL-em. Decyzja zależy jednak od strony źródłowej (filtr same-site, `$domain=`, `$third-party`), typu zasobu i ramki głównej. URL zablokowany na stronie A jest przez 45 s blokowany wszędzie, a URL dopuszczony jako ramka główna przechodzi potem jako zasób. Cache nie jest też czyszczony po zmianie konfiguracji, reguł własnych, wyjątków ani przebudowie silnika (wyłączenie adblocka na stronie działa z opóźnieniem do 45 s). → Klucz `typ|eTLD+1 źródła|url` i czyszczenie przy `setConfig`/`init`/regułach. → Ryzyko niskie.
6. **electron/spotify.cjs:120 `playerErrorPayload`** — **każdy** błąd 403 sterowania odtwarzaczem dostaje kod `dashboard_user`. Komunikat brzmi wtedy „konto nie jest na liście w Developer Dashboard”, także dla 403 typu „Premium required” bez `reason` i dla 403 restrykcji. → Klasyfikować `dashboard_user` tylko po treści „user not registered / developer dashboard”, Premium po `PREMIUM_REQUIRED` lub treści „premium required”. Wydzielić klasyfikację do `electron/lib/spotify-errors.cjs` z testem. → Ryzyko niskie.
7. **electron/lib/link-preview-guests.cjs (licznik `pendingAttach`)** — `will-attach-webview` podglądu zwiększa licznik, a pierwszy **dowolny** webview utworzony później go „zjada”. Jeśli podgląd zamknięto przed attach albo równolegle powstała zwykła karta, zwykła karta zostaje oznaczona jako podgląd i **nie zapisuje historii**. `ids` nigdy nie są czyszczone, bo `unregister` działa tylko przy odmontowaniu zawsze zamontowanego popovera. → Oczekiwania z terminem ważności (ok. 3 s) i sprzątanie `ids` w `destroyed`. → Ryzyko niskie.
8. **electron/popups.cjs:457 / lib/popup-policy.cjs:73 (puste okna)** — `window.open('')`/`about:blank` jest traktowane jak OAuth i dostaje prawdziwe `BrowserWindow` z tłem `#08090c` **bez gestu użytkownika**. Skrypty reklamowe, które otwierają puste okno i nigdy go nie nawigują, zostawiają **czarne puste okno**. → `about:blank` wymaga świeżego gestu, a puste okno, które nie nawiguje w 15 s, jest zamykane. → Ryzyko średnie (OAuth z `window.open('')` zawsze ma gest kliknięcia).
9. **src/lib/tabSessionHistory.ts:20 (heurystyka)** — kliknięcie linku do poprzedniego URL-a (A→B→A) jest traktowane jak „wstecz”, więc stos traci wpis B. Przeszkadza tylko przy przejściach między `about:*` a WWW. → Zostawiam (heurystyka synchronizuje też `goBack` z myszy i z JS strony). Opisane w raporcie.
10. **src/features/tabs/TabWebview.tsx:372 `onStart`** — słucha `did-start-loading`, które nie ma pola `url`, więc kod nic nie robi (martwy). → Usunąć.
11. **src/hooks/useShellEffects.ts:46 + page-scrollbars.ts:57 (motyw „Systemowy” + wymuszony schemat stron)** — przy `themeFollowSystem` i `pageColorScheme` = dark/light `nativeTheme.themeSource` nadpisuje `prefers-color-scheme` **także dla UI Vio**. Synchronizacja z OS czyta wtedy wymuszoną wartość zamiast prawdziwego motywu systemu. → Ograniczenie Electrona (jeden `themeSource` na proces). Zostawiam i opisuję. Ścieżki główne są poprawne: jasny motyw daje jasne strony, „Ciemne” wymusza ciemne przy jasnym motywie.

### Wydajność

12. **src/hooks/useShellEffects.ts:34 + settingsHelpers.ts:216 `applyThemeToDom`** — uruchamia się przy **każdej** zmianie dowolnego ustawienia (zależność `[settings]`): przeciąganie suwaka szkła, szerokość sidebara, wpisywanie w polach ustawień. Za każdym razem robi `document.startViewTransition` (zrzut i przenikanie całego okna) i dwa wywołania IPC (`setTitleBar`, `setNativeTheme`). → Wywoływać tylko przy zmianie pól motywu, a View Transition tylko przy zmianie `theme`. → Ryzyko niskie.
13. **src/App.tsx:45–47, AppChrome.tsx:238, BrowserChrome.tsx, TabContent.tsx, ui/Select.tsx** — selektory `s.settings`/`s.tabs` w całości. Każda zmiana tytułu lub favikony karty re-renderuje `App` i całe drzewo. `Select` (prymityw) re-renderuje się przy każdej zmianie ustawień. → Zawęzić selektory tam, gdzie pomiar pokaże koszt (FAZA 4).
14. **electron/adblock-plus.cjs:909 `recentBlocked`, metrics.cjs:14 `netBytes`, link-preview-guests `ids`** — mapy kluczowane `webContentsId` nie są czyszczone po zamknięciu karty (do 80 URL-i na kartę w `recentBlocked`). → Jedno miejsce sprzątania w `web-contents-created` → `destroyed`. → Ryzyko niskie.
15. **electron/webview-preload.cjs:312/316/401** — każda strona ma 3 interwały (1,5 s, 1 s, 2 s). → Chronione (most autofill). Tylko zgłaszam.
16. **src/widgets/SpotifyWidget.tsx:168** — polling `/me/player` co 2,5 s także przy ukrytym oknie. → Pauza przy `document.hidden`. → Ryzyko niskie.

### Bezpieczeństwo (tylko zgłoszenie)

17. **electron/popups.cjs:500** — puste okno popup bez gestu (zob. pkt 8). To również wektor popunderów.
18. **electron/main.cjs:575** — słuchacze `SIGINT`/`SIGTERM` oznaczają czyste wyjście, ale nie kończą procesu (Electron sam obsługuje te sygnały, więc działa). Bez zmian.
19. **CLAUDE.md** — opisuje repo `OsPross/Vio` jako publiczne, a brief mówi „prywatne”. Do sprawdzenia przez właściciela, bo `release.yml` publikuje instalatory w tym samym repo.
20. Elementy z listy „nie ruszaj” (Tor, sejf, presety prywatności, `create-window.cjs`, `assertFromApp`) przejrzane. Poza pkt 4 (privacy traci słuchacz przez Ghostery, poprawka bez zmian w `privacy.cjs`) nie znalazłem problemów.

### UI/UX

21. **AI-owe wzorce**: `text-transform: uppercase` w 8 regułach (`.nav-label`, `.hc-section h3`, `.home-brand-name`, `.home-tile h2`, `.settings-nav-label`, `.field label`, `.cmdk-group-label`, `.hw-demo-badge`). Techniczne napisy w UI: `extFootnote` (wykład o Ghostery, webRequest, DNR), `extWebRequestGhostery`, `torDnsNote` (SOCKS5, NEWNYM), skróty w tooltipach i opisach (`torOpenTabDesc`, `bookmarksBarModeDesc`, `shortcutsNote`).
22. **Konflikt rozszerzenie ↔ Ghostery** (`adblock-plus.cjs:948`, `extensions.cjs:344`) — gdy rozszerzenie-adblocker przejmuje webRequest, sieć Ghostery wyłącza się **po cichu**. `getStatus().extensionWebRequestPriority` istnieje, ale UI go nie pokazuje. → Spokojna informacja w Tarczy i w Ustawieniach → Adblock.
23. CSS: 151 selektorów zdefiniowanych więcej niż raz na najwyższym poziomie (`.tab`, `.omnibox`, `.side-rail`, `.ui-switch`, `.hw-card.is-dragging`, `.home-search-inner` po 3 razy). `:root` w 7 miejscach. Opisane też w CLAUDE.md jako nakładanie `styles.css` i `chrome-layout.css`.

### Martwy kod i dług techniczny

24. `src/components/metrics/MetricsDot.tsx` — nigdzie nieimportowany.
25. `src/lib/ipc-channels.ts` — lustro kanałów nigdzie nieimportowane, więc nic nie pilnuje zgodności 4 miejsc. → Test zgodności `channels.cjs` ↔ `ipc-channels.ts` ↔ `preload.cjs`.
26. `electron/lib/popup-policy.cjs` `decideWindowOpen` — testowana kopia logiki `popups.cjs handleWindowOpen`, ale produkcja jej nie używa, więc test nie chroni prawdziwego kodu.
27. Nieśledzone skrypty `scripts/capture-*.cjs`, `probe-rail-bg.cjs` (cudzy WIP, nie ruszam). `tmp-verify/`, `release-linux/*.rpm`, `BRIEFING-GROK*.md`, `RAPORT-CLEANUP.md` w katalogu głównym.
28. Lint: 16 ostrzeżeń (`exhaustive-deps` ×7, `only-export-components` ×7, nieużywany `onGo` w `SpotifyWidget`, zbędna zależność `settings.uiLocale` w `CommandPalette`).

## Stan po fazach 1–5 (2026-11-17)

| Pkt | Status |
|---|---|
| 1, 2, 3 | Naprawione: blokada jednej instancji, `session-end`/`powerMonitor shutdown`, czyste wyjście przed `quitAndInstall`. |
| 4 | Naprawione: `electron/lib/web-request-hub.cjs` + test. `privacy.cjs` bez zmian. |
| 5 | Naprawione: klucz `typ\|eTLD+1 strony\|url`, czyszczenie przy zmianach. |
| 6 | Naprawione: `electron/lib/spotify-errors.cjs` + test. |
| 7 | Naprawione: wygasające oczekiwania + sprzątanie w `destroyed`. |
| 8 | Częściowo: polityka `about:blank` bez gestu zostaje (celowo zapisana w teście jako OAuth). Puste okna, które nie nawigują, zamykają się po 15 s. |
| 9 | Zmienione podejście: Back przy przekierowaniu po `about:*` i na obudzonej karcie (webview bez historii) idzie po stosie sesji i pomija niezatwierdzone wpisy. Heurystyka A→B→A została. |
| 10 | Usunięte. |
| 11 | Nieruszone: ograniczenie Electrona (jeden `themeSource` na proces). |
| 12 | Naprawione. |
| 13 | Częściowo: `useMotionOff()` w 6 komponentach. `App`/`AppChrome`/`BrowserChrome` dalej biorą całe `tabs`/`settings` — wymaga większej refaktoryzacji i profilowania. |
| 14 | Naprawione. |
| 15 | Nieruszone (chroniony most autofill). |
| 16 | Naprawione. |
| 21 | Uppercase usunięty (8 reguł). Martwe teksty o Ghostery/DNR usunięte. Teksty Tor nieruszone (obszar chroniony). |
| 22 | Naprawione: komunikat w Tarczy i w Ustawieniach → Adblock. |
| 23 | Nieruszone: 151 zduplikowanych selektorów. Scalanie wymaga przeglądu wizualnego każdego ekranu. Dodane tokeny `--text-xs`, `--text-sm`, naprawione 32 odwołania do nieistniejących `--fg2`/`--fg3`. |
| 24, 25 | Naprawione (usunięty `MetricsDot`, test zgodności kanałów IPC). |
| 26 | Nieruszone (duplikat logiki popupów, refaktor poza zakresem). |

Dodatkowo w trakcie faz: limit wysokości menu `≡` (dolne pozycje były niedostępne przy 900 px), siatka kalendarza mieści się w karcie, Notatki bez pudełka w pudełku, pole miasta w Pogodzie bez czarnej plamy, kreska na krawędzi sidebara usunięta, `aria-label` na przycisku `≡`, Personalizacja i galeria widgetów ładowane leniwie, `engine.bin` (także dołączony do instalatora) z regułami — bez przebudowy indeksu przy starcie.

Skrypty `scripts/test-tor-*.cjs`: 6 statycznych sprawdzeń kończy się błędem identycznie na `c54151b` i po zmianach (nieaktualne asercje tekstowe, nie wyciek).
