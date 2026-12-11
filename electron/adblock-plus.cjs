'use strict';

/**
 * Ghostery (@ghostery/adblocker-electron) adblock engine.
 * Filter lists cached under userData/adblock-lists (daily refresh).
 * Fallback: cosmetic CSS + YouTube page script only when Ghostery init fails (no legacy network hooks).
 */

const fs = require('node:fs');
const path = require('node:path');
const { app, net } = require('electron');

/**
 * @typedef {{
 *   enabled: boolean,
 *   network: boolean,
 *   cosmetic: boolean,
 *   trackers: boolean,
 *   customRules: string[],
 *   level: 'standard' | 'strict',
 *   exceptions: string[],
 *   builtinDisabled: string[],
 *   listsEnabled: Record<string, boolean>,
 * }} AdblockConfig
 */

const FILTER_LISTS = [
  {
    id: 'easylist',
    name: 'EasyList',
    url: 'https://easylist.to/easylist/easylist.txt',
  },
  {
    id: 'easyprivacy',
    name: 'EasyPrivacy',
    url: 'https://easylist.to/easylist/easyprivacy.txt',
  },
  {
    id: 'ublock',
    name: 'uBlock filters',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/filters.txt',
  },
  {
    // Fastest-moving uBO fixes (YouTube changes land here first).
    id: 'ublock-quick',
    name: 'uBlock filters – Quick fixes',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/quick-fixes.txt',
  },
  {
    // annoyances.txt is only !#include lines (not followed by the engine) — use the parts.
    id: 'ublock-annoyances-cookies',
    name: 'uBlock Annoyances – cookies',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/annoyances-cookies.txt',
  },
  {
    id: 'ublock-annoyances',
    name: 'uBlock Annoyances',
    url: 'https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters/annoyances-others.txt',
  },
  {
    id: 'polish',
    name: 'Polskie Filtry',
    url: 'https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/polish-adblock-filters/adblock.txt',
  },
  {
    // uBO-specific part of Polskie Filtry (scriptlets), pulled in by !#include upstream.
    id: 'polish-ublock',
    name: 'Polskie Filtry – uBlock',
    url: 'https://raw.githubusercontent.com/MajkiIT/polish-ads-filter/master/polish-adblock-filters/adblock_ublock.txt',
  },
  {
    id: 'peterlowe',
    name: "Peter Lowe's list",
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=hosts&showintro=0&mimetype=plaintext',
  },
];

const LIST_URLS = FILTER_LISTS.map((l) => l.url);

/**
 * Built-in allowlist: adblock skips network blocks to these hosts.
 * Privacy (cookies/strip/HTTPS…) still applies. Toggleable, not removable.
 *
 * EasyPrivacy `||google.com^/gen_204?` and `||google.com…/log…` match first-party
 * on google.com (consent loop). Standard level skips same-eTLD+1; builtins cover
 * SSO / captcha / payments across sites.
 */
const BUILTIN_EXCEPTIONS = [
  { id: 'consent.google.com', pattern: 'consent.google.com' },
  { id: 'consent.youtube.com', pattern: 'consent.youtube.com' },
  { id: 'accounts.google.com', pattern: 'accounts.google.com' },
  { id: 'accounts.youtube.com', pattern: 'accounts.youtube.com' },
  { id: 'myaccount.google.com', pattern: 'myaccount.google.com' },
  { id: '*.gstatic.com', pattern: '*.gstatic.com' },
  { id: '*.googleapis.com', pattern: '*.googleapis.com' },
  { id: 'login.microsoftonline.com', pattern: 'login.microsoftonline.com' },
  { id: 'login.live.com', pattern: 'login.live.com' },
  { id: 'appleid.apple.com', pattern: 'appleid.apple.com' },
  { id: 'github.com/login', pattern: 'github.com', pathPrefix: '/login' },
  { id: 'challenges.cloudflare.com', pattern: 'challenges.cloudflare.com' },
  { id: 'hcaptcha.com', pattern: '*.hcaptcha.com' },
  { id: '*.recaptcha.net', pattern: '*.recaptcha.net' },
  { id: 'google.com/recaptcha', pattern: '*.google.com', pathPrefix: '/recaptcha' },
  { id: '*.paypal.com', pattern: '*.paypal.com' },
  { id: '*.stripe.com', pattern: '*.stripe.com' },
  { id: '*.przelewy24.pl', pattern: '*.przelewy24.pl' },
  { id: '*.payu.com', pattern: '*.payu.com' },
  { id: '*.blik.com', pattern: '*.blik.com' },
];

/** @type {AdblockConfig} */
let config = {
  enabled: true,
  network: true,
  cosmetic: true,
  trackers: true,
  customRules: [],
  level: 'standard',
  exceptions: [],
  builtinDisabled: [],
  listsEnabled: Object.fromEntries(FILTER_LISTS.map((l) => [l.id, true])),
};

let blockedCount = 0;
let blockedToday = 0;
let dayKey = new Date().toISOString().slice(0, 10);
/** @type {((n: number) => void) | null} */
let onBlocked = null;

/** @type {import('@ghostery/adblocker-electron').ElectronBlocker | null} */
let blocker = null;
/** @type {Set<import('electron').Session>} */
const attached = new Set();
/** @type {WeakSet<import('electron').Session>} */
const ghosteryOn = new WeakSet();
/** @type {Map<string, { url: string, host: string, at: number }[]>} */
const recentBlocked = new Map();
/** Blocked requests since the tab's last navigation (the list above is capped). */
const tabBlockedCount = new Map();
let updateLists = true;
let lastInitError = null;
/** @type {Promise<{ ok: boolean, engine?: string, fromCache?: boolean, error?: string }> | null} */
let initPromise = null;
/** @type {((v: boolean) => void) | null} */
let readyResolve = null;
/** @type {Promise<boolean>} */
let readyPromise = new Promise((resolve) => {
  readyResolve = resolve;
});
let engineReadyAt = 0;
let firstGuestRequestAt = 0;
let firstGuestRequestUrl = '';
let bootGateInstalled = false;

/** @type {import('@ghostery/adblocker').NetworkFilter[]} */
let appliedCustomNetwork = [];
/** @type {import('@ghostery/adblocker').CosmeticFilter[]} */
let appliedCustomCosmetic = [];

/** @type {Set<string>} */
let customHosts = new Set();

/** @type {import('@ghostery/adblocker').NetworkFilter[]} */
let appliedBuiltinNetwork = [];
/** Cosmetic part of the built-in rules (BUILTIN_SCRIPTLET_RULES). */
let appliedBuiltinCosmetic = [];

/**
 * Vio's own additions on top of the lists. YouTube can still schedule a mid-roll through
 * the ad-break service when the player response keeps adBreakHeartbeatParams after
 * adPlacements/playerAds/adSlots are removed (seen 1 in 7 mid-video seeks). Applied on
 * YouTube's late scriptlet path (see isLateScriptletHost), never at document_start.
 */
const BUILTIN_SCRIPTLET_RULES = [
  'youtube.com,youtube-nocookie.com##+js(set-constant, ytInitialPlayerResponse.adBreakHeartbeatParams, undefined)',
  'youtube.com,youtube-nocookie.com##+js(set-constant, playerResponse.adBreakHeartbeatParams, undefined)',
];

/**
 * Normalize host / wildcard pattern to comparable form.
 * @param {string} host
 */
function normalizeHost(host) {
  return String(host || '')
    .toLowerCase()
    .replace(/^\*\./, '')
    .replace(/^www\./, '')
    .trim();
}

