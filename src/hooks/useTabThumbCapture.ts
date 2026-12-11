import { useEffect } from 'react';
import { useStore } from '../store';
import { captureTabThumb, dropTabThumb } from '../lib/tabThumbs';

/** One capture per tab at most this often. */
const THROTTLE_MS = 4000;
/** After switching to a tab, take one picture once it has had time to paint. */
const AFTER_SWITCH_MS = 1500;

/**
 * Lazy thumbnails for hover previews and Ctrl+Tab. A hidden webview cannot be captured,
 * so the active tab is snapshotted right before the user is likely to leave it: when the
 * pointer reaches the tab strip, when the window loses focus, and once shortly after a
 * switch. Sleeping tabs are never touched.
 */
export function useTabThumbCapture() {
  const activeId = useStore((s) => s.activeId);

  useEffect(() => {
    const last = new Map<string, number>();
    const captureActive = (force = false) => {
      const st = useStore.getState();
      const tab = st.tabs.find((t) => t.id === st.activeId);
      if (!tab || tab.discarded || st.view !== 'browser') return;
      const now = Date.now();
      if (!force && now - (last.get(tab.id) ?? 0) < THROTTLE_MS) return;
      last.set(tab.id, now);
      void captureTabThumb(tab.id, tab.url);
    };
    const onOver = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest?.('.tabs')) captureActive();
    };
    const onBlur = () => captureActive();
    document.addEventListener('pointerover', onOver, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerover', onOver, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const st = useStore.getState();
      const tab = st.tabs.find((x) => x.id === activeId);
      if (tab && !tab.discarded && st.activeId === activeId && st.view === 'browser') {
        void captureTabThumb(tab.id, tab.url);
      }
    }, AFTER_SWITCH_MS);
    return () => window.clearTimeout(t);
  }, [activeId]);

  // Forget thumbnails of closed tabs.
  useEffect(
    () =>
      useStore.subscribe((s, p) => {
        if (s.tabs === p.tabs) return;
        const alive = new Set(s.tabs.map((t) => t.id));
        for (const t of p.tabs) if (!alive.has(t.id)) dropTabThumb(t.id);
      }),
    [],
  );
}
