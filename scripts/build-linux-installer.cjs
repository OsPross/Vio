'use strict';
/**
 * Builds the Linux installer (build/installer/linux/app, Electron) as an AppImage.
 * - Default: release-linux/Vio-Setup-Linux-<version>.AppImage with Vio's AppImage inside.
 *   Needs release-linux/Vio-<version>*.AppImage (npm run electron:build:linux:installer does both).
 * - With --web: release-linux/Vio-Setup-Web-Linux.AppImage, which downloads the newest release
 *   from GitHub (WEB_REPO) and checks its hash first.
 * Run on Linux (or WSL): AppImage tooling does not work on Windows.
 */
const fs = require('fs');
const path = require('path');
const { build, Platform, Arch } = require('electron-builder');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const version = pkg.version;
// Keep in step with WEB_REPO in scripts/build-custom-installer.cjs.
const WEB_REPO = 'OsPross/vio-releases';
const web = process.argv.includes('--web');
const out = path.join(root, 'release-linux');
const src = path.join(root, 'build', 'installer', 'linux', 'app');
const staging = path.join(out, `installer-src-${web ? 'web' : 'full'}`);

function findVioAppImage() {
  if (!fs.existsSync(out)) return null;
  const hit = fs
    .readdirSync(out)
    .filter((f) => /^vio[-_].*\.appimage$/i.test(f) && !/setup/i.test(f) && f.includes(version))
    .sort()[0];
  return hit ? path.join(out, hit) : null;
}

async function main() {
  const payload = web ? null : findVioAppImage();
  if (!web && !payload) {
    console.error(`Missing release-linux/Vio-${version}*.AppImage — run "npm run electron:build:linux:installer".`);
    process.exit(1);
  }

  // Stage the app with its generated files, so nothing generated lands in the repo.
  fs.rmSync(staging, { recursive: true, force: true });
  fs.cpSync(src, staging, { recursive: true });
  const assets = path.join(staging, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.copyFileSync(path.join(root, 'build', 'vio-512.png'), path.join(assets, 'orb.png'));
  fs.copyFileSync(path.join(root, 'CHANGELOG.md'), path.join(assets, 'changelog.md'));
  const fonts = path.join(root, 'node_modules', '@fontsource', 'instrument-sans', 'files');
  // Vio's font (Instrument Sans): basic Latin plus the Polish letters.
  for (const subset of ['latin', 'latin-ext']) {
    for (const weight of ['400', '600']) {
      const file = path.join(fonts, `instrument-sans-${subset}-${weight}-normal.woff2`);
      if (fs.existsSync(file)) fs.copyFileSync(file, path.join(assets, `font-${subset}-${weight}.woff2`));
    }
  }
  fs.writeFileSync(
    path.join(staging, 'variant.json'),
    JSON.stringify({ mode: web ? 'web' : 'full', version, repo: WEB_REPO }, null, 2),
  );
  const appPkg = JSON.parse(fs.readFileSync(path.join(staging, 'package.json'), 'utf8'));
  appPkg.version = version;
  fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify(appPkg, null, 2));

  await build({
    projectDir: staging,
    targets: Platform.LINUX.createTarget(['AppImage'], Arch.x64),
    publish: 'never',
    config: {
      appId: 'local.djxxr.przegladarka.setup',
      productName: web ? 'Vio Setup Web' : 'Vio Setup',
      electronVersion: require('electron/package.json').version,
      directories: { output: out, buildResources: path.join(root, 'build') },
      files: ['**/*'],
      asar: true,
      npmRebuild: false,
      extraResources: payload ? [{ from: payload, to: 'payload/Vio.AppImage' }] : [],
      linux: {
        executableName: 'vio-setup',
        icon: path.join(root, 'build', 'vio-512.png'),
        category: 'Utility',
        synopsis: 'Vio installer',
        artifactName: web ? 'Vio-Setup-Web-Linux.${ext}' : 'Vio-Setup-Linux-${version}.${ext}',
      },
    },
  });
  fs.rmSync(staging, { recursive: true, force: true });
  console.log(`Built ${web ? 'Vio-Setup-Web-Linux.AppImage' : `Vio-Setup-Linux-${version}.AppImage`} in release-linux/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
