/**
 * YouTube ad probe (dev only). Opens popular, monetised videos in a real tab webview and
 * records per run: ad shown (pre-roll / mid-roll UI), ads planned in the player response,
 * time to the real video playing, YouTube adblock warning / stuck player, blocked requests.
 *
 * Run (throwaway profile, never the real one):
 *   VIO_USER_DATA_DIR=<tmp> VITE_DEV_SERVER=http://127.0.0.1:5173 YT_AD_PROBE=1 \
 *   YT_AD_MODES=off,on YT_AD_REPS=3 YT_AD_LABEL=new npx electron .
 * Modes: off = adblock disabled, on = adblock as configured. Results:
 *   <os.tmpdir>/vio-yt-ads/<label>-<ts>.json + a table on stdout.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

/** Big-channel music videos that normally carry pre-rolls. */
const VIDEOS = [
  { id: 'kJQP7kiw5Fk', name: 'Luis Fonsi - Despacito' },
  { id: 'JGwWNGJdvx8', name: 'Ed Sheeran - Shape of You' },
  { id: 'RgKAFK5djSk', name: 'Wiz Khalifa - See You Again' },
  { id: 'OPf0YbXqDm0', name: 'Mark Ronson - Uptown Funk' },
  { id: 'fJ9rUzIMcZQ', name: 'Queen - Bohemian Rhapsody' },
];

const MAX_WAIT_MS = 30_000;
const POLL_MS = 400;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs inside the YouTube page (main world via webview.executeJavaScript). */
const PAGE_PROBE = `(function () {
  try {
    var p = document.getElementById('movie_player');
    var v = document.querySelector('video.html5-main-video') || document.querySelector('video');
    var pr = null;
    try { pr = p && p.getPlayerResponse ? p.getPlayerResponse() : null; } catch (e) {}
    var init = window.ytInitialPlayerResponse || null;
    var count = function (o, k) { return o && Array.isArray(o[k]) ? o[k].length : 0; };
    var adUi = !!document.querySelector('.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-text, .ytp-ad-preview-container, .ytp-ad-skip-button-container, .ytp-skip-ad-button, .video-ads .ytp-ad-module *');
    return {
      host: location.host,
      mark: String(window.__vioDocStartMark || ''),
      docStart: (function () { var d = Object.getOwnPropertyDescriptor(window, 'ytInitialPlayerResponse'); return !!(d && typeof d.get === 'function'); })(),
      adShowing: !!(p && p.classList.contains('ad-showing')),
      adUi: adUi,
      planned: Math.max(count(pr, 'adPlacements'), count(init, 'adPlacements')) + Math.max(count(pr, 'playerAds'), count(init, 'playerAds')) + Math.max(count(pr, 'adSlots'), count(init, 'adSlots')),
      enforcement: !!document.querySelector('ytd-enforcement-message-view-model, tp-yt-paper-dialog ytd-enforcement-message-view-model'),
      playerError: !!(p && (p.classList.contains('ytp-error') || document.querySelector('.ytp-error'))),
      rs: v ? v.readyState : -1,
      t: v ? v.currentTime : 0,
      paused: v ? v.paused : true,
      duration: v ? v.duration : 0,
    };
  } catch (e) { return { err: String(e && e.message || e) }; }
})()`;

