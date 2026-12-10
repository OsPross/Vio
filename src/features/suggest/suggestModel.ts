/**
 * Shared suggestion model for the omnibox and the home search field.
 * Order: best match → open tabs → bookmarks → history → search (queries, bangs, engine).
 */

export type SuggestItem = {
  kind: string;
  title: string;
  subtitle?: string;
  url?: string;
  fill?: string;
  id?: string;
  tabId?: string;
  favicon?: string;
  score?: number;
};

export type SuggestSection = 'top' | 'tabs' | 'bookmarks' | 'history' | 'search';

export type SuggestRow = {
  item: SuggestItem;
  section: SuggestSection;
  /** First row of a section that follows another section (draws a quiet divider). */
  divider: boolean;
};

const SECTION_ORDER: SuggestSection[] = ['top', 'tabs', 'bookmarks', 'history', 'search'];

export function sectionOf(kind: string): SuggestSection {
  switch (kind) {
    case 'completion':
      return 'top';
    case 'tab':
      return 'tabs';
    case 'bookmark':
      return 'bookmarks';
    case 'history':
    case 'shortcut':
      return 'history';
    default:
      return 'search';
  }
}

/** Same page, same row: drop #fragment, utm_* tracking and the trailing slash. */
export function normalizeSuggestUrl(url: string): string {
  const raw = url.trim();
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(k)) u.searchParams.delete(k);
    }
    const search = u.searchParams.toString();
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.host.toLowerCase()}${path}${search ? `?${search}` : ''}`;
  } catch {
    return raw.replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
  }
}

function keyOf(item: SuggestItem): string {
  if (item.url) return `u:${normalizeSuggestUrl(item.url)}`;
  return `t:${(item.fill || item.title || '').trim().toLowerCase()}`;
}

/**
 * @param best    completion row (typed-host autocomplete) if any
 * @param items   local results (history, bookmarks, tabs, shortcuts, queries, bangs)
 * @param remote  search-engine suggestions
 * @param skip    URLs never worth suggesting (about:, data:, …)
 */
export function buildSuggestRows({
  best,
  items,
  remote,
  max,
  skip,
}: {
  best?: SuggestItem | null;
  items: SuggestItem[];
  remote: SuggestItem[];
  max: number;
  skip?: (url?: string) => boolean;
}): SuggestRow[] {
  const seen = new Set<string>();
  const pool: SuggestItem[] = [];
  for (const it of [...items, ...remote]) {
    if (skip && it.url && skip(it.url)) continue;
    const k = keyOf(it);
    if (seen.has(k)) continue;
    seen.add(k);
    pool.push(it);
  }

  const out: { item: SuggestItem; section: SuggestSection }[] = [];
  if (best) {
    out.push({ item: best, section: 'top' });
    seen.add(keyOf(best));
  } else {
    // Best match: highest score among local results (main ranks them), else none.
    let top: SuggestItem | null = null;
    for (const it of pool) {
      if (it.kind === 'remote' || typeof it.score !== 'number') continue;
      if (!top || (it.score as number) > (top.score as number)) top = it;
    }
    if (top) out.push({ item: top, section: 'top' });
  }
  const used = new Set(out.map((r) => r.item));
  for (const section of SECTION_ORDER.slice(1)) {
    for (const it of pool) {
      if (out.length >= max) break;
      if (used.has(it) || sectionOf(it.kind) !== section) continue;
      if (best && keyOf(it) === keyOf(best)) continue;
      out.push({ item: it, section });
      used.add(it);
    }
  }
  return out.slice(0, max).map((r, i, arr) => ({
    ...r,
    divider: i > 0 && arr[i - 1].section !== r.section,
  }));
}

/** Split `text` around the first case-insensitive occurrence of `query` (for <mark>). */
export function splitMatch(text: string, query: string): { text: string; match: boolean }[] {
  const q = query.trim();
  if (!text || !q) return [{ text, match: false }];
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return [{ text, match: false }];
  const parts: { text: string; match: boolean }[] = [];
  if (i > 0) parts.push({ text: text.slice(0, i), match: false });
  parts.push({ text: text.slice(i, i + q.length), match: true });
  if (i + q.length < text.length) parts.push({ text: text.slice(i + q.length), match: false });
  return parts;
}

/** What the field shows while a row is highlighted with the arrow keys. */
export function itemDisplay(item: SuggestItem): string {
  if (item.kind === 'completion' || item.kind === 'query' || item.kind === 'remote' || item.kind === 'search') {
    return item.fill || item.title || '';
  }
  if (item.kind === 'bang') return item.fill || item.title || '';
  return item.url || item.fill || item.title || '';
}
