// Vio installer for Linux: screens and motion, mirroring build/installer/app/VioSetup.cs.
'use strict';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let lang = 'pl';
function L(key, ...args) {
  const pair = window.VIO_STRINGS[key];
  const s = pair ? pair[lang === 'pl' ? 0 : 1] : key;
  return s.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ''));
}

const state = {
  web: false,
  installDir: '',
  installed: null, // { dir, version }
  isUpdate: false,
  uninstallOnly: false,
  targetVersion: null,
  latestInstalled: false,
  repair: false,
  removing: false,
  installing: false,
  checked: false, // web: latest release known
  want: { launch: false, shortcut: true, defaultBrowser: false },
};
let current = null;

// ── texts ─────────────────────────────────────────────────────

function say(id, key, ...args) {
  $(id).textContent = L(key, ...args);
}

function applyTexts() {
  document.title = L(state.uninstallOnly ? 'uninstall.window' : 'window');
  $('versionText').textContent = state.targetVersion ? L('version', state.targetVersion) : L('version.latest');
  $('minBtn').title = L('minimize');
  $('xBtn').title = L('close');
  say('welcomeTitle', 'welcome.title');
  say('welcomeText', 'welcome.text');
  say('feature1', 'feature.private');
  say('feature2', 'feature.tor');
  say('feature3', 'feature.block');
  say('folderLabel', 'options.folder');
  say('changeDir', 'options.change');
  say('desktopShortcutLabel', 'options.shortcut');
  say('launchAfterLabel', 'options.launch');
  say('defaultBrowserLabel', 'options.default');
  say('runningNote', 'running');
  say('installBtn', 'install');
  say('optionsBtn', 'options.show');
  say('progressTitle', 'progress.install');
  say('statusText', 'progress.prepare');
  say('doneTitle', 'done.title');
  say('doneText', 'done.text');
  say('launchBtn', 'done.launch');
  say('closeBtn', 'close');
  say('errorTitle', 'error.title');
  say('retryBtn', 'error.retry');
  say('errorCloseBtn', 'close');
  say('uninstallTitle', 'uninstall.title');
  say('keepDataLabel', 'uninstall.keep');
  say('keepNote', 'uninstall.keepNote');
  say('whyLabel', 'uninstall.why');
  for (const chip of $('reasons').children) chip.textContent = L(chip.dataset.key);
  say('localNote', 'uninstall.local');
  say('uninstallRunningNote', 'running');
  say('removeBtn', 'uninstall.button');
  say('cancelBtn', 'uninstall.cancel');
  say('confirmTitle', 'confirm.title');
  say('confirmText', 'confirm.text');
  say('deleteBtn', 'confirm.delete');
  say('backBtn', 'confirm.back');
  say('nextBtn', 'news.next');
}

// ── ambient motion ────────────────────────────────────────────

function spawnStars() {
  const box = $('stars');
  for (let i = 0; i < 34; i++) {
    const size = 1.2 + Math.random() * 2.2;
    const star = document.createElement('div');
    star.className = 'star';
    star.style.left = `${Math.random() * 812}px`;
    const rise = 14 + Math.random() * 16;
    star.style.animationDuration = `${rise}s`;
    star.style.animationDelay = `${-Math.random() * rise}s`;
    const dot = document.createElement('i');
    dot.style.width = dot.style.height = `${size}px`;
    dot.style.setProperty('--a', ((70 + Math.random() * 110) / 255).toFixed(2));
    dot.style.animationDuration = `${1.5 + Math.random() * 2}s`;
    star.appendChild(dot);
    box.appendChild(star);
  }
}

let shown = 0; // progress shown on the bar (smoothed)
let target = 0;
let angle = 0;
let last = 0;