/**
 * Cheap eTLD+1 hint (2 labels). Good enough for google.com / youtube.com / co.uk edge cases
 * are rare for our allowlist / first-party gate.
 * @param {string} host
 */
function etld1(host) {
  const h = normalizeHost(host);
  if (!h) return '';
  const parts = h.split('.').filter(Boolean);
  if (parts.length <= 2) return h;
  return parts.slice(-2).join('.');
}

/**
 * @param {string} host
 * @param {string} pattern  e.g. `*.gstatic.com`, `accounts.google.com`
 */
function hostMatchesPattern(host, pattern) {
  const h = normalizeHost(host);
  const raw = String(pattern || '').toLowerCase().trim();
  if (!h || !raw) return false;
  if (raw.startsWith('*.')) {
    const base = normalizeHost(raw.slice(2));
    return h === base || h.endsWith('.' + base);
  }
  const p = normalizeHost(raw);
  return h === p || h.endsWith('.' + p);
}

/**
 * @param {string} url
 */
function isAllowlistedUrl(url) {
  let host = '';
  let pathname = '/';
  try {
    const u = new URL(url);
    host = u.hostname;
    pathname = u.pathname || '/';
  } catch {
    return false;
  }
  const disabled = new Set((config.builtinDisabled || []).map(String));
  for (const row of BUILTIN_EXCEPTIONS) {
    if (disabled.has(row.id)) continue;
    if (!hostMatchesPattern(host, row.pattern)) continue;
    if (row.pathPrefix && !pathname.startsWith(row.pathPrefix)) continue;
    return true;
  }
  for (const ex of config.exceptions || []) {
    const e = String(ex || '').trim().toLowerCase();
    if (!e) continue;
    if (e.includes('/')) {
      try {
        const u = new URL(e.includes('://') ? e : 'https://' + e);
        if (hostMatchesPattern(host, u.hostname) && pathname.startsWith(u.pathname || '/')) {
          return true;
        }
      } catch {
        /* */
      }
      continue;
    }
    if (hostMatchesPattern(host, e)) return true;
  }
  return false;
}

/**
 * Build @@ network exception rules for active builtins + user exceptions.
 */
function buildAllowlistRules() {
  /** @type {string[]} */
  const rules = [];
  const disabled = new Set((config.builtinDisabled || []).map(String));
  for (const row of BUILTIN_EXCEPTIONS) {
    if (disabled.has(row.id)) continue;
    const pat = row.pattern.startsWith('*.') ? row.pattern.slice(2) : row.pattern;
    if (row.pathPrefix) {
      rules.push(`@@||${pat}${row.pathPrefix}^`);
    } else if (row.pattern.startsWith('*.')) {
      rules.push(`@@||${pat}^`);
    } else {
      rules.push(`@@||${pat}^`);
    }
  }
  // Always keep consent hosts (consent loop) even if somehow missing above
  rules.push('@@||consent.google.com^', '@@||consent.youtube.com^', '@@||consent.google.pl^');
  rules.push(...BUILTIN_SCRIPTLET_RULES);
  for (const ex of config.exceptions || []) {
    const e = String(ex || '').trim().toLowerCase();
    if (!e) continue;
    if (e.includes('/')) {
      try {
        const u = new URL(e.includes('://') ? e : 'https://' + e);
        rules.push(`@@||${u.hostname}${u.pathname}^`);
      } catch {
        /* */
      }
    } else {
      const host = e.replace(/^\*\./, '');
      rules.push(`@@||${host}^`);
    }
  }
  return [...new Set(rules)];
}

/**
 * True when request shares eTLD+1 with the document (first-party / same-site).
 * @param {import('@ghostery/adblocker').Request} request
 */
function isSameSiteRequest(request) {
  if (request.isThirdParty === false) return true;
  if (request.isThirdParty === true) return false;
  const reqDomain = String(request.domain || '').toLowerCase();
  const srcDomain = String(request.sourceDomain || '').toLowerCase();
  if (reqDomain && srcDomain && reqDomain === srcDomain) return true;
  const reqHost = String(request.hostname || '').toLowerCase();
  const srcHost = String(request.sourceHostname || '').toLowerCase();
  if (reqHost && srcHost && etld1(reqHost) === etld1(srcHost)) return true;
  return false;
}

/**
 * Generic list rule: no hostname anchor, or broad regex — must not kill first-party.
 * Explicit hostname filters from lists may still apply in Strict.
 * @param {import('@ghostery/adblocker').NetworkFilter | undefined} filter
 */
function isGenericNetworkFilter(filter) {
  if (!filter) return true;
  try {
    if (typeof filter.isHostnameAnchor === 'function' && !filter.isHostnameAnchor()) return true;
    if (typeof filter.isFullRegex === 'function' && filter.isFullRegex()) return true;
    // EasyPrivacy `||google.com^^\/log…` — hostname-anchored regex on the site's own eTLD+1
    if (typeof filter.isRegex === 'function' && filter.isRegex()) return true;
  } catch {
    return true;
  }
  return false;
}

/**
 * Decide whether a Ghostery match should actually cancel the request.
 * @param {import('@ghostery/adblocker').Request} request
 * @param {{ match: boolean, filter?: import('@ghostery/adblocker').NetworkFilter, exception?: import('@ghostery/adblocker').NetworkFilter }} result
 */
function shouldCancelMatch(request, result) {
  if (!result || !result.match || result.exception) return false;
  if (isAllowlistedUrl(request.url)) return false;
  const sameSite = isSameSiteRequest(request);
  if (sameSite) {
    // Never apply generic / regex rules to same-domain requests (Google consent loop).
    if (isGenericNetworkFilter(result.filter)) return false;
    // Standard: same eTLD+1 only blocked by nothing here — explicit 1p ads need Strict.
    if (config.level !== 'strict') return false;
  }
  return true;
}

/**
 * Resolve document URL for partyness when Electron `referrer` is empty.
 * @param {Electron.OnBeforeRequestListenerDetails} details
 */
function resolveSourceUrl(details) {
  if (details && details.referrer) return String(details.referrer);
  try {
    const { webContents } = require('electron');
    const id = details && details.webContentsId;
    if (typeof id === 'number') {
      const wc = webContents.fromId(id);
      const u = wc && typeof wc.getURL === 'function' ? wc.getURL() : '';
      if (u) return u;
    }
  } catch {
    /* */
  }
  return '';
}

/**
 * Patch Ghostery's onBeforeRequest so first-party / allowlist gates apply.
 * Root cause (Google loop): EasyPrivacy `||google.com^/gen_204?` and
 * `||google.com…/log…` match first-party www/play.google.com with no same-site check
 * (see enableBlockingInSession → ElectronBlocker.onBeforeRequest).
 * @param {import('@ghostery/adblocker-electron').ElectronBlocker} b
 */
