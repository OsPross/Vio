import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  SEARCH_ENGINES,
  engineLabel,
  normalizeInput,
  searchHome,
  useStore,
  type SearchEngine,
} from '../store';
import { isSkippableSuggestUrl } from '../lib/url-display';
import { Select, type SelectGroup } from '../components/ui/Select';
import { useT } from '../i18n';
import { SuggestFavicon, SuggestList } from '../features/suggest/SuggestList';
import {
  buildSuggestRows,
  itemDisplay,
  type SuggestItem,
  type SuggestRow,
} from '../features/suggest/suggestModel';
import { useSuggestions } from '../features/suggest/useSuggestions';

/** Home engine picker order — standard web engines first, then Tor / custom. */
const ENGINE_GROUP_IDS: { labelKey: string; ids: SearchEngine[] }[] = [
  {
    labelKey: 'widgets.ui.enginesWeb',
    ids: [
      'brave',
      'google',
      'bing',
      'ddg',
      'startpage',
      'qwant',
      'ecosia',
      'swisscows',
      'yandex',
    ],
  },
  { labelKey: 'widgets.ui.enginesTor', ids: ['ahmia', 'onionland'] },
  { labelKey: 'widgets.ui.enginesCustom', ids: ['searx', 'custom'] },
];

function EngineIconSelect({
  value,
  onChange,
  reduced,
}: {
  value: SearchEngine;
  onChange: (v: SearchEngine) => void;
  reduced: boolean;
}) {
  const t = useT();
  const settings = useStore((s) => s.settings);

  const groups = useMemo((): SelectGroup[] => {
    const byId = new Map(SEARCH_ENGINES.map((e) => [e.id, e]));
    return ENGINE_GROUP_IDS.map((g) => ({
      label: t(g.labelKey),
      options: g.ids
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((e) => {
          const url = searchHome({ ...settings, searchEngine: e!.id });
          return {
            value: e!.id,
            label: e!.label.replace(/\s*\(.*\)\s*$/, '').replace(/\s*%s.*/, ''),
            icon: (
              <span className="ui-select-engine-ico">
                <SuggestFavicon url={url} />
              </span>
            ),
          };
        }),
    }));
  }, [settings, t]);

  return (
    <Select
      className="home-engine-select"
      value={value}
      groups={groups}
      onChange={(id) => onChange(id as SearchEngine)}
      aria-label={t('widgets.ui.engineAria', { name: engineLabel(value) })}
      reduced={reduced}
      menuMinWidth={220}
      trigger={
        <span className="home-engine-ico">
          <SuggestFavicon url={searchHome({ ...settings, searchEngine: value })} />
        </span>
      }
    />
  );
}

const MAX_HOME_SUGGEST = 7;

