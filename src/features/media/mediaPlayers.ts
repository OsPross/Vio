/**
 * Mini player state: which tabs play media and what they play.
 *
 * Detection is event driven (webview `media-started-playing` / `media-paused`, wired in
 * TabWebview). Metadata is read from the page with a short read-only probe
 * (navigator.mediaSession + the main <video>/<audio>), at most once a second and only
 * while a tab plays or the popover is open. Discarded tabs have no guest, so they are
 * never woken up.
 */

import { useSyncExternalStore } from 'react';
import { useStore } from '../../store';
import { execInTabGuest } from '../../lib/tabDiscard';

export type MediaAction = 'play' | 'pause' | 'previoustrack' | 'nexttrack' | 'seekto';

export type MediaInfo = {
  title: string;
  artist: string;
  art: string;
  paused: boolean;
  pos: number;
  dur: number;
  hasEl: boolean;
  actions: string[];
};

export type MediaEntry = {
  tabId: string;
  playing: boolean;
  /** Last time it started playing or was controlled (newest is shown on the rail). */
  lastActive: number;
  /** When it stopped playing (0 while playing). */
  stoppedAt: number;
  info: MediaInfo | null;
};

/** A paused player stays on the rail this long, so it can be resumed. */
const PAUSED_GRACE_MS = 60_000;
const TICK_MS = 1000;

/**
 * Shared page-side helpers. The action-handler recorder wraps
 * MediaSession.setActionHandler for the life of the page only (gone on navigation),
 * so the player can call the page's own previous / next / seek handlers.
 */
const PAGE_HELPERS = `
  const K = Symbol.for('vio.mediaHandlers');
  const ms = navigator.mediaSession;
  if (ms && !window[K]) {
    const map = new Map();
    Object.defineProperty(window, K, { value: map });
    const proto = Object.getPrototypeOf(ms);
    const orig = proto.setActionHandler;
    if (typeof orig === 'function') {
      proto.setActionHandler = function (a, h) {
        try { if (typeof h === 'function') map.set(a, h); else map.delete(a); } catch (e) {}
        return orig.call(this, a, h);
      };
    }
  }
  const pick = () => {
    const els = Array.from(document.querySelectorAll('video,audio'));
    return (
      els.find((e) => !e.paused && !e.ended && e.readyState > 1) ||
      els
        .filter((e) => e.currentSrc && isFinite(e.duration) && e.duration > 0)
        .sort((a, b) => b.duration - a.duration)[0] ||
      null
    );
  };
`;

const PROBE_JS = `(() => {
  try {
    ${PAGE_HELPERS}
    const el = pick();
    const md = ms && ms.metadata;
    let art = '';
    let best = -1;
    if (md && md.artwork) {
      for (const a of md.artwork) {
        const src = String((a && a.src) || '');
        if (!/^https:/i.test(src)) continue;
        const n = parseInt(String(a.sizes || '0'), 10) || 1;
        if (n > best) { best = n; art = src; }
      }
    }
    const state = ms ? ms.playbackState : 'none';
    return {
      title: String((md && md.title) || '').slice(0, 300),
      artist: String((md && md.artist) || '').slice(0, 200),
      art: art.slice(0, 2000),
      paused: el ? el.paused : state !== 'playing',
      pos: el && isFinite(el.currentTime) ? el.currentTime : 0,
      dur: el && isFinite(el.duration) ? el.duration : 0,
      hasEl: !!el,
      hasSession: !!md,
      actions: window[K] ? Array.from(window[K].keys()) : [],
    };
  } catch (e) {
    return null;
  }
})()`;

function controlJs(action: MediaAction, seekTime?: number): string {
  const a = JSON.stringify(action);
  const t = Number.isFinite(seekTime) ? Math.max(0, Number(seekTime)) : 0;
  return `(() => {
  try {
    ${PAGE_HELPERS}
    const A = ${a};
    const T = ${t};
    const h = window[K] && window[K].get(A);
    if (h) {
      h(A === 'seekto' ? { action: A, seekTime: T, fastSeek: false } : { action: A });
      return 'session';
    }
    const el = pick();
    if (!el) return '';
    if (A === 'play') { const p = el.play(); if (p && p.catch) p.catch(() => {}); return 'element'; }
    if (A === 'pause') { el.pause(); return 'element'; }
    if (A === 'seekto') { el.currentTime = T; return 'element'; }
    if (A === 'previoustrack') { el.currentTime = 0; return 'element'; }
    return '';
  } catch (e) {
    return '';
  }
})()`;
}

