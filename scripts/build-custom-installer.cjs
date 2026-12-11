'use strict';
/**
 * Builds release/Vio-Installer-<version>.exe: the animated WPF front-end
 * (build/installer/app) with the electron-builder NSIS installer embedded.
 * Run after `npm run electron:build`. Uses csc.exe from .NET Framework (part of Windows).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { UUID } = require('builder-util-runtime');

const root = path.join(__dirname, '..');
const pkg = require(path.join(root, 'package.json'));
const version = pkg.version;
const appDir = path.join(root, 'build', 'installer', 'app');
const release = path.join(root, 'release');
const nsis = path.join(release, `Vio-Setup-${version}.exe`);
const unpacked = path.join(release, 'win-unpacked');

for (const p of [nsis, unpacked]) {
  if (!fs.existsSync(p)) {
    console.error(`Missing ${path.relative(root, p)} — run "npm run electron:build" first.`);
    process.exit(1);
  }
}

function dirSize(dir) {
  let sum = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    sum += ent.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return sum;
}

// Same GUID electron-builder uses for the registry keys (NsisTarget.js).
const guid = UUID.v5(pkg.build.appId, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3'));
const work = path.join(release, 'custom-installer');
fs.mkdirSync(work, { recursive: true });
const config = path.join(work, 'Config.g.cs');
fs.writeFileSync(
  config,
  `namespace VioSetup { static class Config {
  public const string Version = "${version}";
  public const string Guid = "${guid}";
  public const long TotalBytes = ${dirSize(unpacked)}L;
} }\n`,
);

const fw = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const wpf = path.join(fw, 'WPF');
const out = path.join(release, `Vio-Installer-${version}.exe`);
const res = (file, name) => `/resource:${file},${name}`;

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
    res(path.join(appDir, 'Main.xaml'), 'Main.xaml'),
    res(path.join(root, 'build', 'vio-512.png'), 'orb.png'),
    res(path.join(root, 'build', 'icon.ico'), 'icon.ico'),
    res(nsis, 'payload.exe'),
    path.join(appDir, 'VioSetup.cs'),
    path.join(appDir, 'Strings.cs'),
    config,
  ],
  { stdio: 'inherit' },
);
console.log(`Built ${path.relative(root, out)} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB)`);