function installRequestGate(b) {
  if (!b || b.__djxxrGate) return;
  b.__djxxrGate = true;
  const { Request } = require('@ghostery/adblocker');
  b.onBeforeRequest = (details, callback) => {
    try {
      if (!config.enabled || !config.network) {
        callback({});
        return;
      }
      // YouTube video segments / thumbnails — never run full match (ads use other hosts).
      if (shouldSkipNetworkMatch(details)) {
        callback({});
        return;
      }
      const url = String(details.url || '');
      const sourceUrl = resolveSourceUrl(details);
      // Decision depends on the page (same-site gate, $domain/$third-party) and type.
      const cacheKey = matchCacheKey(url, sourceUrl, details.resourceType);
      const cached = cachedMatchDecision(cacheKey);
      if (cached) {
        if (cached.redirect) {
          callback({ redirectURL: cached.redirect });
          return;
        }
        if (cached.cancel) {
          noteFirstGuestRequest(url);
          pushBlocked(String(details.webContentsId ?? 'global'), url);
          callback({ cancel: true });
          return;
        }
        callback({});
        return;
      }
      const request = Request.fromRawDetails({
        _originalRequestDetails: details,
        requestId: `${details.id}`,
        sourceUrl,
        tabId: details.webContentsId,
        type: details.resourceType || 'other',
        url,
      });
      if (b.config && b.config.guessRequestTypeFromUrl === true && request.type === 'other') {
        request.guessTypeOfRequest();
      }
      if (typeof request.isMainFrame === 'function' && request.isMainFrame()) {
        rememberMatchDecision(cacheKey, { cancel: false });
        callback({});
        return;
      }
      if (isAllowlistedUrl(url)) {
        rememberMatchDecision(cacheKey, { cancel: false });
        callback({});
        return;
      }
      const result = b.match(request);
      if (result.redirect) {
        const redirect = result.redirect.dataUrl;
        rememberMatchDecision(cacheKey, { cancel: false, redirect });
        callback({ redirectURL: redirect });
        return;
      }
      if (shouldCancelMatch(request, result)) {
        rememberMatchDecision(cacheKey, { cancel: true });
        noteFirstGuestRequest(url);
        pushBlocked(String(details.webContentsId ?? 'global'), url);
        callback({ cancel: true });
        return;
      }
      rememberMatchDecision(cacheKey, { cancel: false });
      callback({});
    } catch (err) {
      console.warn('[adblock+] request gate', err && err.message ? err.message : err);
      try {
        callback({});
      } catch {
        /* */
      }
    }
  };
}

const COSMETIC_CSS = `
/* Blokada — warstwa kosmetyczna */
iframe[id*="google_ads" i],
iframe[id*="ad_" i],
iframe[src*="doubleclick" i],
iframe[src*="googlesyndication" i],
iframe[src*="adnxs" i],
iframe[src*="taboola" i],
iframe[src*="outbrain" i],
ins.adsbygoogle,
div[id^="div-gpt-ad"],
div[id*="google_ads" i],
div[class*="ad-container" i],
div[class*="ad-wrapper" i],
div[class*="ad-slot" i],
div[class*="adsbox" i],
div[data-ad],
div[data-ad-slot],
div[data-google-query-id],
aside[class*="advert" i],
section[class*="advert" i],
[aria-label="Ads" i],
[aria-label="Advertisement" i],
[id*="taboola" i],
[class*="taboola" i],
[id*="outbrain" i],
[class*="outbrain" i],
[class*="sponsored-content" i],
[class*="rc-cta" i],
.adsbygoogle,
#ad,
#ads,
.ad-banner,
.ad-unit,
.advertisement,
.sponsored,
[data-testid="ad"],
/* YouTube */
ytd-ad-slot-renderer,
ytd-promoted-sparkles-web-renderer,
ytd-promoted-sparkles-text-search-renderer,
ytd-in-feed-ad-layout-renderer,
ytd-banner-promo-renderer,
ytd-statement-banner-renderer,
ytd-player-legacy-desktop-watch-ads-renderer,
ytd-action-companion-ad-renderer,
ytd-display-ad-renderer,
ytd-promoted-video-renderer,
ytd-ad-slot-renderer,
#masthead-ad,
#player-ads,
#offer-module,
.ytp-ad-module,
.ytp-ad-overlay-container,
.ytp-ad-progress-list,
.ytp-ad-message-container,
.video-ads,
.ytp-ad-player-overlay,
.ytp-ad-player-overlay-layout,
tp-yt-paper-dialog.ytd-popup-container,
ytd-mealbar-promo-renderer,
ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
ytm-promoted-sparkles-text-search-renderer,
ytm-companion-ad-renderer {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
  max-height: 0 !important;
  overflow: hidden !important;
  opacity: 0 !important;
}
`.trim();

/**
 * Fallback YouTube helper — only when Ghostery engine is unavailable.
 * Light polling only (no document-wide MutationObserver — that stalled video start).
 */
const YOUTUBE_PAGE_SCRIPT = `
(function () {
  if (window.__mojaYtBlock) return;
  window.__mojaYtBlock = true;
  var wasAd = false;
  var SEL = [
    'ytd-ad-slot-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    'ytd-action-companion-ad-renderer',
    'ytd-display-ad-renderer',
    'ytd-promoted-video-renderer',
    '#masthead-ad',
    '#player-ads'
  ].join(',');

  function tick() {
    try {
      document.querySelectorAll(SEL).forEach(function (el) {
        try { el.remove(); } catch (e) {}
      });
    } catch (e) {}
    var skip = document.querySelector(
      '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-container button'
    );
    if (skip) { try { skip.click(); } catch (e) {} }
    var player = document.querySelector('.html5-video-player');
    var video = document.querySelector('video.html5-main-video, video');
    var showing = player && player.classList.contains('ad-showing');
    if (showing && video) {
      wasAd = true;
      try {
        video.muted = true;
        video.playbackRate = 16;
        if (video.duration && isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.max(0, video.duration - 0.15);
        }
      } catch (e) {}
    } else if (wasAd && video) {
      wasAd = false;
      try { video.playbackRate = 1; } catch (e) {}
    }
  }
  setInterval(tick, 900);
  tick();
})();
`.trim();

/** @type {Map<string, { at: number, cancel: boolean, redirect?: string }>} */
const matchDecisionCache = new Map();
const MATCH_CACHE_TTL_MS = 45_000;
const MATCH_CACHE_MAX = 2500;

/**
 * Skip expensive Ghostery.match for media CDNs / resource types.
 * Ad beacons stay on doubleclick / googlesyndication / etc. (still matched).
 * @param {Electron.OnBeforeRequestListenerDetails} details
 */
function shouldSkipNetworkMatch(details) {
  const rt = String(details?.resourceType || '');
  if (rt === 'media' || rt === 'video' || rt === 'audio') return true;
  try {
    const h = new URL(String(details.url || '')).hostname.toLowerCase();
    if (!h) return false;
    if (h === 'googlevideo.com' || h.endsWith('.googlevideo.com')) return true;
    if (h === 'ytimg.com' || h.endsWith('.ytimg.com')) return true;
    if (h === 'ggpht.com' || h.endsWith('.ggpht.com')) return true;
  } catch {
    /* */
  }
  return false;
}

/**
 * @param {string} url
 * @param {string} sourceUrl
 * @param {string} [type]
 */
function matchCacheKey(url, sourceUrl, type) {
  let site = '';
  try {
    site = etld1(new URL(sourceUrl).hostname);
  } catch {
    /* */
  }
  return `${type || 'other'}|${site}|${url}`;
}

/** Rules, exceptions or the engine changed — cached decisions are stale. */
function clearMatchDecisions() {
  matchDecisionCache.clear();
}

function cachedMatchDecision(key) {
  const hit = matchDecisionCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > MATCH_CACHE_TTL_MS) {
    matchDecisionCache.delete(key);
    return null;
  }
  return hit;
}

function rememberMatchDecision(key, decision) {
  if (matchDecisionCache.size >= MATCH_CACHE_MAX) {
    let n = 0;
    for (const k of matchDecisionCache.keys()) {
      matchDecisionCache.delete(k);
      if (++n > Math.floor(MATCH_CACHE_MAX / 10)) break;
    }
  }
  matchDecisionCache.set(key, { at: Date.now(), cancel: Boolean(decision.cancel), redirect: decision.redirect });
}