// A small moon circles the planet on a tilted ellipse, passing behind it.
function placeMoon(t) {
  const a = 145;
  const b = 46;
  const tilt = (-16 * Math.PI) / 180;
  const x = a * Math.cos(t);
  const y = b * Math.sin(t);
  const rx = x * Math.cos(tilt) - y * Math.sin(tilt);
  const ry = x * Math.sin(tilt) + y * Math.cos(tilt);
  $('moon').style.transform = `translate(${rx}px, ${ry}px)`;
  const front = Math.sin(t) > 0;
  $('moonLayer').style.zIndex = front ? 3 : 1;
  $('moon').style.opacity = front ? 1 : 0.45;
}

function frame(now) {
  const dt = last ? (now - last) / 1000 : 0;
  last = now;
  // The bar eases towards the target; the glow grows and the moon speeds up with it.
  if (Math.abs(target - shown) > 0.01) {
    shown += (target - shown) * Math.min(1, 0.08 * dt * 60);
    updateBar();
  }
  const boost = state.installing ? (0.6 * shown) / 100 : 0;
  angle += dt * ((2 * Math.PI) / 9) * (1 + boost);
  placeMoon(angle);
  requestAnimationFrame(frame);
}

function setGlow(p) {
  $('glowHost').style.transform = `scale(${1 + 0.2 * p})`;
  $('glow').style.opacity = String(0.75 + 0.25 * p);
}

function updateBar() {
  const p = Math.max(0, Math.min(100, shown));
  $('fill').style.transform = `translateX(${p - 100}%)`;
  $('percentText').textContent = `${Math.round(p)}%`;
  if (!state.removing) setGlow(p / 100);
}

function resetBar() {
  shown = 0;
  target = 0;
  updateBar();
}

function setTarget(p) {
  if (p > target) target = p;
  if (!motion) {
    shown = target;
    updateBar();
  }
}

function fade(el, to) {
  el.style.opacity = String(to);
}

// Error: the planet dims and loses some colour. No red, no blinking.
function dim() {
  fade($('orbGray'), 0.75);
  fade($('planet'), 0.6);
  fade($('glowHost'), 0.25);
}

function restore() {
  fade($('orbGray'), 0);
  fade($('planet'), 1);
  fade($('glowHost'), 1);
  setGlow(0);
}

// One soft flash when the work is done.
function flash() {
  if (!motion) return;
  $('flash').animate([{ opacity: 0 }, { opacity: 0.75, offset: 0.35 }, { opacity: 0 }], { duration: 400 });
}

function shake(el) {
  if (!motion) return;
  el.animate(
    [0, -6, 6, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })),
    { duration: 360 },
  );
}

// ── pages ─────────────────────────────────────────────────────

