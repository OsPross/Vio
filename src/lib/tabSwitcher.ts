/**
 * Ctrl+Tab switcher state (outside Zustand: it is transient UI).
 * Hold Ctrl and press Tab to step through recently used tabs, release Ctrl to switch,
 * Esc to cancel. Order: most recently used first.
 */
import { useSyncExternalStore } from 'react';
import { useStore } from '../store';
import { captureTabThumb } from './tabThumbs';

export type TabSwitcherState = { open: boolean; order: string[]; index: number };

let state: TabSwitcherState = { open: false, order: [], index: 0 };
const listeners = new Set<() => void>();

function setState(next: TabSwitcherState) {
  state = next;
  for (const l of listeners) l();
}

export function mruTabIds(): string[] {
  const st = useStore.getState();
  const rest = st.tabs
    .filter((t) => t.id !== st.activeId)
    .sort((a, b) => (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0))
    .map((t) => t.id);
  return st.tabs.some((t) => t.id === st.activeId) ? [st.activeId, ...rest] : rest;
}

export function advanceTabSwitcher(dir: 1 | -1) {
  if (!state.open) {
    const order = mruTabIds();
    if (order.length < 2) return;
    // Fresh picture of the tab we are leaving (best effort, async).
    const st = useStore.getState();
    const cur = st.tabs.find((t) => t.id === st.activeId);
    if (cur && !cur.discarded) void captureTabThumb(cur.id, cur.url);
    setState({ open: true, order, index: dir === 1 ? 1 : order.length - 1 });
    return;
  }
  const n = state.order.length;
  setState({ ...state, index: (state.index + dir + n) % n });
}

export function selectTabSwitcher(index: number) {
  if (!state.open) return;
  setState({ ...state, index });
}

/** Switch to the highlighted tab and close. */
export function commitTabSwitcher(index = state.index) {
  if (!state.open) return;
  const id = state.order[index];
  setState({ open: false, order: [], index: 0 });
  if (id && useStore.getState().tabs.some((t) => t.id === id)) useStore.getState().setActive(id);
}

export function cancelTabSwitcher() {
  if (state.open) setState({ open: false, order: [], index: 0 });
}

export function getTabSwitcherState(): TabSwitcherState {
  return state;
}

export function useTabSwitcher(): TabSwitcherState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}
