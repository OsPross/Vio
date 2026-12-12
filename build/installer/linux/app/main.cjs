'use strict';
/**
 * Vio installer for Linux (Electron). Same look and screens as the Windows installer.
 * Installs the Vio AppImage per user, no root:
 *   <dir>/Vio.AppImage              (default ~/.local/share/vio)
 *   <dir>/vio-setup.AppImage        copy of this installer, used for "Uninstall Vio"
 *   ~/.local/share/applications/vio.desktop, icon, optional desktop shortcut
 *   ~/.local/share/vio-setup.json   { dir, version }
 * Variant (full | web) comes from variant.json, written by scripts/build-linux-installer.cjs.
 * Command line: --uninstall, --silent (never starts Vio), --dir=<path>.
 */
const { app, BrowserWindow, ipcMain, dialog, nativeTheme } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const variant = require('./variant.json'); // { mode: 'full' | 'web', version, repo }
const WEB = variant.mode === 'web';

const HOME = os.homedir();
const DATA = process.env.XDG_DATA_HOME || path.join(HOME, '.local', 'share');
const CONFIG = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');
const DEFAULT_DIR = path.join(DATA, 'vio');
const DESKTOP_FILE = path.join(DATA, 'applications', 'vio.desktop');
const ICON = path.join(DATA, 'icons', 'hicolor', '512x512', 'apps', 'vio.png');
const STATE = path.join(DATA, 'vio-setup.json');
// Vio's profile. Same folder name as on Windows (package.json "name").
const USER_DATA = path.join(CONFIG, 'moja-przegladarka');
const FEEDBACK = path.join(DATA, 'vio-feedback', 'uninstall.txt');
const asset = (name) => path.join(__dirname, 'assets', name);

const argv = process.argv.slice(1);
const ARGS = {
  uninstall: argv.includes('--uninstall'),
  silent: argv.includes('--silent') || argv.includes('-S'),
  dir: (argv.find((a) => a.startsWith('--dir=')) || '').slice(6) || null,
};

let win = null;
let release = null; // web: newest release, once known
let launchDir = null; // one-shot gate: set by a finished install, used by "launch"

class SetupError extends Error {
  constructor(key) {
    super(key);
    this.key = key;
  }
}

// ── small helpers ─────────────────────────────────────────────

function readState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE, 'utf8'));
    if (s && s.dir && fs.existsSync(path.join(s.dir, 'Vio.AppImage'))) return s;
  } catch {
    /* not installed */
  }
  return null;
}

function lang() {
  const l = (process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || app.getLocale() || '').toLowerCase();
  return l.startsWith('pl') ? 'pl' : 'en';
}

// Desktop Entry "Exec" quoting.
function quoteExec(p) {
  return `"${p.replace(/(["`$\\])/g, '\\$1')}"`;
}

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 10000 }, (err, stdout) => resolve(err ? null : String(stdout).trim()));
  });
}

async function desktopDir() {
  const dir = await run('xdg-user-dir', ['DESKTOP']);
  return dir && dir !== HOME ? dir : path.join(HOME, 'Desktop');
}

async function rm(p) {
  try {
    await fsp.rm(p, { force: true });
  } catch {
    /* gone already */
  }
}

async function copyWithProgress(src, dst, onPart) {
  const total = (await fsp.stat(src)).size || 1;
  await new Promise((resolve, reject) => {
    let done = 0;
    const input = fs.createReadStream(src);
    const output = fs.createWriteStream(dst, { mode: 0o755 });
    input.on('data', (chunk) => {
      done += chunk.length;
      onPart(done / total);
    });
    input.on('error', reject);
    output.on('error', reject);
    output.on('finish', resolve);
    input.pipe(output);
  });
}

