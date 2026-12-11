import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Clock, Globe, Search, Settings2, Star } from 'lucide-react';
import {
  fuzzyHighlight,
  fuzzyScore,
  getCommandTitle,
  getCommands,
  getRecentCommandIds,
  pushRecentCommand,
  type CommandContext,
  type CommandDef,
} from '../lib/commands';
import { EASE_SPRING } from '../lib/motionPresets';
import { requestSettingsSearch, settingsIndex } from '../lib/settingsJump';
import { useT } from '../i18n';
import { useStore, isTorTab, type Tab } from '../store';

type Result =
  | { kind: 'command'; cmd: CommandDef; score: number }
  | { kind: 'tab'; tab: Tab; score: number }
  | { kind: 'history'; title: string; url: string; score: number }
  | { kind: 'bookmark'; title: string; url: string; score: number }
  | { kind: 'setting'; label: string; section: string; score: number }
  | { kind: 'bang'; key: string; label: string; score: number }
  | { kind: 'search'; q: string; score: number };

type Props = {
  open: boolean;
  onClose: () => void;
  onNavigate: (url: string, opts?: { newTab?: boolean }) => void;
  onSwitchTab: (id: string) => void;
  onRunBang: (fill: string) => void;
};

/** How many rows each group may show (Raycast-like: short, scannable). */
const CAP: Record<Result['kind'], number> = {
  tab: 5,
  bookmark: 4,
  history: 5,
  setting: 4,
  command: 6,
  bang: 4,
  search: 1,
};

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function CommandPalette({ open, onClose, onNavigate, onSwitchTab, onRunBang }: Props) {
  const t = useT();
  const tabs = useStore((s) => s.tabs);
  const activeId = useStore((s) => s.activeId);
  const bangs = useStore((s) => s.bangs);
  const bookmarks = useStore((s) => s.bookmarks);
  const settings = useStore((s) => s.settings);
  const closedTabs = useStore((s) => s.closedTabs);
  const setSettingsTab = useStore((s) => s.setSettingsTab);
  const motionOff = Boolean(settings.perfReduceMotion || !settings.uiMotion);
  const active = tabs.find((x) => x.id === activeId);
  const tor = isTorTab(active);

  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const [hist, setHist] = useState<{ title: string; url: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setIdx(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const prefix = q.trim()[0];
  const body = ['>', '@', '#', '*', '!', '?', '/'].includes(prefix) ? q.trim().slice(1).trim() : q.trim();
  const mode =
    prefix === '>'
      ? 'commands'
      : prefix === '@'
        ? 'tabs'
        : prefix === '#'
          ? 'history'
          : prefix === '*'
            ? 'bookmarks'
            : prefix === '/'
              ? 'settings'
              : prefix === '!'
                ? 'bangs'
                : prefix === '?'
                  ? 'help'
                  : 'all';

  // History comes from the on-disk history API (never copied into the store).
  useEffect(() => {
    if (!open || tor || (mode !== 'all' && mode !== 'history')) {
      setHist([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(
      () => {
        void window.shell
          ?.historyList?.(body ? { q: body, limit: 20 } : { limit: 20 })
          .then((res) => {
            if (cancelled || !res?.items) return;
            const seen = new Set<string>();
            setHist(
              res.items
                .filter((i) => (seen.has(i.url) ? false : (seen.add(i.url), true)))
                .map((i) => ({ title: i.title || i.url, url: i.url })),
            );
          })
          .catch(() => {});
      },
      body ? 90 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, tor, mode, body]);

  const ctx: CommandContext = {
    tor,
    activeUrl: active?.url,
    closedCount: closedTabs.length,
    theme: settings.theme,
    searchEngine: settings.searchEngine,
    privacyPreset: settings.privacyPreset,
    sidebarVisible: settings.showSidebar,
  };

  const groups = useMemo(() => {
    const byKind: Record<Result['kind'], Result[]> = {
      tab: [],
      bookmark: [],
      history: [],
      setting: [],
      command: [],
      bang: [],
      search: [],
    };
    const query = body;
    const recent = getRecentCommandIds();
    const cmds = getCommands().filter((c) => !c.when || c.when(ctx));

    if (mode === 'help') {
      return [
        {
          label: t('chrome.cmdGroupHelp'),
          items: [
            {
              kind: 'command' as const,
              score: 1,
              cmd: {
                id: 'help',
                title: t('chrome.cmdHelp'),
                icon: Search,
                group: 'command' as const,
                run: () => {},
              },
            },
          ],
        },
      ];
    }

    if (mode === 'all' || mode === 'commands') {
      for (const cmd of cmds) {
        // Title first; keywords only help find it (small penalty so exact titles win).
        const kw = (cmd.keywords || []).join(' ');
        const byTitle = query ? fuzzyScore(query, getCommandTitle(cmd)) : -1;
        const byKw = query && kw ? fuzzyScore(query, kw) - 60 : -1;
        const score = query ? Math.max(byTitle, byKw >= 0 ? byKw : -1) : recent.includes(cmd.id) ? 100 - recent.indexOf(cmd.id) : mode === 'commands' ? 1 : -1;
        if (score >= 0) byKind.command.push({ kind: 'command', cmd, score });
      }
    }
    if ((mode === 'all' || mode === 'tabs') && (!tor || mode === 'tabs')) {
      const list = tor ? tabs.filter((x) => x.mode === 'tor') : tabs;
      for (const tab of list) {
        if (!query && mode === 'all' && tab.id === activeId) continue;
        const score = query
          ? fuzzyScore(query, `${tab.title} ${tab.url}`)
          : (tab.lastActiveAt ?? 0) / 1e13;
        if (score >= 0) byKind.tab.push({ kind: 'tab', tab, score });
      }
    }
    if (!tor && (mode === 'all' || mode === 'bookmarks')) {
      for (const b of bookmarks) {
        const score = query ? fuzzyScore(query, `${b.title} ${b.url}`) : mode === 'bookmarks' ? 1 : -1;
        if (score >= 0) byKind.bookmark.push({ kind: 'bookmark', title: b.title, url: b.url, score });
      }
    }
    if (!tor && (mode === 'all' || mode === 'history')) {
      hist.forEach((h, i) => {
        // The API already matched the query; keep its order, boost close fuzzy hits.
        const fz = query ? fuzzyScore(query, `${h.title} ${h.url}`) : 0;
        if (mode === 'all' && !query) return;
        byKind.history.push({ kind: 'history', ...h, score: Math.max(fz, 0) + (hist.length - i) });
      });
    }
    if (!tor && (mode === 'all' || mode === 'settings') && (query || mode === 'settings')) {
      for (const s of settingsIndex()) {
        const score = query ? fuzzyScore(query, s.label) : 1;
        if (score >= (mode === 'settings' ? 0 : 40)) byKind.setting.push({ kind: 'setting', ...s, score });
      }
    }
    if (!tor && (mode === 'all' || mode === 'bangs')) {
      for (const b of bangs) {
        const score = query ? fuzzyScore(query, `!${b.key} ${b.label}`) : prefix === '!' ? 1 : -1;
        if (score >= 0 && (mode === 'bangs' || query.length > 1)) {
          byKind.bang.push({ kind: 'bang', key: b.key, label: b.label, score });
        }
      }
    }
    if (query && (mode === 'all' || mode === 'commands') && !/^https?:/i.test(query)) {
      byKind.search.push({ kind: 'search', q: query, score: 0 });
    }

    const order: { kind: Result['kind']; label: string }[] =
      !query && mode === 'all'
        ? [
            { kind: 'command', label: t('chrome.cmdGroupRecent') },
            { kind: 'tab', label: t('chrome.cmdGroupTabs') },
          ]
        : [
            { kind: 'tab', label: t('chrome.cmdGroupTabs') },
            { kind: 'command', label: t('chrome.cmdGroupActions') },
            { kind: 'bookmark', label: t('chrome.cmdGroupBookmarks') },
            { kind: 'history', label: t('chrome.cmdGroupHistory') },
            { kind: 'setting', label: t('chrome.cmdGroupSettings') },
            { kind: 'bang', label: t('chrome.cmdGroupBangs') },
            { kind: 'search', label: t('chrome.cmdGroupSearch') },
          ];
    const single = mode !== 'all';
    return order
      .map(({ kind, label }) => {
        const items = byKind[kind].sort((a, b) => b.score - a.score);
        return { label, items: items.slice(0, single ? 30 : CAP[kind]) };
      })
      .filter((g) => g.items.length);
    // settings.uiLocale: titles come from i18n; recompute on language switch
  }, [body, mode, tor, tabs, activeId, hist, bookmarks, bangs, prefix, settings.uiLocale, settings.theme, closedTabs.length, t]);

  // Arrow keys follow the visual order (groups top to bottom).
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-row="${idx}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const run = (r: Result, newTab?: boolean) => {
    if (r.kind === 'command') {
      if (r.cmd.id === 'help') return;
      pushRecentCommand(r.cmd.id);
      void r.cmd.run({ ...ctx, openInNewTab: newTab });
    } else if (r.kind === 'tab') {
      onSwitchTab(r.tab.id);
    } else if (r.kind === 'history' || r.kind === 'bookmark') {
      onNavigate(r.url, { newTab });
    } else if (r.kind === 'setting') {
      requestSettingsSearch(r.label);
      setSettingsTab('general');
    } else if (r.kind === 'bang') {
      onRunBang(`!${r.key} `);
    } else if (r.kind === 'search') {
      onNavigate(r.q, { newTab });
    }
    onClose();
  };

  const groupStarts = (() => {
    const starts: number[] = [];
    let n = 0;
    for (const g of groups) {
      starts.push(n);
      n += g.items.length;
    }
    return starts;
  })();

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const n = flat.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (q) setQ('');
      else onClose();
    } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault();
      if (n) setIdx((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault();
      if (n) setIdx((i) => (i - 1 + n) % n);
    } else if (e.key === 'Tab' && groups.length > 1) {
      // Tab / Shift+Tab jump between groups.
      e.preventDefault();
      let cur = 0;
      groupStarts.forEach((s, gi) => {
        if (s <= idx) cur = gi;
      });
      const next = (cur + (e.shiftKey ? -1 : 1) + groups.length) % groups.length;
      setIdx(groupStarts[next]);
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      if (n) setIdx((i) => Math.max(0, Math.min(n - 1, i + (e.key === 'PageDown' ? 6 : -6))));
    } else if (e.key === 'Enter' && flat[idx]) {
      e.preventDefault();
      run(flat[idx], e.ctrlKey || e.metaKey);
    }
  };

  let rowNo = -1;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmdk"
          className="cmdk-root"
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: motionOff ? 0 : 0.12 }}
        >
          <motion.div
            className="cmdk-panel"
            role="dialog"
            aria-modal="true"
            aria-label={t('chrome.cmdPalettePlaceholder')}
            initial={motionOff ? false : { opacity: 0, scale: 0.98, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={motionOff ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: -4 }}
            transition={{ duration: motionOff ? 0 : 0.24, ease: EASE_SPRING }}
          >
            <div className="cmdk-input-row">
              <Search size={16} strokeWidth={1.75} aria-hidden />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('chrome.cmdPalettePlaceholder')}
                aria-activedescendant={flat[idx] ? `cmdk-row-${idx}` : undefined}
                aria-controls="cmdk-list"
                role="combobox"
                aria-expanded
                onKeyDown={onKeyDown}
              />
            </div>
            <div className="cmdk-list" id="cmdk-list" role="listbox" ref={listRef}>
              {!flat.length && <p className="cmdk-empty">{t('chrome.cmdPaletteEmpty')}</p>}
              {groups.map((g) => (
                <div key={g.label} className="cmdk-group" role="group" aria-label={g.label}>
                  <div className="cmdk-group-label">{g.label}</div>
                  {g.items.map((r) => {
                    rowNo += 1;
                    const i = rowNo;
                    const activeRow = i === idx;
                    const title =
                      r.kind === 'command'
                        ? getCommandTitle(r.cmd)
                        : r.kind === 'tab'
                          ? r.tab.title || hostOf(r.tab.url)
                          : r.kind === 'history' || r.kind === 'bookmark'
                            ? r.title
                            : r.kind === 'setting'
                              ? r.label
                              : r.kind === 'bang'
                                ? `!${r.key}`
                                : t('chrome.cmdSearchFor', { q: r.q });
                    const sub =
                      r.kind === 'tab'
                        ? hostOf(r.tab.url)
                        : r.kind === 'history' || r.kind === 'bookmark'
                          ? hostOf(r.url)
                          : r.kind === 'setting'
                            ? r.section
                            : r.kind === 'bang'
                              ? r.label
                              : '';
                    const kbd = r.kind === 'command' ? r.cmd.shortcut : undefined;
                    let icon: React.ReactNode;
                    if (r.kind === 'tab' && r.tab.favicon) {
                      icon = <img src={r.tab.favicon} alt="" width={16} height={16} />;
                    } else {
                      const Ico =
                        r.kind === 'command'
                          ? r.cmd.icon
                          : r.kind === 'bookmark'
                            ? Star
                            : r.kind === 'history'
                              ? Clock
                              : r.kind === 'setting'
                                ? Settings2
                                : r.kind === 'tab'
                                  ? Globe
                                  : Search;
                      icon = <Ico size={15} strokeWidth={1.75} />;
                    }
                    return (
                      <button
                        key={`${g.label}-${i}`}
                        id={`cmdk-row-${i}`}
                        data-row={i}
                        type="button"
                        role="option"
                        aria-selected={activeRow}
                        className={`cmdk-row ${activeRow ? 'active' : ''}`}
                        onMouseMove={() => !activeRow && setIdx(i)}
                        onClick={(e) => run(r, e.ctrlKey || e.metaKey)}
                      >
                        <span className="cmdk-ico" aria-hidden>
                          {icon}
                        </span>
                        <span className="cmdk-title">
                          {fuzzyHighlight(title, body).map((p, pi) =>
                            p.hit ? <mark key={pi}>{p.text}</mark> : <span key={pi}>{p.text}</span>,
                          )}
                        </span>
                        {sub ? <span className="cmdk-sub">{sub}</span> : null}
                        {kbd ? <kbd className="cmdk-kbd">{kbd}</kbd> : null}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
