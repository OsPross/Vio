# Vio

Własna przeglądarka desktop na Electron + Vite + React (Windows).

## Wymagania

- **Windows** 10/11 (x64)
- **Node.js** 20 LTS lub nowszy (npm dołączony)
- Git (do współpracy / „Pobierz zmiany” w trybie dev)

## Dev

```bash
npm ci
npm run electron:dev
```

Otwiera Vite na `127.0.0.1:5173` i Electron z `VITE_DEV_SERVER`.

Same testy / typecheck:

```bash
npm run typecheck
npm test
```

## Build .exe (NSIS)

```bash
npm run electron:build
```

Installer trafia do `release/`.

### Własne instalatory (Windows)

Oba mają ten sam wygląd i ekrany (kod w `build/installer/app/`). Kompiluje je `csc.exe` z .NET Framework, który jest w Windows, więc nie trzeba instalować żadnego SDK.

```bash
# Pełny instalator, wszystko w środku (~120 MB) → release/Vio-Installer-<wersja>.exe
npm run electron:build:custom

# Instalator internetowy (kilka MB) → release/Vio-Setup-Web.exe
npm run electron:build:web
```

Instalator internetowy pobiera najnowsze wydanie z GitHub Releases (repo ustawione w `WEB_REPO` w `scripts/build-custom-installer.cjs`). Instaluje dopiero wtedy, gdy plik zgadza się z sumą z wydania: `latest.yml` (SHA-512) albo pliku z `sha256` w nazwie. Wydanie musi zawierać `Vio-Setup-<wersja>.exe` i jeden z tych plików. Tryb cichy: `/S`, opcjonalnie `/D=ścieżka` na końcu.

### Własne instalatory (Linux)

Ten sam wygląd i te same ekrany, zbudowane w Electronie (`build/installer/linux/app/`). Instalują AppImage Vio dla bieżącego użytkownika, bez roota: plik do `~/.local/share/vio`, ikonę i wpis w menu aplikacji (z akcją „Odinstaluj Vio”) oraz opcjonalny skrót na pulpicie. Budowanie działa tylko na Linuksie albo w WSL.

```bash
# Pełny instalator z AppImage Vio w środku → release-linux/Vio-Setup-Linux-<wersja>.AppImage
npm run electron:build:linux:installer

# Instalator internetowy → release-linux/Vio-Setup-Web-Linux.AppImage
npm run electron:build:linux:web
```

Wersja internetowa sprawdza plik według `latest-linux.yml` (SHA-512) albo pliku z `sha256` w nazwie. Wydanie musi zawierać `Vio-<wersja>.AppImage`. Linia poleceń: `--silent` (nigdy nie uruchamia Vio), `--dir=ścieżka`, `--uninstall`.

Wydanie z `latest.yml` (aktualizacje):

```bash
npm run release
```

Szczegóły współpracy i publikacji: [docs/REPO.md](docs/REPO.md).

## Uwagi

- Sesja normalna: `persist:main`. Okna prywatne / Tor — osobne partycje (bez `persist:private`).
- Historia przeglądania nie jest w Zustand (tylko na dysku przez main).