function refreshCustom() {
  customHosts = new Set();
  for (const raw of config.customRules) {
    const line = String(raw || '')
      .trim()
      .toLowerCase();
    if (!line || line.startsWith('!') || line.startsWith('#')) continue;
    if (line.startsWith('||')) {
      const host = line
        .slice(2)
        .replace(/\^.*$/, '')
        .replace(/\/.*$/, '')
        .replace(/^\*\./, '');
      if (host) customHosts.add(host);
      continue;
    }
    customHosts.add(line.replace(/^\*\./, ''));
  }
}

function rollDay() {
  const k = new Date().toISOString().slice(0, 10);
  if (k !== dayKey) {
    dayKey = k;
    blockedToday = 0;
  }
}

function bump() {
  rollDay();
  blockedCount += 1;
  blockedToday += 1;
  if (onBlocked) onBlocked(blockedToday);
}

function cacheDir() {
  return path.join(app.getPath('userData'), 'adblock-lists');
}

function cacheMetaPath() {
  return path.join(cacheDir(), 'meta.json');
}

/** True when filter-list meta is missing or older than 24h. */
function listsNeedRefresh() {
  try {
    const meta = JSON.parse(fs.readFileSync(cacheMetaPath(), 'utf8'));
    // engine.bin built from another set of lists (lists added/toggled) → rebuild in the
    // background; files already cached are reused, only new lists are downloaded.
    if (JSON.stringify(meta.lists || []) !== JSON.stringify(activeListUrls())) return true;
    return Date.now() - (Number(meta.at) || 0) >= 24 * 60 * 60 * 1000;
  } catch {
    return true;
  }
}

function engineCachePath() {
  return path.join(cacheDir(), 'engine.bin');
}

/** Rules baked into engine.bin (allowlist + custom), so boot can skip engine.update(). */
function engineRulesPath() {
  return path.join(cacheDir(), 'engine.rules.json');
}

function customRulesText() {
  return (config.customRules || [])
    .map((r) => String(r || '').trim())
    .filter(Boolean)
    .join('\n');
}

function currentRulesSnapshot() {
  return { allow: buildAllowlistRules(), custom: customRulesText() };
}

/** JSON of the rules currently applied to the live engine ('' = unknown). */
let appliedRulesKey = '';

/** Sidecar next to an engine file: engine.bin → engine.rules.json, adblock-engine.bin → adblock-engine.rules.json */
function rulesSidecarFor(engineFile) {
  return String(engineFile).replace(/.bin$/i, '.rules.json');
}

function readRulesSidecar(engineFile = engineCachePath()) {
  try {
    const raw = JSON.parse(fs.readFileSync(rulesSidecarFor(engineFile), 'utf8'));
    if (raw && Array.isArray(raw.allow) && typeof raw.custom === 'string') return raw;
  } catch {
    /* missing / old cache */
  }
  return null;
}

let cacheSaveTimer = null;
/** Re-serialize later (off the boot path) after rules had to be re-applied on load. */
function scheduleEngineCacheSave(ms = 30_000) {
  if (cacheSaveTimer) clearTimeout(cacheSaveTimer);
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    saveEngineCache();
  }, ms);
  if (typeof cacheSaveTimer.unref === 'function') cacheSaveTimer.unref();
}

function markReady(fromCache) {
  if (!engineReadyAt) {
    engineReadyAt = Date.now();
    console.log(
      `[adblock+] engine ready at t=${engineReadyAt} fromCache=${Boolean(fromCache)}` +
        (firstGuestRequestAt
          ? ` (firstGuestRequest was ${firstGuestRequestAt - engineReadyAt}ms earlier!)`
          : ''),
    );
  }
  if (readyResolve) {
    readyResolve(true);
    readyResolve = null;
  }
}

function isReady() {
  return Boolean(blocker);
}

/**
 * Wait until Ghostery engine is ready, or timeoutMs elapses.
 * @param {number} [timeoutMs=1000]
 */
function whenReady(timeoutMs = 1000) {
  if (blocker) return Promise.resolve(true);
  const ms = Math.max(0, Number(timeoutMs) || 1000);
  return Promise.race([
    readyPromise.then(() => Boolean(blocker)),
    new Promise((resolve) => {
      setTimeout(() => {
        if (!blocker) {
          console.warn(`[adblock+] whenReady timed out after ${ms}ms — guest may load before engine`);
        }
        resolve(Boolean(blocker));
      }, ms);
    }),
  ]);
}

/** Optional prebuilt engine shipped with the installer (extraResources). */
function bundledEnginePaths() {
  /** @type {string[]} */
  const out = [];
  try {
    if (process.resourcesPath) {
      out.push(path.join(process.resourcesPath, 'adblock-engine.bin'));
    }
  } catch {
    /* */
  }
  out.push(path.join(__dirname, 'resources', 'adblock-engine.bin'));
  out.push(path.join(__dirname, '..', 'resources', 'adblock-engine.bin'));
  return out;
}

/**
 * @param {string} file
 * @param {string} label
 * @returns {{ ok: boolean, ms?: number, error?: string, fromBundle?: boolean }}
 */
function deserializeEngineFile(file, label) {
  const t0 = Date.now();
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron');
    const buf = fs.readFileSync(file);
    blocker = ElectronBlocker.deserialize(buf);
    wireBlockerEvents();
    // engine.update() rebuilds the network index (~250 ms on the main thread). Skip it
    // when engine.bin already carries the current allowlist + custom rules.
    const { parseFilters } = require('@ghostery/adblocker');
    const prev = readRulesSidecar(file);
    const prevCustom = parseFilters(prev ? prev.custom : '');
    const prevBuiltin = parseFilters(prev ? prev.allow.join('\n') : '');
    appliedBuiltinNetwork = prevBuiltin.networkFilters;
    appliedBuiltinCosmetic = prevBuiltin.cosmeticFilters;
    appliedCustomNetwork = prevCustom.networkFilters;
    appliedCustomCosmetic = prevCustom.cosmeticFilters;
    refreshCustom();
    const cur = currentRulesSnapshot();
    const rulesBaked =
      Boolean(prev) &&
      prev.custom === cur.custom &&
      JSON.stringify(prev.allow) === JSON.stringify(cur.allow);
    if (rulesBaked) {
      appliedRulesKey = JSON.stringify(cur);
    } else {
      applyCustomRulesToBlocker();
      scheduleEngineCacheSave();
    }
    lastInitError = null;
    const ms = Date.now() - t0;
    markReady(true);
    syncBlockingOnSessions();
    console.log(
      `[adblock+] deserialized ${label} in ${ms}ms (${buf.length} bytes, rules ${rulesBaked ? 'cached' : 'applied'})`,
    );
    return { ok: true, ms };
  } catch (err) {
    lastInitError = String(err.message || err);
    console.warn('[adblock+] deserialize failed', label, lastInitError);
    blocker = null;
    return { ok: false, error: lastInitError };
  }
}

/**
 * Sync deserialize of last serialized engine (ms). Call before first guest navigation.
 * On cache miss, try installer-bundled adblock-engine.bin (seed userData).
 * @returns {{ ok: boolean, ms?: number, error?: string, fromBundle?: boolean }}
 */