const entries = new Map<string, MediaEntry>();
const listeners = new Set<() => void>();
let snapshot: MediaEntry[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let popoverOpen = false;
let ticking = false;

function emit() {
  snapshot = [...entries.values()].sort(
    (a, b) => Number(b.playing) - Number(a.playing) || b.lastActive - a.lastActive,
  );
  for (const l of listeners) l();
  ensureTimer();
}

function ensureTimer() {
  const need = entries.size > 0;
  if (need && !timer) timer = setInterval(() => void tick(), TICK_MS);
  else if (!need && timer) {
    clearInterval(timer);
    timer = null;
  }
}

function parseInfo(raw: unknown): (MediaInfo & { hasSession: boolean }) | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    title: typeof r.title === 'string' ? r.title : '',
    artist: typeof r.artist === 'string' ? r.artist : '',
    art: typeof r.art === 'string' && /^https:/i.test(r.art) ? r.art : '',
    paused: r.paused !== false,
    pos: num(r.pos),
    dur: num(r.dur),
    hasEl: r.hasEl === true,
    hasSession: r.hasSession === true,
    actions: Array.isArray(r.actions)
      ? r.actions.filter((x): x is string => typeof x === 'string').slice(0, 12)
      : [],
  };
}

async function probe(tabId: string): Promise<void> {
  const tab = useStore.getState().tabs.find((t) => t.id === tabId);
  if (!tab || tab.discarded) {
    entries.delete(tabId);
    return;
  }
  const info = parseInfo(await execInTabGuest(tabId, PROBE_JS, false));
  const e = entries.get(tabId);
  if (!e) return;
  if (!info || (!info.hasEl && !info.hasSession)) {
    if (e.playing) {
      e.playing = false;
      e.stoppedAt = Date.now();
    }
    return;
  }
  const { hasSession: _s, ...rest } = info;
  e.info = rest;
  if (!rest.paused && !e.playing) {
    e.playing = true;
    e.stoppedAt = 0;
  } else if (rest.paused && e.playing) {
    e.playing = false;
    e.stoppedAt = Date.now();
  }
}

async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const now = Date.now();
    const tabs = useStore.getState().tabs;
    for (const e of [...entries.values()]) {
      const tab = tabs.find((t) => t.id === e.tabId);
      if (!tab || tab.discarded) {
        entries.delete(e.tabId);
        continue;
      }
      if (!e.playing && !popoverOpen && now - e.stoppedAt > PAUSED_GRACE_MS) {
        entries.delete(e.tabId);
        continue;
      }
      if (e.playing || popoverOpen) await probe(e.tabId);
    }
  } finally {
    ticking = false;
    emit();
  }
}

/** Called from TabWebview on `media-started-playing` / `media-paused`. */
export function noteTabMedia(tabId: string, playing: boolean): void {
  const now = Date.now();
  const e = entries.get(tabId);
  if (e) {
    e.playing = playing;
    e.stoppedAt = playing ? 0 : now;
    if (playing) e.lastActive = now;
  } else if (playing) {
    entries.set(tabId, { tabId, playing: true, lastActive: now, stoppedAt: 0, info: null });
  } else return;
  emit();
  void probe(tabId).then(emit);
}

export function setMediaPopoverOpen(open: boolean): void {
  popoverOpen = open;
  if (open) void tick();
}

export async function controlTabMedia(
  tabId: string,
  action: MediaAction,
  seekTime?: number,
): Promise<boolean> {
  const e = entries.get(tabId);
  const res = await execInTabGuest(tabId, controlJs(action, seekTime), true);
  if (e) {
    e.lastActive = Date.now();
    if (e.info && action === 'seekto' && Number.isFinite(seekTime)) e.info.pos = Number(seekTime);
    if (e.info && (action === 'play' || action === 'pause')) e.info.paused = action === 'pause';
    emit();
  }
  setTimeout(() => void probe(tabId).then(emit), 350);
  return res === 'session' || res === 'element';
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useMediaEntries(): MediaEntry[] {
  return useSyncExternalStore(subscribe, () => snapshot);
}
