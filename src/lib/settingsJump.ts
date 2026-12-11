/**
 * Command palette → Settings: an index of option labels (from the i18n catalog, so it
 * follows the UI language) and a way to open Settings already filtered to one option.
 */
import { catalogFor, getUiLocale } from '../i18n/core';

export type SettingsEntry = { label: string; section: string };

const SKIP_SECTIONS = new Set(['nav', 'titles', 'brand', 'backToBrowser', 'searchPlaceholder', 'searchEmpty']);
const SKIP_KEY = /(Desc|Hint|Aria|Status|Placeholder|Value|Error|Toast|Confirm|Note|Tip|Help|Empty|Saved|Failed|Ok)$/i;

let cache: { locale: string; list: SettingsEntry[] } | null = null;

export function settingsIndex(): SettingsEntry[] {
  const locale = getUiLocale();
  if (cache?.locale === locale) return cache.list;
  const dict = catalogFor(locale) as Record<string, unknown>;
  const settings = (dict.settings ?? {}) as Record<string, unknown>;
  const nav = (settings.nav ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const list: SettingsEntry[] = [];
  const walk = (node: unknown, key: string, section: string) => {
    if (typeof node === 'string') {
      const v = node.trim();
      if (SKIP_KEY.test(key) || v.includes('{{') || v.length < 4 || v.length > 64 || /[.!?…:]$/.test(v)) return;
      const id = v.toLowerCase();
      if (seen.has(id)) return;
      seen.add(id);
      list.push({ label: v, section });
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, child] of Object.entries(node as Record<string, unknown>)) walk(child, k, section);
    }
  };
  for (const [sec, node] of Object.entries(settings)) {
    if (SKIP_SECTIONS.has(sec)) continue;
    const sectionLabel = typeof nav[sec] === 'string' ? (nav[sec] as string) : String(settings.brand ?? '');
    walk(node, sec, sectionLabel);
  }
  cache = { locale, list };
  return list;
}

let pending: string | null = null;
export const SETTINGS_SEARCH_EVENT = 'vio:settings-search';

/** Ask the Settings page to show only options matching `query`. */
export function requestSettingsSearch(query: string) {
  pending = query;
  window.dispatchEvent(new CustomEvent(SETTINGS_SEARCH_EVENT, { detail: query }));
}

/** Settings page reads this once when it mounts. */
export function takePendingSettingsSearch(): string | null {
  const p = pending;
  pending = null;
  return p;
}