function loadCachedEngineSync() {
  if (blocker) {
    markReady(true);
    return { ok: true, ms: 0 };
  }
  const file = engineCachePath();
  if (fs.existsSync(file)) {
    return deserializeEngineFile(file, 'engine.bin');
  }
  for (const bundled of bundledEnginePaths()) {
    if (!fs.existsSync(bundled)) continue;
    const r = deserializeEngineFile(bundled, 'bundled adblock-engine.bin');
    if (r.ok) {
      try {
        fs.mkdirSync(cacheDir(), { recursive: true });
        fs.copyFileSync(bundled, file);
        if (fs.existsSync(rulesSidecarFor(bundled))) {
          fs.copyFileSync(rulesSidecarFor(bundled), engineRulesPath());
        }
        console.log('[adblock+] seeded userData engine.bin from bundle');
      } catch (e) {
        console.warn('[adblock+] seed engine.bin', e.message || e);
      }
      return { ...r, fromBundle: true };
    }
  }
  console.log('[adblock+] no engine.bin cache (will build async)');
  return { ok: false, error: 'no-cache' };
}

function saveEngineCache() {
  if (!blocker || typeof blocker.serialize !== 'function') return;
  try {
    fs.mkdirSync(cacheDir(), { recursive: true });
    const buf = blocker.serialize();
    fs.writeFileSync(engineCachePath(), Buffer.from(buf));
    // Snapshot of the rules currently applied to the serialized engine.
    fs.writeFileSync(engineRulesPath(), JSON.stringify(currentRulesSnapshot()), 'utf8');
    console.log(`[adblock+] wrote engine.bin (${buf.byteLength || buf.length} bytes)`);
  } catch (err) {
    console.warn('[adblock+] serialize failed', err.message || err);
  }
}

// —— document_start cosmetics (see adblock-document-start-preload.cjs) ——

const DOC_START_PRELOAD = path.join(__dirname, 'adblock-document-start-preload.cjs');
/** session → registered preload id */
const docStartPreloadIds = new WeakMap();
/** "processId:frameId" → url already served at document_start (Ghostery's first run is skipped). */
const docStartServed = new Map();
const DOC_START_SERVED_MAX = 500;

let tldtsParse = null;
/** tldts as resolved by Ghostery itself (transitive dependency, do not rely on hoisting). */
function parseHost(url) {
  if (!tldtsParse) {
    try {
      const from = path.dirname(require.resolve('@ghostery/adblocker-electron'));
      tldtsParse = require(require.resolve('tldts-experimental', { paths: [from] })).parse;
    } catch {
      tldtsParse = (u) => {
        const hostname = new URL(u).hostname;
        return { hostname, domain: etld1(hostname) };
      };
    }
  }
  const p = tldtsParse(url);
  return { hostname: p.hostname || '', domain: p.domain || '' };
}

/**
 * YouTube player scriptlets must NOT run before the page: when ytInitialPlayerResponse
 * loses adPlacements/adSlots before the player reads it, YouTube holds the video back
 * (probe: set-constant at document_start → 0 ads but median start 6.9 s vs 2.0 s).
 * Applied right after page scripts (Ghostery's path) the player has initialised and the
 * ad fields are gone before any ad break: 0 ads, normal start. YouTube frames therefore
 * get CSS at document_start and keep their scriptlets on the late path.
 */
/**
 * Runs at document_start on YouTube frames (main world). Leaves ytInitialPlayerResponse
 * untouched at the moment the page assigns it (removing ad fields before that is what
 * makes YouTube hold playback) and clears the ad fields in the microtask right after the
 * assigning script — deterministic, before the player initialises. The late uBO
 * scriptlets still follow; this only closes the cold-start race where they arrived after
 * the player had scheduled a mid-roll.
 */
const YOUTUBE_DEFERRED_PRUNE = `(function () {
  try {
    if (window.__vioYtDeferredPrune) return;
    window.__vioYtDeferredPrune = true;
    var KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
    var prune = function (o) {
      if (!o || typeof o !== 'object') return;
      for (var i = 0; i < KEYS.length; i++) {
        try { if (o[KEYS[i]] !== undefined) o[KEYS[i]] = undefined; } catch (e) {}
      }
    };
    var d = Object.getOwnPropertyDescriptor(window, 'ytInitialPlayerResponse');
    if (d && !d.configurable) return;
    var cur = d ? d.value : undefined;
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      enumerable: true,
      get: function () { return cur; },
      set: function (v) {
        cur = v;
        Promise.resolve().then(function () { prune(cur); });
      },
    });
  } catch (e) {}
})();`;

function isLateScriptletHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return (
    h === 'youtube.com' ||
    h.endsWith('.youtube.com') ||
    h === 'youtube-nocookie.com' ||
    h.endsWith('.youtube-nocookie.com')
  );
}

/**
 * Sync reply for the document_start preload: cosmetic CSS + scriptlets for this frame.
 * @param {{ frameId?: number, processId?: number }} event
 * @param {string} url
 * @returns {{ styles: string, scripts: string[] }}
 */
