/**
 * Tab tear-off: drag a tab out of the strip and drop it → it moves to another Vio window
 * of the same type under the cursor, or opens in a new window of the right type
 * (normal / private with the same partition / Tor). Main decides; see register-tabs.cjs.
 */
import { useEffect } from 'react';
import { getWindowMode } from './windowBoot';
import { isTorTab, useStore, type Tab } from '../store';
import { uid } from '../store/uid';
import { keepGroupsContiguous } from '../store/tabGroupsSlice';

type NavChain = { urlChain: string[]; index: number };
type DetachedTab = Parameters<NonNullable<NonNullable<Window['shell']>['tabDetach']>>[0]['tab'];

function webviewFor(tabId: string): (HTMLElement & { getWebContentsId?: () => number }) | null {
  return document.querySelector(`webview[data-tab-id="${CSS.escape(tabId)}"]`);
}

function wcIdOf(tabId: string): number | null {
  try {
    const id = webviewFor(tabId)?.getWebContentsId?.();
    return typeof id === 'number' ? id : null;
  } catch {
    return null;
  }
}

/** True when the tab may be torn off (never the last tab of the window). */
export function canTearOff(tabId: string): boolean {
  const st = useStore.getState();
  return st.tabs.length > 1 && st.tabs.some((t) => t.id === tabId);
}

/** Hand the tab to main; on success it leaves this window (not added to the closed stack). */
export async function tearOffTab(tabId: string, screenX: number, screenY: number) {
  if (!canTearOff(tabId)) return;
  const tab = useStore.getState().tabs.find((t) => t.id === tabId);
  if (!tab || !window.shell?.tabDetach) return;
  let navHistory: NavChain | null = null;
  if (!isTorTab(tab) && !tab.discarded) {
    const id = wcIdOf(tab.id);
    if (id != null) {
      try {
        const nh = await window.shell.sessionNavHistory?.(id);
        if (nh?.urlChain && nh.urlChain.length > 1) {
          navHistory = { urlChain: nh.urlChain, index: nh.index ?? nh.urlChain.length - 1 };
        }
      } catch {
        /* history is optional */
      }
    }
  }
  const res = await window.shell.tabDetach({
    tab: {
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      navHistory,
      mode: tab.mode ?? 'normal',
    },
    screenX,
    screenY,
  });
  if (res?.ok && canTearOff(tabId)) {
    useStore.getState().closeTab(tabId, { skipClosedStack: true });
  }
}

/** Build a tab for this window from a detached-tab payload. */
export function tabFromDetached(d: DetachedTab): Tab {
  return {
    id: uid(),
    url: d.url,
    title: d.title || d.url,
    favicon: d.favicon,
    pinned: false,
    mode: getWindowMode() === 'private' ? 'private' : 'normal',
    lastActiveAt: Date.now(),
    discarded: false,
  };
}

/** Insert a received tab at the strip slot under `x` (content coordinates). */
function insertReceived(d: DetachedTab, x: number) {
  const st = useStore.getState();
  const tab = tabFromDetached(d);
  const els = [...document.querySelectorAll<HTMLElement>('.tabs .tab')];
  const ids = els.map((el) => el.dataset.tabId || '');
  let index = st.tabs.length;
  for (let i = 0; i < els.length; i++) {
    const r = els[i].getBoundingClientRect();
    if (x < r.left + r.width / 2) {
      const at = st.tabs.findIndex((t) => t.id === ids[i]);
      if (at >= 0) index = at;
      break;
    }
  }
  // Never between pinned tabs.
  const firstUnpinned = st.tabs.findIndex((t) => !t.pinned);
  if (firstUnpinned >= 0 && index < firstUnpinned) index = firstUnpinned;
  const next = [...st.tabs];
  next.splice(index, 0, tab);
  useStore.setState({ tabs: keepGroupsContiguous(next), view: 'browser' });
  useStore.getState().setActive(tab.id);
}

/** Accept tabs dropped onto this window from another Vio window. */
export function useTabReceive() {
  useEffect(
    () =>
      window.shell?.onTabReceive?.((p) => {
        if (!p.tab || typeof p.tab.url !== 'string') return;
        insertReceived(p.tab, Number(p.x) || 0);
      }),
    [],
  );
}