function enter(page, delay) {
  page.hidden = false;
  page.style.opacity = '';
  page.style.transform = '';
  if (!motion) return;
  let i = 0;
  for (const child of page.querySelector('.stack').children) {
    if (child.hidden) continue;
    child.animate(
      [
        { opacity: 0, transform: 'translateY(14px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 240, delay: delay + i * 30, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
    );
    i++;
  }
}

function show(id) {
  const next = $(id);
  if (next === current) return;
  const old = current;
  current = next;
  if (!old) return enter(next, 250);
  if (!motion) {
    old.hidden = true;
    next.hidden = false;
    return;
  }
  const out = old.animate(
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateX(-12px)' },
    ],
    { duration: 120, fill: 'forwards' },
  );
  out.onfinish = () => {
    old.hidden = true;
    out.cancel();
  };
  enter(next, 80);
}

function toggleOptions() {
  const opts = $('options');
  const open = opts.hidden;
  opts.hidden = !open;
  $('features').hidden = open;
  say('optionsBtn', open ? 'options.hide' : 'options.show');
  const shownEl = open ? opts : $('features');
  if (motion)
    shownEl.animate(
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
}

// ── installed: update, repair, uninstall ──────────────────────

async function showInstalledChoices() {
  const installed = state.installed.version || '?';
  say('welcomeTitle', 'installed.title');
  say('installedNote', 'installed.note');
  $('installedNote').hidden = false;
  $('features').hidden = true;
  say('installBtn', 'update.button');
  say('repairBtn', 'repair.button');
  $('repairBtn').hidden = false;
  say('uninstallBtn', 'uninstall.button');
  $('uninstallBtn').hidden = false;
  $('optionsBtn').hidden = true;

  if (!state.targetVersion) {
    // Web installer: ask GitHub which version is the newest first.
    say('welcomeText', 'web.checking');
    $('installBtn').disabled = true;
    $('repairBtn').disabled = true;
    const r = await window.vio.latest();
    if (r.error) return fail(L(r.error), false);
    useVersion(r.version);
    return showInstalledChoices();
  }

  $('installBtn').disabled = false;
  $('repairBtn').disabled = false;
  state.latestInstalled = state.web && installed === state.targetVersion;
  if (state.latestInstalled) {
    // Newest already here: the main button repairs.
    say('welcomeTitle', 'web.latest.title');
    say('welcomeText', 'web.latest.text', installed);
    $('installedNote').hidden = true;
    say('installBtn', 'repair.button');
    $('repairBtn').hidden = true;
    return;
  }
  $('welcomeText').textContent =
    installed === state.targetVersion
      ? L('installed.same', installed)
      : L(state.web ? 'web.newer' : 'installed.newer', installed, state.targetVersion);
}

function useVersion(version) {
  state.targetVersion = version;
  $('versionText').textContent = L('version', version);
}

// False when there is nothing to show, so the update starts right away.
async function showNews() {
  const items = await window.vio.news(state.targetVersion);
  if (!items.length) return false;
  say('newsTitle', 'news.title', state.targetVersion);
  const list = $('newsList');
  list.textContent = '';
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = item;
    list.appendChild(li);
  }
  show('pageNews');
  return true;
}

// ── install ───────────────────────────────────────────────────

let tipTimer = null;
let tipIndex = 0;

function startTips() {
  clearInterval(tipTimer);
  tipIndex = 0;
  tipTimer = setInterval(nextTip, 3600);
}

function nextTip() {
  const tips = window.VIO_TIPS[lang === 'pl' ? 'pl' : 'en'];
  const text = tips[tipIndex++ % tips.length];
  const status = $('statusText');
  if (!motion) return void (status.textContent = text);
  const out = status.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' });
  out.onfinish = () => {
    status.textContent = text;
    out.cancel();
    status.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 });
  };
}

function setBusy(busy) {
  state.installing = busy;
  $('xBtn').disabled = busy;
}

function mb(bytes) {
  const v = bytes / 1048576;
  return v.toLocaleString(lang, { maximumFractionDigits: v < 10 ? 1 : 0, minimumFractionDigits: v < 10 ? 1 : 0 });
}

let speed = 0;
let lastSample = null;

function downloadStatus(done, total) {
  const now = performance.now();
  if (!lastSample) lastSample = { t: now, done };
  const dt = (now - lastSample.t) / 1000;
  if (dt >= 0.5) {
    const sample = (done - lastSample.done) / dt;
    speed = speed ? speed * 0.7 + sample * 0.3 : sample;
    lastSample = { t: now, done };
  }
  let left = '…';
  if (speed > 1 && total > done) {
    const secs = (total - done) / speed;
    left = secs < 60 ? L('web.seconds', Math.max(1, Math.ceil(secs))) : L('web.minutes', Math.ceil(secs / 60));
  }
  const rate = (speed / 1048576).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return L('web.progress', mb(done), mb(Math.max(total, done)), rate, left);
}

