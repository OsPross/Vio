import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store';
import type { SuggestItem } from './suggestModel';

/** Local results requested from main (it ranks and trims per kind). */
const LOCAL_LIMIT = 12;
const LOCAL_DEBOUNCE_MS = 50;
/** Network suggestions are debounced so fast typing never waits on the engine. */
const REMOTE_DEBOUNCE_MS = 250;

type Group = { label: string; items: SuggestItem[] };

/**
 * One data source for the omnibox and the home search field: history, bookmarks, open
 * tabs, shortcuts, bangs and query history from main, plus search-engine suggestions.
 */
export function useSuggestions(query: string, opts: { enabled: boolean }) {
  const { enabled } = opts;
  const tabs = useStore((s) => s.tabs);
  const bookmarks = useStore((s) => s.bookmarks);
  const shortcuts = useStore((s) => s.shortcuts);
  const bangs = useStore((s) => s.bangs);
  const suggestHistory = useStore((s) => s.settings.suggestHistory);
  const suggestBangs = useStore((s) => s.settings.suggestBangs);
  const remoteAllowed = useStore(
    (s) => Boolean(s.settings.privacySearchSuggest && s.settings.privacyAllowAppNetwork),
  );

  const [completion, setCompletion] = useState<{ host: string; fill: string } | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [remote, setRemote] = useState<SuggestItem[]>([]);
  const reqId = useRef(0);

  const openTabs = useMemo(
    () =>
      tabs
        .filter((t) => t.mode !== 'tor')
        .map((t) => ({ id: t.id, title: t.title || t.url, url: t.url })),
    [tabs],
  );
  const tabFavicons = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of tabs) if (t.favicon) m.set(t.id, t.favicon);
    return m;
  }, [tabs]);
  const bookmarksPayload = useMemo(
    () => bookmarks.slice(0, 200).map((b) => ({ title: b.title, url: b.url })),
    [bookmarks],
  );
  const shortcutsPayload = useMemo(
    () => shortcuts.map((s) => ({ id: s.id, label: s.label, url: s.url })),
    [shortcuts],
  );
  const bangsPayload = useMemo(() => bangs.map((b) => ({ key: b.key, label: b.label })), [bangs]);

  useEffect(() => {
    if (!enabled) {
      setCompletion(null);
      setGroups([]);
      return;
    }
    const id = ++reqId.current;
    const timer = setTimeout(() => {
      void window.shell
        ?.historySuggest?.(query, {
          openTabs,
          shortcuts: shortcutsPayload,
          bangs: bangsPayload,
          bookmarks: bookmarksPayload,
          suggestHistory,
          suggestBangs,
          limit: LOCAL_LIMIT,
          tor: false,
        })
        .then((res) => {
          if (id !== reqId.current) return;
          setCompletion(res?.completion || null);
          setGroups(Array.isArray(res?.groups) ? (res.groups as Group[]) : []);
        })
        .catch(() => {
          if (id !== reqId.current) return;
          setCompletion(null);
          setGroups([]);
        });
    }, LOCAL_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    query,
    enabled,
    openTabs,
    shortcutsPayload,
    bangsPayload,
    bookmarksPayload,
    suggestHistory,
    suggestBangs,
  ]);

  useEffect(() => {
    const t = query.trim();
    if (
      !enabled ||
      !remoteAllowed ||
      t.length < 2 ||
      t.startsWith('!') ||
      /^https?:/i.test(t) ||
      t.startsWith('about:')
    ) {
      setRemote([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void window.shell
        ?.searchSuggest?.(t)
        .then((list) => {
          if (cancelled || !Array.isArray(list)) return;
          setRemote(
            list
              .filter((s) => String(s).toLowerCase() !== t.toLowerCase())
              .slice(0, 4)
              .map((s) => ({ kind: 'remote', title: String(s), fill: String(s) })),
          );
        })
        .catch(() => {
          if (!cancelled) setRemote([]);
        });
    }, REMOTE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, enabled, remoteAllowed]);

  const items = useMemo(() => {
    const out: SuggestItem[] = [];
    for (const g of groups) {
      for (const it of g.items || []) {
        out.push(it.kind === 'tab' && it.tabId ? { ...it, favicon: tabFavicons.get(it.tabId) } : it);
      }
    }
    return out;
  }, [groups, tabFavicons]);

  const remove = useCallback(async (item: SuggestItem) => {
    if (item.kind === 'history' && item.id) {
      await window.shell?.historyDelete?.(item.id);
      setGroups((gs) =>
        gs.map((g) => ({ ...g, items: g.items.filter((x) => x.id !== item.id) })),
      );
    } else if (item.kind === 'query' && item.title) {
      await window.shell?.historyRemoveQuery?.(item.title);
      setGroups((gs) =>
        gs.map((g) => ({
          ...g,
          items: g.items.filter((x) => !(x.kind === 'query' && x.title === item.title)),
        })),
      );
    }
  }, []);

  return { completion, items, remote, remove };
}
