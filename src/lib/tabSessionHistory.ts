/**
 * In-memory per-tab back/forward chain (includes about:*).
 * Not browsing history — session chrome only; never persisted to disk/Zustand visits.
 */

/**
 * `ok[i]` = the webview committed stack[i] (did-navigate). Entries recorded only from
 * the tab URL (navigation intent) that never committed are redirect hops.
 */
type SessionEntry = { stack: string[]; index: number; ok: boolean[] };

const byTab = new Map<string, SessionEntry>();

function entry(tabId: string): SessionEntry {
  let e = byTab.get(tabId);
  if (!e) {
    e = { stack: [], index: -1, ok: [] };
    byTab.set(tabId, e);
  }
  return e;
}

/**
 * Record a navigation to `url` (new entry or sync after webview back/forward).
 * `committed` = reported by the webview after the navigation committed.
 */
export function recordTabSessionUrl(tabId: string, url: string, committed = false): void {
  if (!tabId || !url) return;
  const e = entry(tabId);
  if (e.index >= 0 && e.stack[e.index] === url) {
    if (committed) e.ok[e.index] = true;
    return;
  }
  if (e.index > 0 && e.stack[e.index - 1] === url) {
    e.index -= 1;
    if (committed) e.ok[e.index] = true;
    return;
  }
  if (e.index >= 0 && e.index < e.stack.length - 1 && e.stack[e.index + 1] === url) {
    e.index += 1;
    if (committed) e.ok[e.index] = true;
    return;
  }
  e.stack = e.stack.slice(0, e.index + 1);
  e.ok = e.ok.slice(0, e.index + 1);
  e.stack.push(url);
  e.ok.push(committed);
  e.index = e.stack.length - 1;
}

export function tabSessionCanBack(tabId: string): boolean {
  const e = byTab.get(tabId);
  return !!e && e.index > 0;
}

export function tabSessionCanForward(tabId: string): boolean {
  const e = byTab.get(tabId);
  return !!e && e.index >= 0 && e.index < e.stack.length - 1;
}

export function tabSessionPeekBack(tabId: string): string | null {
  const e = byTab.get(tabId);
  if (!e || e.index <= 0) return null;
  return e.stack[e.index - 1] ?? null;
}

export function tabSessionPeekForward(tabId: string): string | null {
  const e = byTab.get(tabId);
  if (!e || e.index < 0 || e.index >= e.stack.length - 1) return null;
  return e.stack[e.index + 1] ?? null;
}

export function tabSessionBack(tabId: string): string | null {
  const e = byTab.get(tabId);
  if (!e || e.index <= 0) return null;
  e.index -= 1;
  return e.stack[e.index] ?? null;
}

/**
 * Back when the webview itself has nothing to go back to (redirect hop after an about:*
 * page, webview recreated after sleep). Skips entries that never committed — stepping
 * onto a redirect hop (x.com → www.x.com) just redirects forward again. Lands on the
 * closest earlier committed or internal (`isInternal`) entry, else the previous one.
 */
export function tabSessionBackTo(
  tabId: string,
  isInternal: (url: string) => boolean,
): string | null {
  const e = byTab.get(tabId);
  if (!e || e.index <= 0) return null;
  let target = e.index - 1;
  for (let i = e.index - 1; i >= 0; i -= 1) {
    if (e.ok[i] || isInternal(e.stack[i])) {
      target = i;
      break;
    }
  }
  e.index = target;
  return e.stack[target] ?? null;
}

export function tabSessionForward(tabId: string): string | null {
  const e = byTab.get(tabId);
  if (!e || e.index < 0 || e.index >= e.stack.length - 1) return null;
  e.index += 1;
  return e.stack[e.index] ?? null;
}

export function dropTabSessionHistory(tabId: string): void {
  byTab.delete(tabId);
}

export function pruneTabSessionHistory(liveIds: Iterable<string>): void {
  const keep = new Set(liveIds);
  for (const id of byTab.keys()) {
    if (!keep.has(id)) byTab.delete(id);
  }
}

/** Snapshot for archive persistence (clone; empty → null). */
export function exportTabSessionHistory(
  tabId: string,
): { stack: string[]; index: number } | null {
  const e = byTab.get(tabId);
  if (!e || e.stack.length === 0 || e.index < 0) return null;
  return { stack: e.stack.slice(), index: e.index };
}

/** Restore archive session onto a (possibly new) tab id. */
export function importTabSessionHistory(
  tabId: string,
  session: { stack: string[]; index: number } | null | undefined,
): void {
  if (!tabId) return;
  if (!session || !Array.isArray(session.stack) || session.stack.length === 0) {
    byTab.delete(tabId);
    return;
  }
  const stack = session.stack.map(String).filter(Boolean);
  if (!stack.length) {
    byTab.delete(tabId);
    return;
  }
  const index = Math.max(0, Math.min(stack.length - 1, Number(session.index) || 0));
  byTab.set(tabId, { stack, index, ok: stack.map(() => true) });
}