// A Vio started from the AppImage carries APPIMAGE=<path> in its environment.
function vioRunning(dir) {
  const target = dir ? path.join(path.resolve(dir), 'Vio.AppImage') : null;
  let pids = [];
  try {
    pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p) && Number(p) !== process.pid);
  } catch {
    return false;
  }
  for (const pid of pids) {
    let env;
    try {
      env = fs.readFileSync(`/proc/${pid}/environ`, 'latin1');
    } catch {
      continue;
    }
    const m = /(?:^|\0)APPIMAGE=([^\0]*)/.exec(env);
    if (!m) continue;
    if (target ? path.resolve(m[1]) === target : path.basename(m[1]) === 'Vio.AppImage') return true;
  }
  return false;
}

// ── web: GitHub Releases (public API, HTTPS only) ─────────────

function get(url, accept, redirects = 5) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return reject(new SetupError('web.norelease'));
    }
    if (u.protocol !== 'https:') return reject(new SetupError('web.broken'));
    const req = https.get(u, { headers: { 'User-Agent': 'Vio-Setup', Accept: accept }, timeout: 20000 }, (res) => {
      const code = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
        res.resume();
        if (!redirects) return reject(new SetupError('web.server'));
        // Relative or absolute; a non-HTTPS target is refused by the next call.
        return resolve(get(new URL(res.headers.location, u).href, accept, redirects - 1));
      }
      if (code !== 200) {
        res.resume();
        const remaining = res.headers['x-ratelimit-remaining'];
        if (code === 429 || (code === 403 && remaining === '0')) return reject(new SetupError('web.limit'));
        return reject(new SetupError(code === 404 ? 'web.norelease' : 'web.server'));
      }
      resolve(res);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => reject(new SetupError('web.offline')));
  });
}

async function text(url, accept) {
  const res = await get(url, accept);
  return new Promise((resolve, reject) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (c) => (body += c));
    res.on('end', () => resolve(body));
    res.on('error', () => reject(new SetupError('web.offline')));
  });
}

function sha256From(sums, name) {
  for (const raw of sums.split('\n')) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(raw.trim());
    if (m && m[2].trim().toLowerCase() === name.toLowerCase()) return m[1].toLowerCase();
  }
  return null;
}

// latest-linux.yml: the sha512 after "url: <file>" (or the top-level "path: <file>").
function sha512From(yml, name) {
  let current = null;
  for (const raw of yml.split('\n')) {
    const line = raw.trim().replace(/^-\s*/, '');
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key === 'url' || key === 'path') current = value;
    else if (key === 'sha512' && current && current.toLowerCase() === name.toLowerCase() && value) return value;
  }
  return null;
}

async function latestRelease() {
  let data;
  try {
    data = JSON.parse(
      await text(`https://api.github.com/repos/${variant.repo}/releases/latest`, 'application/vnd.github+json'),
    );
  } catch (e) {
    throw e instanceof SetupError ? e : new SetupError('web.norelease');
  }
  const rel = { version: String(data.tag_name || '').trim().replace(/^v/i, ''), notes: [] };
  let yml = null;
  let sums = null;
  for (const a of Array.isArray(data.assets) ? data.assets : []) {
    const name = String(a.name || '');
    const lower = name.toLowerCase();
    if (lower === 'latest-linux.yml') yml = a.browser_download_url;
    else if (lower.includes('sha256')) sums = a.browser_download_url;
    else if (!rel.url && lower.startsWith('vio') && lower.endsWith('.appimage') && !lower.includes('setup')) {
      rel.name = name;
      rel.url = a.browser_download_url;
      rel.size = Number(a.size) || 0;
    }
  }
  if (!rel.version || !rel.url) throw new SetupError('web.norelease');
  if (sums) rel.sha256 = sha256From(await text(sums, 'application/octet-stream'), rel.name);
  if (!rel.sha256 && yml) rel.sha512 = sha512From(await text(yml, 'application/octet-stream'), rel.name);
  // No checksum means no install.
  if (!rel.sha256 && !rel.sha512) throw new SetupError('web.broken');
  for (const raw of String(data.body || '').split('\n')) {
    const line = raw.trim();
    if (/^[-*] /.test(line) && rel.notes.length < 4) rel.notes.push(line.slice(2).replace(/\*\*/g, '').trim());
  }
  return rel;
}