let lastStatusAt = 0;
window.vio.onProgress((ev) => {
  if (ev.phase === 'download') {
    if (ev.version && ev.version !== state.targetVersion) useVersion(ev.version);
    if (ev.total > 0) setTarget((100 * ev.done) / ev.total);
    const now = performance.now();
    if (now - lastStatusAt > 200 || ev.done === ev.total) {
      lastStatusAt = now;
      $('statusText').textContent = downloadStatus(ev.done, ev.total);
    }
  } else if (ev.phase === 'install-start') {
    // Downloaded and verified: the same install as the full installer.
    resetBar();
    say('progressTitle', progressTitleKey());
    say('statusText', 'progress.prepare');
    startTips();
  } else if (ev.phase === 'install') {
    setTarget(ev.p);
  }
});

function progressTitleKey() {
  return state.repair ? 'progress.repair' : state.isUpdate ? 'progress.update' : 'progress.install';
}

async function beginInstall() {
  if (state.installing) return;
  if (await window.vio.running(state.installDir)) {
    show('pageWelcome');
    $('runningNote').hidden = false;
    shake($('runningNote'));
    return;
  }
  $('runningNote').hidden = true;

  // Choices frozen now; nothing reads the toggles after this point.
  // Update and repair hide the options, so they never start Vio by themselves.
  state.want = {
    launch: !state.isUpdate && $('launchAfter').checked,
    shortcut: state.isUpdate || $('desktopShortcut').checked,
    defaultBrowser: !state.isUpdate && $('defaultBrowser').checked,
  };
  state.removing = false;
  setBusy(true);
  resetBar();
  speed = 0;
  lastSample = null;
  say('progressTitle', progressTitleKey());
  say('statusText', 'progress.prepare');
  show('pageProgress');
  if (state.web) {
    say('progressTitle', 'web.download');
    say('statusText', 'web.progress.start');
  } else startTips();

  const r = await window.vio.install({
    dir: state.installDir,
    shortcut: state.want.shortcut,
    defaultBrowser: state.want.defaultBrowser,
    update: state.isUpdate,
  });
  clearInterval(tipTimer);
  if (r.error) return fail(L(r.error), !r.plain);
  setTarget(100);
  finish();
}

async function finish() {
  setBusy(false);
  if (!state.want.shortcut) say('doneText', 'done.noshortcut');
  if (state.isUpdate) {
    say('doneTitle', state.repair ? 'done.repaired.title' : 'done.updated.title');
    say('doneText', state.repair ? 'done.repaired.text' : 'done.updated.text');
  }
  await sleep(motion ? 700 : 50);
  if (state.want.launch) {
    // Still show the done screen briefly, then hand over to the browser.
    showDone();
    say('launchBtn', 'done.launching');
    $('launchBtn').disabled = true;
    await sleep(motion ? 2200 : 800);
    await window.vio.launch();
    window.vio.window('close');
    return;
  }
  showDone();
}

function showDone() {
  flash();
  show('pageDone');
  $('closeBtn').focus();
  if (!motion) return;
  $('checkArt').animate(
    [{ transform: 'scale(0.8)' }, { transform: 'scale(1)' }],
    { duration: 240, delay: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
  );
  $('checkMark').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 340, fill: 'backwards' });
}

function fail(message, hint = true) {
  setBusy(false);
  clearInterval(tipTimer);
  $('errorText').textContent = hint ? `${message} ${L('error.hint')}` : message;
  dim();
  show('pageError');
}

// ── uninstall ─────────────────────────────────────────────────