function getDocumentStartCosmetics(event, url) {
  const empty = { styles: '', scripts: [] };
  if (!blocker || !config.enabled || !config.cosmetic) return empty;
  const u = String(url || '');
  if (!/^https?:\/\//i.test(u) || u.length > 8192) return empty;
  const servedKey = `${event?.processId}:${event?.frameId}`;
  const markServed = () => {
    if (docStartServed.size >= DOC_START_SERVED_MAX) {
      docStartServed.delete(docStartServed.keys().next().value);
    }
    docStartServed.set(servedKey, u);
  };
  // Built-in exceptions (consent, sign-in, payments) and the user's allowlist get no
  // cosmetics at all — the cookie-annoyance list would otherwise script Google/YouTube
  // consent pages. Marking the frame served also stops Ghostery's late first-run reply.
  if (isAllowlistedUrl(u)) {
    markServed();
    return empty;
  }
  try {
    const { hostname, domain } = parseHost(u);
    const r = blocker.getCosmeticsFilters({
      domain,
      hostname,
      url: u,
      getBaseRules: true,
      getInjectionRules: true,
      getExtendedRules: false,
      getRulesFromHostname: true,
      getRulesFromDOM: false,
      callerContext: { frameId: event?.frameId, processId: event?.processId, lifecycle: 'start' },
    });
    if (!r || r.active === false) return empty;
    if (isLateScriptletHost(hostname)) {
      // Not marked served: Ghostery's first-run reply injects the uBO scriptlets late.
      return { styles: r.styles || '', scripts: [YOUTUBE_DEFERRED_PRUNE] };
    }
    markServed();
    return { styles: r.styles || '', scripts: Array.isArray(r.scripts) ? r.scripts : [] };
  } catch (err) {
    console.warn('[adblock+] document_start cosmetics', err && err.message);
    return empty;
  }
}

/**
 * Ghostery's preload still asks for cosmetics after load. Its first-run reply (same CSS
 * and scriptlets) is skipped for frames already served at document_start — scriptlets
 * must not run twice. DOM-based updates (generic hide rules) keep going through.
 */
function installCosmeticDedupe(b) {
  if (!b || b.__vioDocStartDedupe || typeof b.onInjectCosmeticFilters !== 'function') return;
  b.__vioDocStartDedupe = true;
  const original = b.onInjectCosmeticFilters;
  b.onInjectCosmeticFilters = async (event, url, msg) => {
    if (msg === undefined) {
      // Ghostery's preload is registered before ours, so its async request usually
      // reaches main BEFORE our sync one — a served-map lookup missed and every scriptlet
      // ran twice (early + late, double-wrapped fetch/XHR: ~+1.7 s to YouTube video
      // start). Frames of sessions with the document_start preload are always served by
      // it (same http/https frames), so Ghostery's first run is skipped there outright.
      let ses = null;
      try {
        ses = event?.sender?.session || null;
      } catch {
        ses = null;
      }
      let lateHost = false;
      try {
        lateHost = isLateScriptletHost(new URL(String(url)).hostname);
      } catch {
        lateHost = false;
      }
      if (ses && docStartPreloadIds.has(ses) && !lateHost) return;
      const key = `${event?.processId}:${event?.frameId}`;
      if (docStartServed.get(key) === url) return;
    }
    return original(event, url, msg);
  };
}

/**
 * Ghostery registers its frame preload in enableBlockingInSession, but on an engine swap
 * the new instance cannot disable the old context, so the old registration stayed and
 * every frame ran 2–3 copies (each injecting cosmetics again). Drop them before enabling.
 */
function dropStaleGhosteryPreloads(ses) {
  if (!ses || typeof ses.getPreloadScripts !== 'function') return;
  try {
    for (const p of ses.getPreloadScripts()) {
      if (/adblocker-electron-preload/i.test(String(p.filePath || '')) && p.id) {
        ses.unregisterPreloadScript(p.id);
      }
    }
  } catch (err) {
    console.warn('[adblock+] drop stale ghostery preloads', err && err.message);
  }
}

function registerDocumentStartPreload(ses) {
  if (!ses || docStartPreloadIds.has(ses) || typeof ses.registerPreloadScript !== 'function') return;
  try {
    const id = ses.registerPreloadScript({
      type: 'frame',
      id: 'vio-adblock-document-start',
      filePath: DOC_START_PRELOAD,
    });
    docStartPreloadIds.set(ses, id || 'vio-adblock-document-start');
  } catch (err) {
    console.warn('[adblock+] document_start preload', err && err.message);
  }
}

function unregisterDocumentStartPreload(ses) {
  const id = ses && docStartPreloadIds.get(ses);
  if (!id) return;
  docStartPreloadIds.delete(ses);
  try {
    ses.unregisterPreloadScript(id);
  } catch {
    /* */
  }
}

function wireBlockerEvents() {
  clearMatchDecisions();
  if (!blocker || blocker.__djxxrWired) return;
  blocker.__djxxrWired = true;
  installRequestGate(blocker);
  installCosmeticDedupe(blocker);
  // Stats recorded in request gate (Ghostery emits request-blocked even when we allow).
}

/**
 * Electron allows only one session.webRequest.onBeforeRequest listener.
 * Boot-gate must be cleared before Ghostery enableBlockingInSession, or Ghostery
 * throws "second handler".
 * @param {import('electron').Session} [ses]
 */
function clearBootGate(ses) {
  if (!bootGateInstalled) return;
  bootGateInstalled = false;
  const targets = ses ? [ses] : [...attached];
  for (const s of targets) {
    try {
      s.webRequest.onBeforeRequest(null);
    } catch {
      /* */
    }
  }
}

/**
 * One-shot boot gate when engine.bin is missing: wait ≤1s for engine, then ALWAYS
 * clear the gate. Previously every subsequent request re-waited up to 1.5s while
 * lists were downloading — that starved YouTube media on first install.
 * @param {import('electron').Session} ses
 */
function installBootGate(ses) {
  if (!ses || bootGateInstalled || blocker) return;
  bootGateInstalled = true;
  /** Shared wait so parallel first requests don't each start a full timeout. */
  let waitPromise = null;
  try {
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      if (blocker) {
        try {
          clearBootGate(ses);
          enableGhostery(ses);
          if (typeof blocker.onBeforeRequest === 'function') {
            blocker.onBeforeRequest(details, callback);
            return;
          }
        } catch {
          /* */
        }
        noteFirstGuestRequest(details.url);
        callback({});
        return;
      }
      if (!waitPromise) {
        const t0 = Date.now();
        waitPromise = whenReady(1000).then((ok) => {
          console.log(
            `[adblock+] boot-gate released after ${Date.now() - t0}ms ready=${ok} url=${String(details.url).slice(0, 100)}`,
          );
          return ok;
        });
      }
      waitPromise.then((ok) => {
        noteFirstGuestRequest(details.url);
        try {
          if (ok && blocker) {
            clearBootGate(ses);
            enableGhostery(ses);
            if (typeof blocker.onBeforeRequest === 'function') {
              blocker.onBeforeRequest(details, callback);
              return;
            }
          }
        } catch {
          /* */
        }
        // Engine still building — drop the gate so further requests are not delayed.
        try {
          clearBootGate(ses);
        } catch {
          /* */
        }
        try {
          callback({});
        } catch {
          /* */
        }
      });
    });
    console.log('[adblock+] boot-gate installed (awaiting engine, max 1s)');
  } catch (err) {
    console.warn('[adblock+] boot gate', err.message || err);
  }
}

function noteFirstGuestRequest(url) {
  if (firstGuestRequestAt) return;
  firstGuestRequestAt = Date.now();
  firstGuestRequestUrl = String(url || '');
  console.log(
    `[adblock+] first guest request at t=${firstGuestRequestAt} readyAt=${engineReadyAt || 0}` +
      ` deltaMs=${engineReadyAt ? firstGuestRequestAt - engineReadyAt : 'n/a'} url=${firstGuestRequestUrl.slice(0, 120)}`,
  );
}

function getBootTiming() {
  return {
    engineReadyAt,
    firstGuestRequestAt,
    firstGuestRequestUrl,
    readyBeforeFirstRequest:
      engineReadyAt > 0 && firstGuestRequestAt > 0 ? engineReadyAt <= firstGuestRequestAt : null,
    deltaMs:
      engineReadyAt && firstGuestRequestAt ? firstGuestRequestAt - engineReadyAt : null,
  };
}

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const req = net.fetch(url);
    req
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
        resolve(await res.text());
      })
      .catch(reject);
  });
}

function pushBlocked(tabKey, url) {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = url;
  }
  const list = recentBlocked.get(tabKey) || [];
  list.unshift({ url, host, at: Date.now() });
  recentBlocked.set(tabKey, list.slice(0, 80));
  tabBlockedCount.set(tabKey, (tabBlockedCount.get(tabKey) || 0) + 1);
  bump();
}

function getRecentBlocked(tabKey) {
  if (tabKey && tabKey !== 'global') return recentBlocked.get(String(tabKey)) || [];
  // Aggregate all tabs for global view
  const all = [];
  for (const list of recentBlocked.values()) {
    for (const row of list) all.push(row);
  }
  return all.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 80);
}

function getTabBlockedCount(tabKey) {
  return tabBlockedCount.get(tabKey) || 0;
}

function resetTabBlockedCount(tabKey) {
  tabBlockedCount.delete(tabKey);
}

function clearRecentBlocked(tabKey) {
  if (tabKey) recentBlocked.delete(tabKey);
  else recentBlocked.clear();
}

function cryptoHash(s) {
  return require('node:crypto').createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
}

/** When true, Ghostery releases session.webRequest so chrome.webRequest extensions can own it. */
let extensionWebRequestPriority = false;
/** Name of the extension that owns network filtering while the priority is on. */
let extensionWebRequestOwner = '';

function ghosteryBlockingWanted() {
  if (extensionWebRequestPriority) return false;
  return Boolean(blocker && config.enabled && config.network);
}