// Downloads and verifies; the file is removed when anything is off.
async function download(rel, file, onProgress) {
  const res = await get(rel.url, 'application/octet-stream');
  const total = rel.size || Number(res.headers['content-length']) || 0;
  const hash = crypto.createHash(rel.sha256 ? 'sha256' : 'sha512');
  let done = 0;
  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(file, { mode: 0o755 });
      res.on('data', (chunk) => {
        hash.update(chunk);
        done += chunk.length;
        onProgress(done, total);
      });
      res.on('error', () => reject(new SetupError('web.offline')));
      res.on('aborted', () => reject(new SetupError('web.offline')));
      out.on('error', () => reject(new SetupError('error.files')));
      out.on('finish', resolve);
      res.pipe(out);
    });
    const ok = rel.sha256 ? hash.digest('hex') === rel.sha256 : hash.digest('base64') === rel.sha512;
    if ((rel.size && done !== rel.size) || !ok) throw new SetupError('web.broken');
  } catch (e) {
    await rm(file);
    throw e;
  }
}

function newsFor(version) {
  const items = [];
  try {
    const want = lang() === 'pl' ? 'PL' : 'EN';
    let inVersion = false;
    let inLang = false;
    for (const raw of fs.readFileSync(asset('changelog.md'), 'utf8').split('\n')) {
      const line = raw.trim();
      if (line.startsWith('## ')) inVersion = line.slice(3).trim() === version;
      else if (line.startsWith('### ')) inLang = line.slice(4).trim() === want;
      else if (inVersion && inLang && line.startsWith('- ') && items.length < 4) items.push(line.slice(2));
    }
  } catch {
    /* no changelog */
  }
  return items.length || !release ? items : release.notes;
}

// ── install / uninstall ───────────────────────────────────────

// Menus pick up the change at once (GNOME, KDE Plasma 5 and 6); missing tools are skipped.
async function refreshMenus() {
  await run('update-desktop-database', [path.dirname(DESKTOP_FILE)]);
  await run('kbuildsycoca6', []);
  await run('kbuildsycoca5', []);
}

async function writeDesktopEntries(dir, shortcut, keepShortcut) {
  const appImage = path.join(dir, 'Vio.AppImage');
  const setup = path.join(dir, 'vio-setup.AppImage');
  const uninstallName = lang() === 'pl' ? 'Odinstaluj Vio' : 'Uninstall Vio';
  const entry = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Vio',
    'GenericName=Web Browser',
    'Comment=Vio web browser',
    `Exec=${quoteExec(appImage)} %U`,
    // Full path: KDE and others do not always look into ~/.local/share/icons/hicolor.
    `Icon=${path.join(dir, 'vio.png')}`,
    'Terminal=false',
    'StartupWMClass=Vio',
    'Categories=Network;WebBrowser;',
    'MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;',
    ...(fs.existsSync(setup) ? ['Actions=uninstall;', '', '[Desktop Action uninstall]', `Name=${uninstallName}`, `Exec=${quoteExec(setup)} --uninstall`] : []),
    '',
  ].join('\n');
  await fsp.mkdir(path.dirname(DESKTOP_FILE), { recursive: true });
  await fsp.writeFile(DESKTOP_FILE, entry, { mode: 0o755 });

  const link = path.join(await desktopDir(), 'vio.desktop');
  if (shortcut) {
    try {
      await fsp.mkdir(path.dirname(link), { recursive: true });
      await fsp.writeFile(link, entry, { mode: 0o755 });
      await run('gio', ['set', link, 'metadata::trusted', 'true']);
    } catch {
      /* no desktop folder */
    }
  } else if (!keepShortcut) await rm(link);
  await refreshMenus();
}

