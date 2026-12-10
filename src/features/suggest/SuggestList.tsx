import { useEffect, useState } from 'react';
import { Clock, Globe, Search, X } from 'lucide-react';
import { useT } from '../../i18n';
import { formatSuggestSubtitle, suggestDomainLabel } from '../../lib/url-display';
import { splitMatch, type SuggestItem, type SuggestRow } from './suggestModel';

/** Page favicon from the local cache (no third-party icon services). */
const faviconMemo = new Map<string, string | null>();

function hostKey(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function SuggestFavicon({ url, src }: { url?: string; src?: string }) {
  const key = url ? hostKey(url) : '';
  const [icon, setIcon] = useState<string | null>(src || (key ? faviconMemo.get(key) ?? null : null));
  useEffect(() => {
    if (src) {
      setIcon(src);
      return;
    }
    if (!url || !key) return;
    if (faviconMemo.has(key)) {
      setIcon(faviconMemo.get(key) ?? null);
      return;
    }
    let cancelled = false;
    void window.shell
      ?.faviconCacheGet?.(url)
      .then((v) => {
        const ok = typeof v === 'string' && v ? v : null;
        faviconMemo.set(key, ok);
        if (!cancelled) setIcon(ok);
      })
      .catch(() => faviconMemo.set(key, null));
    return () => {
      cancelled = true;
    };
  }, [url, key, src]);
  if (icon) {
    return (
      <img
        src={icon}
        alt=""
        width={16}
        height={16}
        onError={() => {
          if (key) faviconMemo.set(key, null);
          setIcon(null);
        }}
      />
    );
  }
  return <Globe size={15} strokeWidth={1.6} aria-hidden />;
}

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {splitMatch(text, query).map((p, i) =>
        p.match ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>,
      )}
    </>
  );
}

/** Page titles end on a whole word (never “Przewodnik po konfigu…”). */
function trimAtWord(text: string, max = 60): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  const head = space > max * 0.5 ? cut.slice(0, space) : cut;
  return `${head.replace(/[\s,.;:–—-]+$/, '')}…`;
}

function rowCopy(item: SuggestItem): { title: string; sub?: string } {
  if (item.kind === 'completion' || item.kind === 'query' || item.kind === 'remote' || item.kind === 'search') {
    return { title: item.title };
  }
  if (item.kind === 'bang') return { title: item.title, sub: item.subtitle || undefined };
  const domain = suggestDomainLabel(item.url);
  const raw = (item.title || '').trim();
  const looksUrl = !raw || /^https?:\/\//i.test(raw) || raw === item.url || raw === domain;
  const title = looksUrl ? domain || raw || item.url || '' : trimAtWord(raw);
  const sub = domain && domain !== title ? domain : formatSuggestSubtitle(item.subtitle, item.url);
  return { title, sub: sub && sub !== title ? sub : undefined };
}

/**
 * Shared suggestion list (omnibox + home search). One card, grouped by quiet dividers
 * (no headings): best match, open tabs, bookmarks, history, search suggestions.
 */
export function SuggestList({
  rows,
  active,
  query,
  completionSuffix,
  onHover,
  onPick,
  onRemove,
  className,
  id,
}: {
  rows: SuggestRow[];
  active: number;
  query: string;
  /** Typed-host autocomplete tail shown on the completion row. */
  completionSuffix?: string;
  onHover: (index: number) => void;
  onPick: (item: SuggestItem) => void;
  onRemove?: (item: SuggestItem) => void;
  className?: string;
  id?: string;
}) {
  const t = useT();
  return (
    <div className={`vsuggest ${className || ''}`} role="listbox" id={id}>
      {rows.map((row, i) => {
        const { item } = row;
        const copy = rowCopy(item);
        const isActive = i === active;
        const pageLike = Boolean(item.url) && item.kind !== 'completion';
        const icon = pageLike ? (
          <SuggestFavicon url={item.url} src={item.favicon} />
        ) : item.kind === 'completion' ? (
          <Globe size={15} strokeWidth={1.6} aria-hidden />
        ) : item.kind === 'query' ? (
          <Clock size={15} strokeWidth={1.6} aria-hidden />
        ) : (
          <Search size={15} strokeWidth={1.6} aria-hidden />
        );
        const sub =
          item.kind === 'tab' ? t('suggest.switchToTab') : item.kind === 'completion' ? undefined : copy.sub;
        const removable = Boolean(onRemove) && (item.kind === 'history' || item.kind === 'query');
        return (
          <div
            key={`${item.kind}-${item.id || item.tabId || item.url || item.title}-${i}`}
            role="option"
            aria-selected={isActive}
            className={`vsuggest-row${isActive ? ' active' : ''}${row.divider ? ' divided' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => onHover(i)}
            onClick={() => onPick(item)}
          >
            <span className="vsuggest-ico">{icon}</span>
            <span className="vsuggest-copy">
              <span className="vsuggest-title">
                {item.kind === 'completion' && completionSuffix ? (
                  <>
                    <mark>{query}</mark>
                    <span>{completionSuffix}</span>
                  </>
                ) : (
                  <Highlighted text={copy.title} query={query} />
                )}
              </span>
              {sub ? <span className="vsuggest-sub">{sub}</span> : null}
            </span>
            {removable ? (
              <button
                type="button"
                className="vsuggest-x"
                aria-label={t('suggest.remove')}
                title={t('suggest.remove')}
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove?.(item);
                }}
              >
                <X size={12} strokeWidth={2} />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
