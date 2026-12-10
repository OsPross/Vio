/**
 * Tab thumbnails for hover previews and the Ctrl+Tab switcher.
 * Captured lazily when the user leaves a tab (never for sleeping tabs), kept only in
 * memory, small JPEGs, oldest dropped past LIMIT.
 */
import { useSyncExternalStore } from 'react';

const LIMIT = 24;
type Thumb = { url: string; src: string; at: number };
const thumbs = new Map<string, Thumb>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version++;
  for (const l of listeners) l();
}

export function getTabThumb(tabId: string, url?: string): string | null {
  const t = thumbs.get(tabId);
  if (!t) return null;
  if (url && t.url !== url) return null;
  return t.src;
}

export function dropTabThumb(tabId: string) {
  if (thumbs.delete(tabId)) emit();
}

function webviewFor(tabId: string): (HTMLElement & { getWebContentsId?: () => number }) | null {
  return document.querySelector(`webview[data-tab-id="${CSS.escape(tabId)}"]`);
}

/** Capture the tab's page now (best effort). Never wakes a sleeping tab. */
export async function captureTabThumb(tabId: string, url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  const wv = webviewFor(tabId);
  let id: number | undefined;
  try {
    id = wv?.getWebContentsId?.();
  } catch {
    id = undefined;
  }
  if (!id) return;
  const src = await window.shell?.tabCapture?.(id).catch(() => null);
  if (!src) return;
  thumbs.delete(tabId);
  thumbs.set(tabId, { url, src, at: Date.now() });
  while (thumbs.size > LIMIT) {
    const oldest = thumbs.keys().next().value;
    if (oldest === undefined) break;
    thumbs.delete(oldest);
  }
  emit();
}

/** Re-render when thumbnails change. */
export function useTabThumbsVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
}