async function install(opts, send) {
  const dir = path.resolve(opts.dir || DEFAULT_DIR);
  const previous = readState();
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'vio-setup-'));
  try {
    // 1. Web: download and verify first. Full: the AppImage ships inside this installer.
    let src = path.join(process.resourcesPath, 'payload', 'Vio.AppImage');
    let version = variant.version;
    if (WEB) {
      const rel = release || (await latestRelease());
      release = rel;
      version = rel.version;
      src = path.join(tmp, 'Vio.AppImage');
      await download(rel, src, (done, total) => send({ phase: 'download', done, total, version }));
      send({ phase: 'install-start' });
    }
    if (!fs.existsSync(src)) throw new SetupError('error.files');

    // 2. Program file, written next to the target and swapped in at once.
    await fsp.mkdir(dir, { recursive: true });
    const target = path.join(dir, 'Vio.AppImage');
    await copyWithProgress(src, `${target}.part`, (p) => send({ phase: 'install', p: 8 + 80 * p }));
    await fsp.chmod(`${target}.part`, 0o755);
    await fsp.rename(`${target}.part`, target);

    // 3. A copy of this installer runs "Uninstall Vio" from the app menu.
    const self = process.env.APPIMAGE;
    const setup = path.join(dir, 'vio-setup.AppImage');
    if (self && fs.existsSync(self) && path.resolve(self) !== setup) {
      await fsp.copyFile(self, `${setup}.part`);
      await fsp.chmod(`${setup}.part`, 0o755);
      await fsp.rename(`${setup}.part`, setup);
    }
    send({ phase: 'install', p: 92 });

    // 4. Menu entry, icon, optional desktop shortcut.
    const icon = fs.readFileSync(asset('orb.png'));
    await fsp.writeFile(path.join(dir, 'vio.png'), icon);
    await fsp.mkdir(path.dirname(ICON), { recursive: true });
    await fsp.writeFile(ICON, icon);
    await writeDesktopEntries(dir, opts.shortcut, opts.update);
    await fsp.writeFile(STATE, JSON.stringify({ dir, version }, null, 2));

    // 5. Moved to another folder: the old program files go.
    if (previous && path.resolve(previous.dir) !== dir) {
      await rm(path.join(previous.dir, 'Vio.AppImage'));
      await rm(path.join(previous.dir, 'vio-setup.AppImage'));
      await rm(path.join(previous.dir, 'vio.png'));
      await fsp.rmdir(previous.dir).catch(() => {});
    }
    // The user switched this on: ask the desktop to use Vio for links.
    if (opts.defaultBrowser) await run('xdg-settings', ['set', 'default-web-browser', 'vio.desktop']);
    send({ phase: 'install', p: 100 });
    launchDir = dir;
    return { ok: true, version };
  } catch (e) {
    if (WEB) release = null;
    return { error: e instanceof SetupError ? e.key : 'error.files', plain: e instanceof SetupError };
  } finally {
    // The downloaded installer file never stays behind.
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

async function uninstall({ keepData, reason }) {
  if (reason) {
    // Stays on this computer; never sent anywhere.
    try {
      await fsp.mkdir(path.dirname(FEEDBACK), { recursive: true });
      const st = readState();
      await fsp.appendFile(FEEDBACK, `${new Date().toISOString().slice(0, 16)}\t${st ? st.version : '?'}\t${reason}\n`);
    } catch {
      /* optional */
    }
  }
  const st = readState();
  const dir = st ? st.dir : DEFAULT_DIR;
  try {
    await rm(path.join(dir, 'Vio.AppImage'));
    await rm(path.join(dir, 'vio-setup.AppImage'));
    await rm(path.join(dir, 'vio.png'));
    // Only our files: a folder the user picked is removed only when it is empty now.
    await fsp.rmdir(dir).catch(() => {});
    await rm(DESKTOP_FILE);
    await rm(path.join(await desktopDir(), 'vio.desktop'));
    await rm(ICON);
    await rm(STATE);
    await refreshMenus();
    if (fs.existsSync(path.join(dir, 'Vio.AppImage'))) return { error: 'error.uninstall' };
  } catch {
    return { error: 'error.uninstall' };
  }
  let dataGone = false;
  if (!keepData) {
    try {
      await fsp.rm(USER_DATA, { recursive: true, force: true });
      dataGone = true;
    } catch {
      dataGone = false;
    }
  }
  return { ok: true, dataGone };
}

// ── window ────────────────────────────────────────────────────

function createWindow() {
  win = new BrowserWindow({
    width: 860,
    height: 548,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: '#00000000',
    title: lang() === 'pl' ? (ARGS.uninstall ? 'Odinstaluj Vio' : 'Instalator Vio') : ARGS.uninstall ? 'Uninstall Vio' : 'Vio Setup',
    icon: asset('orb.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'index.html'));
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!win || event.sender !== win.webContents) throw new Error('forbidden');
    return fn(event, ...args);
  });
}

function wire() {
  handle('state', () => {
    const st = readState();
    return {
      lang: lang(),
      dark: nativeTheme.shouldUseDarkColors,
      web: WEB,
      version: WEB ? null : variant.version,
      installed: st,
      dir: ARGS.dir || (st ? st.dir : DEFAULT_DIR),
      uninstall: ARGS.uninstall,
    };
  });
  handle('latest', async () => {
    try {
      release = await latestRelease();
      return { version: release.version };
    } catch (e) {
      return { error: e instanceof SetupError ? e.key : 'web.server' };
    }
  });
  handle('news', (_e, version) => newsFor(String(version || '')));
  handle('running', (_e, dir, anywhere) => vioRunning(anywhere ? null : dir));
  handle('pick-dir', async (_e, current) => {
    const r = await dialog.showOpenDialog(win, {
      defaultPath: fs.existsSync(current) ? current : path.dirname(current),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const chosen = r.filePaths[0];
    return /(^|\/)vio\/?$/i.test(chosen) ? chosen : path.join(chosen, 'vio');
  });
  handle('install', (event, opts) =>
    install(opts || {}, (ev) => {
      if (!event.sender.isDestroyed()) event.sender.send('progress', ev);
    }),
  );
  handle('uninstall', (_e, opts) => uninstall(opts || {}));
  // Starts Vio once, and only after a finished install.
  handle('launch', () => {
    if (!launchDir) return false;
    const exe = path.join(launchDir, 'Vio.AppImage');
    launchDir = null;
    const env = { ...process.env };
    for (const k of ['APPIMAGE', 'APPDIR', 'OWD', 'ARGV0']) delete env[k];
    spawn(exe, [], { detached: true, stdio: 'ignore', env, cwd: HOME }).unref();
    return true;
  });
  handle('window', (_e, action) => {
    if (action === 'minimize') win.minimize();
    if (action === 'close') win.close();
  });
}

// ── start ─────────────────────────────────────────────────────

app.commandLine.appendSwitch('enable-transparent-visuals');

if (!app.requestSingleInstanceLock()) {
  // Another installer window is open: a silent run must not report success.
  app.exit(ARGS.silent ? 1 : 0);
} else if (ARGS.silent) {
  // No window. Never starts Vio. A silent uninstall keeps the user's data.
  app.whenReady().then(async () => {
    const r = ARGS.uninstall
      ? await uninstall({ keepData: true })
      : await install({ dir: ARGS.dir, shortcut: true, update: Boolean(readState()) }, () => {});
    // One line for scripts: "ok" or the reason.
    process.stdout.write(`${r.ok ? 'ok' : r.error}
`);
    app.exit(r.ok ? 0 : 1);
  });
} else {
  app.on('second-instance', () => {
    if (win) win.focus();
  });
  app.on('window-all-closed', () => app.quit());
  // Transparent windows on Linux need a moment after ready.
  app.whenReady().then(() => {
    wire();
    setTimeout(createWindow, 100);
  });
}

module.exports = { quoteExec, sha256From, sha512From };