/**
 * Suspend Ghostery network blocking while an enabled extension uses chrome.webRequest / DNR.
 * Cosmetic filters stay available via getPageScript / getCosmeticCss when engine is loaded.
 * @param {boolean} active
 */
/**
 * @param {boolean} active
 * @param {string} [ownerName] extension that took over network filtering (shown in UI)
 */
function setExtensionWebRequestPriority(active, ownerName) {
  const next = Boolean(active);
  extensionWebRequestOwner = next ? String(ownerName || '') : '';
  if (extensionWebRequestPriority === next) return getStatus();
  extensionWebRequestPriority = next;
  console.log('[adblock+] extension webRequest priority', next ? 'ON (Ghostery network off)' : 'OFF');
  syncBlockingOnSessions();
  return getStatus();
}

function applyBuiltinAllowlist() {
  if (!blocker) return;
  try {
    const { parseFilters } = require('@ghostery/adblocker');
    const { networkFilters, cosmeticFilters } = parseFilters(buildAllowlistRules().join('\n'));
    blocker.update({
      newNetworkFilters: networkFilters,
      removedNetworkFilters: appliedBuiltinNetwork,
      newCosmeticFilters: cosmeticFilters,
      removedCosmeticFilters: appliedBuiltinCosmetic,
    });
    appliedBuiltinNetwork = networkFilters;
    appliedBuiltinCosmetic = cosmeticFilters;
  } catch (err) {
    console.warn('[adblock+] builtin allowlist', err.message || err);
  }
}

function applyCustomRulesToBlocker() {
  clearMatchDecisions();
  if (!blocker) return;
  try {
    const { parseFilters } = require('@ghostery/adblocker');
    const { networkFilters, cosmeticFilters } = parseFilters(customRulesText());
    blocker.update({
      newNetworkFilters: networkFilters,
      newCosmeticFilters: cosmeticFilters,
      removedNetworkFilters: appliedCustomNetwork,
      removedCosmeticFilters: appliedCustomCosmetic,
    });
    appliedCustomNetwork = networkFilters;
    appliedCustomCosmetic = cosmeticFilters;
  } catch (err) {
    console.warn('[adblock+] custom rules update', err.message || err);
  }
  applyBuiltinAllowlist();
  appliedRulesKey = JSON.stringify(currentRulesSnapshot());
}

/**
 * Ghostery registers onHeadersReceived itself and disable() passes null, which used to
 * replace/remove privacy's third-party-cookie listener. Give it a hub facade instead.
 */
function ghosteryFacade(ses) {
  return require('./lib/web-request-hub.cjs').sessionFacade(ses, 'ghostery');
}

function disableGhostery(ses) {
  if (!blocker || !ses) return;
  if (!ghosteryOn.has(ses)) return;
  try {
    if (typeof blocker.disableBlockingInSession === 'function') {
      blocker.disableBlockingInSession(ghosteryFacade(ses));
    }
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (!/not enabled/i.test(msg)) {
      console.warn('[adblock+] disableBlockingInSession', e);
    }
  }
  ghosteryOn.delete(ses);
  unregisterDocumentStartPreload(ses);
}

function enableGhostery(ses) {
  if (!blocker || !ses) return;
  if (!ghosteryBlockingWanted()) {
    disableGhostery(ses);
    return;
  }
  if (ghosteryOn.has(ses)) return;
  const tryEnable = () => {
    installRequestGate(blocker);
    if (typeof blocker.disableBlockingInSession === 'function') {
      try {
        blocker.disableBlockingInSession(ghosteryFacade(ses));
      } catch {
        /* not previously enabled */
      }
    }
    // Free the single onBeforeRequest slot held by boot-gate (if any).
    clearBootGate(ses);
    dropStaleGhosteryPreloads(ses);
    blocker.enableBlockingInSession(ghosteryFacade(ses));
    if (!ses.__djxxrFirstReqHook) {
      ses.__djxxrFirstReqHook = true;
      try {
        require('./lib/web-request-hub.cjs').onCompleted(
          ses,
          'adblock-first-request',
          { urls: ['http://*/*', 'https://*/*'] },
          (details) => noteFirstGuestRequest(details.url),
        );
      } catch {
        /* */
      }
    }
    ghosteryOn.add(ses);
    registerDocumentStartPreload(ses);
  };
  try {
    tryEnable();
  } catch (e) {
    const msg = String(e.message || e);
    if (msg.includes('second handler')) {
      // Another listener still owns the slot — force-clear and retry once.
      try {
        ses.webRequest.onBeforeRequest(null);
        bootGateInstalled = false;
        ghosteryOn.delete(ses);
        tryEnable();
        return;
      } catch (e2) {
        console.warn('[adblock+] enableBlockingInSession retry', e2);
        return;
      }
    }
    console.warn('[adblock+] enableBlockingInSession', e);
  }
}

function syncBlockingOnSessions() {
  for (const ses of attached) {
    // Engine instance may have been replaced (cache → refresh) — force re-bind
    if (ghosteryOn.has(ses)) {
      try {
        disableGhostery(ses);
      } catch {
        ghosteryOn.delete(ses);
      }
    }
    if (ghosteryBlockingWanted()) enableGhostery(ses);
    else disableGhostery(ses);
  }
}

async function init(opts = {}) {
  if (typeof opts.updateLists === 'boolean') updateLists = opts.updateLists;
  // Warm engine.bin already resident — do not re-parse lists unless forced or stale.
  if (blocker && !opts.force && !listsNeedRefresh()) {
    return { ok: true, engine: 'ghostery', lists: activeListUrls().length, fromCache: true, skipped: true };
  }
  if (initPromise && !opts.force) {
    return initPromise;
  }
  initPromise = (async () => {
    try {
      const { ElectronBlocker } = require('@ghostery/adblocker-electron');
      const cachedFetch = async (url) => {
        fs.mkdirSync(cacheDir(), { recursive: true });
        const key = cryptoHash(url);
        const file = path.join(cacheDir(), `${key}.txt`);
        let meta = { at: 0 };
        try {
          meta = JSON.parse(fs.readFileSync(cacheMetaPath(), 'utf8'));
        } catch {
          /* */
        }
        const fresh = Date.now() - (meta.at || 0) < 24 * 60 * 60 * 1000;
        if (fresh && fs.existsSync(file)) {
          return new Response(fs.readFileSync(file, 'utf8'), { headers: { 'content-type': 'text/plain' } });
        }
        if (!updateLists && fs.existsSync(file)) {
          return new Response(fs.readFileSync(file, 'utf8'), { headers: { 'content-type': 'text/plain' } });
        }
        if (!updateLists) {
          throw new Error('List updates disabled and no cache');
        }
        const text = await fetchText(url);
        fs.writeFileSync(file, text, 'utf8');
        return new Response(text, { headers: { 'content-type': 'text/plain' } });
      };

      const next = await ElectronBlocker.fromLists(cachedFetch, activeListUrls(), {
        enableCompression: true,
      });
      blocker = next;
      // Fresh instance — re-wire gate
      blocker.__djxxrWired = false;
      blocker.__djxxrGate = false;
      wireBlockerEvents();
      fs.writeFileSync(
        cacheMetaPath(),
        JSON.stringify({ at: Date.now(), lists: activeListUrls() }),
        'utf8',
      );

      appliedCustomNetwork = [];
      appliedCustomCosmetic = [];
      appliedBuiltinNetwork = [];
      appliedBuiltinCosmetic = [];
      refreshCustom();
      applyCustomRulesToBlocker();
      // Serialize after rules are applied so the next boot can skip engine.update().
      saveEngineCache();

      lastInitError = null;
      markReady(false);
      syncBlockingOnSessions();
      return { ok: true, engine: 'ghostery', lists: activeListUrls().length, fromCache: false };
    } catch (err) {
      lastInitError = String(err.message || err);
      console.warn('[adblock+] ghostery init failed (cosmetic fallback only)', lastInitError);
      if (!blocker) {
        blocker = null;
        if (readyResolve) {
          readyResolve(false);
          readyResolve = null;
        }
      }
      appliedCustomNetwork = [];
      appliedCustomCosmetic = [];
      appliedBuiltinNetwork = [];
      appliedBuiltinCosmetic = [];
      return { ok: Boolean(blocker), error: lastInitError, engine: blocker ? 'ghostery' : 'fallback-cosmetic' };
    }
  })();
  return initPromise;
}