async function run(getMainWindow) {
  const { session } = require('electron');
  const adblock = require('../electron/adblock-plus.cjs');
  let win = null;
  for (let i = 0; i < 60 && !win; i++) {
    win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (!win || win.isDestroyed()) {
      win = null;
      await sleep(250);
    }
  }
  if (!win) return { ok: false, error: 'no-window' };
  await sleep(3000);
  const evalApp = (code) => win.webContents.executeJavaScript(code, true);

  // EU consent interstitial would block playback on a fresh profile ("reject all").
  const ses = session.fromPartition('persist:main');
  for (const domain of ['.youtube.com', '.google.com']) {
    try {
      await ses.cookies.set({
        url: `https://www${domain}`,
        domain,
        name: 'SOCS',
        value: 'CAI',
        path: '/',
        secure: true,
        sameSite: 'lax',
        expirationDate: Math.floor(Date.now() / 1000) + 86400 * 30,
      });
    } catch (err) {
      console.warn('[yt-ads] consent cookie', err && err.message);
    }
  }

  const modes = String(process.env.YT_AD_MODES || 'off,on')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const reps = Math.max(1, Number(process.env.YT_AD_REPS) || 1);
  const label = String(process.env.YT_AD_LABEL || 'run');
  const rows = [];

  for (const mode of modes) {
    adblock.setConfig({ enabled: mode !== 'off', network: mode !== 'off', cosmetic: mode !== 'off' });
    await sleep(500);
    for (let rep = 0; rep < (mode === 'off' ? 1 : reps); rep++) {
      for (const video of VIDEOS) {
        const blockedBefore = adblock.getStatus().blockedCount || 0;
        const url = `https://www.youtube.com/watch?v=${video.id}`;
        await evalApp(`(() => { const s = window.__DJXXR_STORE__.getState(); s.newTab(${JSON.stringify(url)}); return s.activeId; })()`);
        const t0 = Date.now();
        const row = {
          label,
          mode,
          rep,
          id: video.id,
          name: video.name,
          adSeen: false,
          adPlanned: 0,
          enforcement: false,
          playerError: false,
          startMs: null,
          stuck: false,
          consent: false,
          docStart: false,
          blocked: 0,
        };
        while (Date.now() - t0 < MAX_WAIT_MS) {
          await sleep(POLL_MS);
          const s = await evalApp(`(() => {
            const st = window.__DJXXR_STORE__.getState();
            const w = document.querySelector('webview[data-tab-id="' + st.activeId + '"]');
            if (!w || !w.getURL || !/youtube\\.com/.test(w.getURL())) return null;
            return w.executeJavaScript(${JSON.stringify(PAGE_PROBE)});
          })()`).catch(() => null);
          if (!s || s.err) continue;
          if (/consent\./.test(s.host)) row.consent = true;
          if (s.docStart) row.docStart = true;
          if (s.adShowing || s.adUi) row.adSeen = true;
          row.adPlanned = Math.max(row.adPlanned, s.planned || 0);
          if (s.enforcement) row.enforcement = true;
          if (s.playerError) row.playerError = true;
          if (!s.adShowing && !s.paused && s.t > 0.3 && s.rs >= 2) {
            row.startMs = Date.now() - t0;
            // Keep watching briefly for a late pre-roll / ad UI after start.
            const until = Date.now() + 4000;
            while (Date.now() < until) {
              await sleep(POLL_MS);
              const s2 = await evalApp(`(() => {
                const st = window.__DJXXR_STORE__.getState();
                const w = document.querySelector('webview[data-tab-id="' + st.activeId + '"]');
                return w ? w.executeJavaScript(${JSON.stringify(PAGE_PROBE)}) : null;
              })()`).catch(() => null);
              if (s2 && (s2.adShowing || s2.adUi)) row.adSeen = true;
              if (s2 && s2.enforcement) row.enforcement = true;
              if (s2) row.adPlanned = Math.max(row.adPlanned, s2.planned || 0);
            }
            break;
          }
        }
        if (row.startMs == null) row.stuck = true;
        row.blocked = (adblock.getStatus().blockedCount || 0) - blockedBefore;
        rows.push(row);
        console.log('[yt-ads]', JSON.stringify(row));
        await evalApp(`(() => { const s = window.__DJXXR_STORE__.getState(); s.closeTab(s.activeId, { skipClosedStack: true }); })()`).catch(() => {});
        await sleep(600);
      }
    }
  }
  adblock.setConfig({ enabled: true, network: true, cosmetic: true });

  const dir = path.join(os.tmpdir(), 'vio-yt-ads');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${label}-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(rows, null, 2));
  for (const mode of modes) {
    const r = rows.filter((x) => x.mode === mode);
    const starts = r.map((x) => x.startMs).filter((x) => x != null).sort((a, b) => a - b);
    console.log(
      `[yt-ads] SUMMARY ${label}/${mode}: runs=${r.length} adSeen=${r.filter((x) => x.adSeen).length}` +
        ` adPlanned=${r.filter((x) => x.adPlanned > 0).length} warning=${r.filter((x) => x.enforcement).length}` +
        ` stuck=${r.filter((x) => x.stuck).length} docStart=${r.filter((x) => x.docStart).length} consent=${r.filter((x) => x.consent).length}` +
        ` startMedianMs=${starts.length ? starts[Math.floor(starts.length / 2)] : 'n/a'}` +
        ` blockedAvg=${Math.round(r.reduce((a, x) => a + x.blocked, 0) / Math.max(1, r.length))}`,
    );
  }
  console.log('[yt-ads] wrote', file);
  return { ok: true, rows, file };
}

module.exports = { run, VIDEOS };