async function beginUninstall(keepData) {
  if (state.installing) return;
  // Deleting the profile is only safe when no Vio at all is using it.
  if (await window.vio.running(state.installDir, !keepData)) {
    show('pageUninstall');
    $('uninstallRunningNote').hidden = false;
    shake($('uninstallRunningNote'));
    return;
  }
  $('uninstallRunningNote').hidden = true;
  const chip = $('reasons').querySelector('.chip.on');
  state.removing = true;
  setBusy(true);
  resetBar();
  say('progressTitle', 'progress.uninstall');
  say('statusText', 'progress.removing');
  show('pageProgress');
  const started = performance.now();
  const ease = setInterval(() => setTarget(90 * (1 - Math.exp(-(performance.now() - started) / 5000))), 200);
  const r = await window.vio.uninstall({ keepData, reason: chip ? chip.textContent : '' });
  clearInterval(ease);
  if (r.error) return fail(L(r.error));
  setTarget(100);
  setBusy(false);
  say('doneTitle', 'removed.title');
  say('doneText', keepData ? 'removed.kept' : r.dataGone ? 'removed.deleted' : 'removed.partial');
  $('checkArt').hidden = true;
  $('launchBtn').hidden = true;
  show('pageDone');
  // The planet goes out.
  for (const [id, to] of [
    ['planet', 0.12],
    ['glowHost', 0],
    ['moonLayer', 0],
    ['ring', 0.25],
  ]) {
    const el = $(id);
    el.style.transition = `opacity ${id === 'moonLayer' ? 900 : 1400}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    fade(el, to);
  }
}

// ── wiring ────────────────────────────────────────────────────

function wire() {
  $('minBtn').onclick = () => window.vio.window('minimize');
  $('xBtn').onclick = () => !state.installing && window.vio.window('close');
  $('closeBtn').onclick = () => window.vio.window('close');
  $('errorCloseBtn').onclick = () => window.vio.window('close');
  $('optionsBtn').onclick = toggleOptions;
  $('changeDir').onclick = async () => {
    const dir = await window.vio.pickDir(state.installDir);
    if (dir) {
      state.installDir = dir;
      $('dirText').textContent = dir;
    }
  };
  $('installBtn').onclick = async () => {
    state.repair = state.latestInstalled;
    if (state.isUpdate && !state.repair && !(await window.vio.running(state.installDir)) && (await showNews())) return;
    beginInstall();
  };
  $('nextBtn').onclick = beginInstall;
  $('repairBtn').onclick = () => {
    state.repair = true;
    beginInstall();
  };
  $('uninstallBtn').onclick = () => show('pageUninstall');
  $('cancelBtn').onclick = () => (state.uninstallOnly ? window.vio.window('close') : show('pageWelcome'));
  $('removeBtn').onclick = () => ($('keepData').checked ? beginUninstall(true) : show('pageConfirm'));
  $('deleteBtn').onclick = () => beginUninstall(false);
  $('backBtn').onclick = () => show('pageUninstall');
  // The reason is optional: pick one, or click it again to clear.
  for (const chip of $('reasons').children) {
    chip.onclick = () => {
      const on = !chip.classList.contains('on');
      for (const other of $('reasons').children) other.classList.remove('on');
      chip.classList.toggle('on', on);
    };
  }
  $('retryBtn').onclick = () => {
    restore();
    show(state.removing ? 'pageUninstall' : 'pageWelcome');
    if (state.web && state.isUpdate && !state.removing) {
      state.targetVersion = null;
      showInstalledChoices();
    }
  };
  // The only way to start Vio by hand: this button.
  $('launchBtn').onclick = async () => {
    await window.vio.launch();
    window.vio.window('close');
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !state.installing && current === $('pageWelcome')) window.vio.window('close');
  });
}

// ── start ─────────────────────────────────────────────────────

(async () => {
  const st = await window.vio.state();
  lang = st.lang;
  document.documentElement.lang = lang;
  if (!st.dark) document.body.classList.add('light');
  state.web = st.web;
  state.targetVersion = st.version;
  state.installed = st.installed;
  state.installDir = st.dir;
  state.isUpdate = Boolean(st.installed);
  state.uninstallOnly = st.uninstall;
  applyTexts();
  $('dirText').textContent = state.installDir;
  wire();
  spawnStars();
  placeMoon(0);
  if (motion) requestAnimationFrame(frame);
  else document.body.classList.add('still');
  for (const p of document.querySelectorAll('.page')) p.hidden = true;
  show(state.uninstallOnly ? 'pageUninstall' : 'pageWelcome');
  if (state.isUpdate && !state.uninstallOnly) showInstalledChoices();
})();
