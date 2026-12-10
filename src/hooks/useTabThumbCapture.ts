import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { captureTabThumb, dropTabThumb } from '../lib/tabThumbs';

/**
 * Lazily snapshot a tab when the user leaves it (and the current one when the window
 * loses focus), so hover previews and Ctrl+Tab have a picture. Sleeping tabs are skipped.
 */
export function useTabThumbCapture() {
  const activeId = useStore((s) => s.activeId);
  const prev = useRef<string | null>(null);

  useEffect(() => {
    const before = prev.current;
    prev.current = activeId;
    if (!before || before === activeId) return;
    const tab = useStore.getState().tabs.find((t) => t.id === before);
    if (!tab || tab.discarded) return;
    void captureTabThumb(tab.id, tab.url);
  }, [activeId]);

  // Fresh picture of the active tab for Ctrl+Tab (taken just before switching away).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.key === 'Tab')) return;
      const st = useStore.getState();
      const tab = st.tabs.find((t) => t.id === st.activeId);
      if (tab && !tab.discarded) void captureTabThumb(tab.id, tab.url);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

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