/**
 * Ghostery session blocking when ready. Single engine — no parallel network hook.
 * Cosmetics: Ghostery session preload when active; else webview-preload via getCosmeticCss.
 */
function attachToSession(ses) {
  attached.add(ses);
  if (!blocker) installBootGate(ses);
  if (blocker) enableGhostery(ses);
}

/**
 * @param {Partial<AdblockConfig> & { updateLists?: boolean, forceLists?: boolean }} next
 */
function setConfig(next) {
  clearMatchDecisions();
  if (next && typeof next.updateLists === 'boolean') updateLists = next.updateLists;
  let listsChanged = false;
  if (next && typeof next === 'object') {
    if (next.listsEnabled && typeof next.listsEnabled === 'object') {
      const prev = JSON.stringify(config.listsEnabled || {});
      config.listsEnabled = { ...config.listsEnabled, ...next.listsEnabled };
      listsChanged = prev !== JSON.stringify(config.listsEnabled);
    }
    const { listsEnabled: _le, updateLists: _ul, forceLists: _fl, ...rest } = next;
    config = { ...config, ...rest };
    if (Array.isArray(next.customRules)) refreshCustom();
    if (Array.isArray(next.exceptions) || Array.isArray(next.builtinDisabled) || next.level) {
      /* allowlist / level applied below */
    }
  }
  if (blocker) {
    if (
      Array.isArray(next?.customRules) ||
      Array.isArray(next?.exceptions) ||
      Array.isArray(next?.builtinDisabled)
    ) {
      // Renderer pushes the full config on every start; engine.update() costs ~250 ms,
      // so only re-apply when the allowlist / custom rules actually changed.
      if (JSON.stringify(currentRulesSnapshot()) !== appliedRulesKey) applyCustomRulesToBlocker();
    }
    syncBlockingOnSessions();
  }
  if (listsChanged || next?.forceLists) {
    void init({ force: true, updateLists: true });
  }
  return getStatus();
}

function getCosmeticCss() {
  if (blocker) return '';
  if (!config.enabled || !config.cosmetic) return '';
  return COSMETIC_CSS;
}

/**
 * @param {string} [pageUrl]
 */
function getPageScript(pageUrl) {
  if (!config.enabled || !config.cosmetic) return '';
  // Ghostery session cosmetics handle YT when engine is up — heavy scriptlet only as fallback.
  if (blocker) return '';
  if (!pageUrl) return '';
  try {
    const h = new URL(pageUrl).hostname.toLowerCase();
    if (
      h === 'youtube.com' ||
      h.endsWith('.youtube.com') ||
      h === 'youtu.be' ||
      h.endsWith('.youtu.be') ||
      h === 'youtube-nocookie.com' ||
      h.endsWith('.youtube-nocookie.com') ||
      h === 'm.youtube.com'
    ) {
      return YOUTUBE_PAGE_SCRIPT;
    }
  } catch {
    /* */
  }
  return '';
}

/**
 * @param {string} url
 * @param {string} [sourceUrl]
 */
function shouldBlock(url, sourceUrl) {
  if (!ghosteryBlockingWanted()) return false;
  if (!blocker) return false;
  if (isAllowlistedUrl(url)) return false;
  try {
    const { Request } = require('@ghostery/adblocker');
    let hostname = '';
    try {
      hostname = new URL(url).hostname;
    } catch {
      return false;
    }
    const src = sourceUrl || url;
    const request = Request.fromRawDetails({
      url,
      type: 'other',
      sourceUrl: src,
      sourceHostname: (() => {
        try {
          return new URL(src).hostname;
        } catch {
          return hostname;
        }
      })(),
    });
    const result = blocker.match(request);
    return shouldCancelMatch(request, result);
  } catch {
    return false;
  }
}

function getListsStatus() {
  let metaAt = 0;
  try {
    metaAt = Number(JSON.parse(fs.readFileSync(cacheMetaPath(), 'utf8')).at) || 0;
  } catch {
    /* */
  }
  const enabledMap = config.listsEnabled || {};
  return FILTER_LISTS.map((l) => {
    const key = cryptoHash(l.url);
    const file = path.join(cacheDir(), `${key}.txt`);
    let fileAt = 0;
    try {
      fileAt = fs.statSync(file).mtimeMs;
    } catch {
      /* */
    }
    return {
      id: l.id,
      name: l.name,
      url: l.url,
      enabled: enabledMap[l.id] !== false,
      updatedAt: fileAt || metaAt || null,
    };
  });
}

function getBuiltinExceptions() {
  const disabled = new Set((config.builtinDisabled || []).map(String));
  return BUILTIN_EXCEPTIONS.map((row) => ({
    id: row.id,
    pattern: row.pattern,
    pathPrefix: row.pathPrefix || null,
    enabled: !disabled.has(row.id),
    builtin: true,
  }));
}

function clearStats() {
  blockedCount = 0;
  blockedToday = 0;
  dayKey = new Date().toISOString().slice(0, 10);
  recentBlocked.clear();
  if (onBlocked) onBlocked(0);
  return getStatus();
}

function activeListUrls() {
  const enabledMap = config.listsEnabled || {};
  return FILTER_LISTS.filter((l) => enabledMap[l.id] !== false).map((l) => l.url);
}

function getStatus() {
  rollDay();
  return {
    ...config,
    blockedCount,
    blockedToday,
    ruleHosts: customHosts.size + (blocker ? activeListUrls().length : 0),
    engine: blocker ? 'ghostery' : 'fallback-cosmetic',
    updateLists,
    lastInitError,
    ready: Boolean(blocker),
    boot: getBootTiming(),
    lists: getListsStatus(),
    builtinExceptions: getBuiltinExceptions(),
    extensionWebRequestPriority,
    extensionWebRequestOwner,
    networkActive: ghosteryBlockingWanted(),
  };
}

function setBlockedListener(fn) {
  onBlocked = typeof fn === 'function' ? fn : null;
}

refreshCustom();

module.exports = {
  getDocumentStartCosmetics,
  init,
  loadCachedEngineSync,
  listsNeedRefresh,
  whenReady,
  isReady,
  installBootGate,
  attachToSession,
  setConfig,
  getStatus,
  getCosmeticCss,
  getPageScript,
  shouldBlock,
  setBlockedListener,
  bump,
  getRecentBlocked,
  getTabBlockedCount,
  resetTabBlockedCount,
  clearRecentBlocked,
  clearStats,
  getListsStatus,
  getBuiltinExceptions,
  getBootTiming,
  setExtensionWebRequestPriority,
  LIST_URLS,
  FILTER_LISTS,
  BUILTIN_EXCEPTIONS,
  COSMETIC_CSS,
};

