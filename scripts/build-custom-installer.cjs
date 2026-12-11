'use strict';
/**
 * Compiles the WPF front-end (build/installer/app) with csc.exe from .NET Framework
 * (part of Windows).
 * - Run directly after `npm run electron:build`: builds release/Vio-Installer-<version>.exe
 *   with the electron-builder NSIS installer embedded.
 * - With --web: builds release/Vio-Setup-Web.exe, which downloads the newest release from
 *   GitHub (WEB_REPO) and verifies its hash. Needs no electron build.
 * - Used by after-pack-uninstaller.cjs: builds the uninstall window.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { UUID } = require('builder-util-runtime');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const version = pkg.version;
const appDir = path.join(root, 'build', 'installer', 'app');
// Public GitHub repo the web installer downloads from (Releases with latest.yml or a *sha256* file).
const WEB_REPO = 'OsPross/vio-releases';

function dirSize(dir) {
  let sum = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    sum += ent.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return sum;
}

function compile({ out, mode, payload, totalBytes = 0 }) {
  // Same GUID electron-builder uses for the registry keys (NsisTarget.js).
  const guid = UUID.v5(pkg.build.appId, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vio-csc-'));
  const config = path.join(work, 'Config.g.cs');
  fs.writeFileSync(
    config,
    `namespace VioSetup { static class Config {
  public const string Version = "${version}";
  public const string Guid = "${guid}";
  public const long TotalBytes = ${totalBytes}L;
  public const string Mode = "${mode}";
  public const string Repo = "${WEB_REPO}";
} }\n`,
  );

  const fw = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const wpf = path.join(fw, 'WPF');
  const res = (file, name) => `/resource:${file},${name}`;
  try {
    execFileSync(
      path.join(fw, 'csc.exe'),
      [
        '/nologo',
        '/codepage:65001',
        '/target:winexe',
        '/optimize+',
        '/platform:anycpu',
        `/out:${out}`,
        `/win32icon:${path.join(root, 'build', 'icon.ico')}`,
        `/win32manifest:${path.join(appDir, 'app.manifest')}`,
        `/reference:${path.join(wpf, 'PresentationFramework.dll')}`,
        `/reference:${path.join(wpf, 'PresentationCore.dll')}`,
        `/reference:${path.join(wpf, 'WindowsBase.dll')}`,
        `/reference:${path.join(fw, 'System.Xaml.dll')}`,
        `/reference:${path.join(fw, 'System.Xml.dll')}`,
        `/reference:${path.join(fw, 'System.Windows.Forms.dll')}`,
        `/reference:${path.join(fw, 'System.Web.Extensions.dll')}`,
        res(path.join(appDir, 'Main.xaml'), 'Main.xaml'),
        res(path.join(root, 'build', 'vio-512.png'), 'orb.png'),
        res(path.join(root, 'build', 'icon.ico'), 'icon.ico'),
        res(path.join(root, 'CHANGELOG.md'), 'changelog.md'),
        ...(payload ? [res(payload, 'payload.exe')] : []),
        path.join(appDir, 'VioSetup.cs'),
        path.join(appDir, 'Strings.cs'),
        path.join(appDir, 'WebRelease.cs'),
        config,
      ],
      { stdio: 'inherit' },
    );
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { compile };

if (require.main === module) {
  const release = path.join(root, 'release');
  fs.mkdirSync(release, { recursive: true });
  if (process.argv.includes('--web')) {
    const out = path.join(release, 'Vio-Setup-Web.exe');
    compile({ out, mode: 'web' });
    console.log(`Built ${path.relative(root, out)} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
    return;
  }
  const nsis = path.join(release, `Vio-Setup-${version}.exe`);
  const unpacked = path.join(release, 'win-unpacked');
  for (const p of [nsis, unpacked]) {
    if (!fs.existsSync(p)) {
      console.error(`Missing ${path.relative(root, p)} — run "npm run electron:build" first.`);
      process.exit(1);
    }
  }
  const out = path.join(release, `Vio-Installer-${version}.exe`);
  compile({ out, mode: 'full', payload: nsis, totalBytes: dirSize(unpacked) });
  console.log(`Built ${path.relative(root, out)} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
}