/** Suggestions open right under the field as one card with it (portal: widgets clip). */
function SuggestCard({
  anchorEl,
  rows,
  active,
  query,
  reduced,
  onHover,
  onPick,
  onRemove,
}: {
  anchorEl: HTMLElement | null;
  rows: SuggestRow[];
  active: number;
  query: string;
  reduced: boolean;
  onHover: (i: number) => void;
  onPick: (item: SuggestItem) => void;
  onRemove: (item: SuggestItem) => void;
}) {
  const [box, setBox] = useState<{ left: number; top: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!anchorEl) return;
    const update = () => {
      const r = anchorEl.getBoundingClientRect();
      setBox({ left: r.left, top: r.bottom, width: r.width });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(anchorEl);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchorEl]);

  if (!box) return null;
  return createPortal(
    <AnimatePresence>
      {rows.length > 0 && (
        <motion.div
          key="home-suggest"
          className="home-suggest-card"
          style={{
            position: 'fixed',
            left: box.left,
            top: box.top,
            width: box.width,
            maxHeight: Math.max(160, window.innerHeight - box.top - 16),
          }}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -6, scaleY: 0.96 }}
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scaleY: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4, scaleY: 0.98 }}
          transition={
            reduced ? { duration: 0.1 } : { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }
          }
        >
          <SuggestList
            rows={rows}
            active={active}
            query={query}
            onHover={onHover}
            onPick={onPick}
            onRemove={onRemove}
          />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function SearchWidget({
  onGo,
  reduced,
  size = 'L',
  inert = false,
}: {
  onGo: (url: string, query?: string) => void;
  reduced: boolean;
  size?: 'S' | 'M' | 'L';
  /** Personalize live preview or home edit mode — no focus, suggestions, or history */
  inert?: boolean;
}) {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const bangs = useStore((s) => s.bangs);
  const patchSettings = useStore((s) => s.patchSettings);

  const [q, setQ] = useState('');
  /** Text typed before arrowing through the list (restored on Esc / ArrowUp past top). */
  const typedRef = useRef('');
  const [active, setActive] = useState(-1);
  const [focused, setFocused] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [inPreviewDom, setInPreviewDom] = useState(false);

  useLayoutEffect(() => {
    setInPreviewDom(!!formRef.current?.closest('.home-preview-virtual'));
  }, []);

  const inPreview = inert || inPreviewDom;
  const typed = active >= 0 ? typedRef.current : q;
  const { completion, items, remote, remove } = useSuggestions(typed, {
    enabled: !inPreview && focused,
  });

  const rows = useMemo(() => {
    if (inPreview) return [];
    const fill = completion?.fill;
    const best: SuggestItem | null =
      fill && typed.trim() && !/\s/.test(typed.trim())
        ? { kind: 'completion', title: fill, fill, url: `https://${fill}` }
        : null;
    return buildSuggestRows({
      best,
      items,
      remote,
      max: MAX_HOME_SUGGEST,
      skip: isSkippableSuggestUrl,
    });
  }, [inPreview, completion, items, remote, typed]);

  const showSuggest = !inPreview && focused && rows.length > 0;
  const placeholder = t('home.searchPlaceholder');

  const run = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const url = normalizeInput(text, settings, bangs);
    onGo(url, /^https?:/i.test(text) ? undefined : text);
  };

  const pick = (item: SuggestItem) => {
    setActive(-1);
    if (item.kind === 'tab' && item.tabId) {
      const st = useStore.getState();
      st.setActive(item.tabId);
      st.setView('browser');
      return;
    }
    if (item.kind === 'bang' && item.fill) {
      setQ(item.fill);
      typedRef.current = item.fill;
      return;
    }
    if (item.url) {
      onGo(item.url);
      return;
    }
    run(item.fill || item.title);
  };

  const moveTo = (next: number) => {
    if (active < 0) typedRef.current = q;
    setActive(next);
    if (next < 0) setQ(typedRef.current);
    else {
      const item = rows[next]?.item;
      if (item) setQ(itemDisplay(item));
    }
  };

  return (
    <form
      ref={formRef}
      className={`home-search hw-search hw-size-${size} ${focused ? 'is-focus' : ''}${showSuggest ? ' is-open' : ''}`}
      style={{ width: '100%', minWidth: 'min(540px, 90vw)', maxWidth: '100%', boxSizing: 'border-box' }}
      onSubmit={(e) => {
        e.preventDefault();
        const item = active >= 0 ? rows[active]?.item : null;
        if (item) pick(item);
        else run(q);
      }}
    >
      <div className="home-search-inner" ref={innerRef}>
        {settings.homeShowEngine !== false && (
          <EngineIconSelect
            value={settings.searchEngine}
            reduced={reduced}
            onChange={(searchEngine) => patchSettings({ searchEngine })}
          />
        )}
        <input
          autoFocus={!inPreview}
          tabIndex={inPreview ? -1 : undefined}
          readOnly={inPreview}
          value={q}
          onChange={(e) => {
            if (inPreview) return;
            setQ(e.target.value);
            typedRef.current = e.target.value;
            setActive(-1);
          }}
          onFocus={() => {
            if (!inPreview) setFocused(true);
          }}
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          onKeyDown={(e) => {
            if (inPreview) return;
            if (e.key === 'ArrowDown' && rows.length) {
              e.preventDefault();
              moveTo(Math.min(rows.length - 1, active + 1));
            } else if (e.key === 'ArrowUp' && rows.length) {
              e.preventDefault();
              moveTo(Math.max(-1, active - 1));
            } else if (e.key === 'Tab' && !e.shiftKey && rows.length) {
              // Tab completes the field with the highlighted (or best) suggestion.
              const item = rows[Math.max(0, active)]?.item;
              const text = item ? itemDisplay(item) : '';
              if (text && text !== q) {
                e.preventDefault();
                setQ(text);
                typedRef.current = text;
                setActive(-1);
              }
            } else if (e.key === 'Escape') {
              e.preventDefault();
              if (active >= 0) {
                setActive(-1);
                setQ(typedRef.current);
              } else if (q) {
                setQ('');
                typedRef.current = '';
              } else {
                (e.target as HTMLInputElement).blur();
              }
            }
          }}
          role="combobox"
          aria-expanded={showSuggest}
          aria-autocomplete="list"
          placeholder={placeholder}
          spellCheck={false}
        />
      </div>

      {!inPreview && (
        <SuggestCard
          anchorEl={innerRef.current}
          rows={showSuggest ? rows : []}
          active={active}
          query={typed}
          reduced={reduced}
          onHover={(i) => setActive(i)}
          onPick={pick}
          onRemove={(item) => void remove(item)}
        />
      )}
    </form>
  );
}
