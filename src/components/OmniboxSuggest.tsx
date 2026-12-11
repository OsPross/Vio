import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  formatOmniboxIdleDisplay,
  isHttpNavigableUrl,
  isSkippableSuggestUrl,
  splitOmniboxIdle,
} from '../lib/url-display';
import {
  ghostNavigateUrl,
  matchOmniboxGhost,
  normalizeGhostFill,
  shouldShowOmniboxGhost,
} from '../lib/omniboxGhost';
import { type Bang, type Shortcut, type Tab } from '../store';
import { SuggestList } from '../features/suggest/SuggestList';
import {
  buildSuggestRows,
  itemDisplay,
  type SuggestItem,
} from '../features/suggest/suggestModel';
import { useSuggestions } from '../features/suggest/useSuggestions';

const MAX_SUGGEST = 8;

/** Same topsites as history.cjs — snappy ghost before IPC returns */
const TOP_SITE_HOSTS = [
  'youtube.com',
  'google.com',
  'github.com',
  'wikipedia.org',
  'reddit.com',
  'facebook.com',
  'twitter.com',
  'x.com',
  'amazon.com',
  'netflix.com',
  'discord.com',
  'stackoverflow.com',
];

function localTopFill(typed: string): string | null {
  const t = typed.trim().toLowerCase();
  if (t.length < 1 || /\s/.test(t) || t.startsWith('!') || /^https?:/i.test(t)) return null;
  const hit = TOP_SITE_HOSTS.find((h) => h.startsWith(t) && h.length > t.length);
  return hit || null;
}

export type { SuggestItem };

type Props = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (raw: string, opts?: { typed?: boolean; fromSuggest?: boolean }) => void;
  onSwitchTab?: (tabId: string) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLInputElement>) => void;
  pageUrl?: string;
  onEditingChange?: (editing: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  disabledSuggest?: boolean;
  /** New-tab page: the page's own search owns suggestions; open ours only after a click or typing here. */
  quietFocus?: boolean;
  placeholder?: string;
  /** Friendly name of an internal Vio page, shown while the field is not focused. */
  idleLabel?: string;
  torMode?: boolean;
  inputId?: string;
  bangs: Bang[];
  shortcuts: Shortcut[];
  tabs: Tab[];
  className?: string;
  children?: React.ReactNode;
};

export function OmniboxSuggest({
  value,
  onChange,
  onSubmit,
  onSwitchTab,
  onContextMenu,
  pageUrl = '',
  onEditingChange,
  onFocusChange,
  disabledSuggest,
  quietFocus,
  placeholder,
  idleLabel,
  torMode,
  inputId = 'omnibox-input',
  bangs,
  shortcuts,
  tabs,
  className,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const ghostRef = useRef<HTMLSpanElement>(null);
  const [focused, setFocused] = useState(false);
  const pointerFocusRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [composing, setComposing] = useState(false);
  const [ghostDismissed, setGhostDismissed] = useState(false);
  const [caret, setCaret] = useState({ start: 0, end: 0 });
  const [scrollLeft, setScrollLeft] = useState(0);
  const dirtyRef = useRef(false);
  const escArmedRef = useRef(false);
  /** Text the user typed before arrowing the list (Chrome-style restore) */
  const userTypedRef = useRef(value);

  const tor = !!torMode || !!disabledSuggest;

  const markDirty = useCallback(() => {
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      onEditingChange?.(true);
    }
  }, [onEditingChange]);

  const clearDirty = useCallback(() => {
    dirtyRef.current = false;
    onEditingChange?.(false);
  }, [onEditingChange]);

  const syncCaret = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    setCaret({ start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 });
    setScrollLeft(el.scrollLeft || 0);
  }, []);

  const pageCanonical = useMemo(() => {
    if (!pageUrl || pageUrl.startsWith('about:')) return '';
    return pageUrl;
  }, [pageUrl]);

  useEffect(() => {
    if (!focused && pageCanonical) {
      dirtyRef.current = false;
    }
  }, [pageCanonical, focused]);

  // bangs / shortcuts / tabs props are kept for callers; the shared hook reads the store.
  void bangs;
  void shortcuts;
  void tabs;
  const { completion, items, remote, remove: removeItem } = useSuggestions(value, {
    enabled: !tor,
  });

  const effectiveFill = completion?.fill || localTopFill(value) || null;

  const ghostSuffix = useMemo(() => {
    if (tor || composing || ghostDismissed) return '';
    return matchOmniboxGhost(value, effectiveFill);
  }, [tor, composing, ghostDismissed, value, effectiveFill]);

  const ghostVisible = shouldShowOmniboxGhost({
    typed: value,
    fill: effectiveFill,
    focused,
    composing,
    dismissed: ghostDismissed,
    listActive: active,
    caretStart: caret.start,
    caretEnd: caret.end,
  });

  const listRows = useMemo(() => {
    const completionItem: SuggestItem | null =
      ghostSuffix && effectiveFill
        ? {
            kind: 'completion',
            title: value + ghostSuffix,
            fill: normalizeGhostFill(effectiveFill),
            url: `https://${normalizeGhostFill(effectiveFill)}`,
          }
        : null;
    return buildSuggestRows({
      best: completionItem,
      items,
      remote,
      max: MAX_SUGGEST,
      skip: isSkippableSuggestUrl,
    });
  }, [items, remote, ghostSuffix, effectiveFill, value]);

  const selectable = listRows;

  const show = open && !tor && listRows.length > 0;

  const blurOmnibox = useCallback(() => {
    requestAnimationFrame(() => inputRef.current?.blur());
  }, []);

  /** Accept ghost into the field (Tab / →) — value becomes completed host */
  const acceptGhost = useCallback(() => {
    if (!effectiveFill || !ghostSuffix) return false;
    const next = value + ghostSuffix;
    markDirty();
    setGhostDismissed(true);
    onChange(next);
    userTypedRef.current = next;
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
      syncCaret();
    });
    return true;
  }, [effectiveFill, ghostSuffix, value, onChange, markDirty, syncCaret]);

  const runItem = (item: SuggestItem) => {
    setOpen(false);
    setActive(-1);
    setGhostDismissed(true);
    if (item.kind === 'tab' && item.tabId && onSwitchTab) {
      onSwitchTab(item.tabId);
      clearDirty();
      blurOmnibox();
      return;
    }
    if (item.kind === 'completion' && item.url) {
      clearDirty();
      onChange(item.fill || item.title);
      onSubmit(item.url, { typed: true, fromSuggest: true });
      blurOmnibox();
      return;
    }
    if (item.fill && !item.url) {
      onChange(item.fill);
      if (item.kind === 'bang') return;
      clearDirty();
      onSubmit(item.fill, { typed: true, fromSuggest: true });
      blurOmnibox();
      return;
    }
    if (item.url) {
      onChange(item.url);
      clearDirty();
      onSubmit(item.url, { typed: item.kind === 'history', fromSuggest: true });
      blurOmnibox();
      return;
    }
    clearDirty();
    onSubmit(item.title, { typed: true, fromSuggest: true });
    blurOmnibox();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (
      e.key === 'Backspace' ||
      e.key === 'Delete' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      ((e.ctrlKey || e.metaKey) &&
        ['a', 'A', 'z', 'Z', 'x', 'X', 'c', 'C', 'v', 'V', 'Backspace', 'Enter'].includes(e.key))
    ) {
      e.stopPropagation();
    }

    // Shift+Enter → search exactly what was typed (ignore ghost)
    if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      setGhostDismissed(true);
      setActive(-1);
      clearDirty();
      onSubmit(value, { typed: false, fromSuggest: false });
      return;
    }

    // Ctrl+Backspace with ghost → ignore ghost, search typed
    if ((e.ctrlKey || e.metaKey) && e.key === 'Backspace' && ghostVisible) {
      e.preventDefault();
      e.stopPropagation();
      setGhostDismissed(true);
      setActive(-1);
      clearDirty();
      onSubmit(value, { typed: false, fromSuggest: false });
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      let raw = value.trim();
      if (!raw) return;
      if (!/^https?:\/\//i.test(raw) && !raw.includes(' ') && !raw.startsWith('!')) {
        raw = raw.replace(/^(www\.)?/i, '');
        if (!/\.[a-z]{2,}$/i.test(raw)) raw = `${raw}.com`;
        raw = `https://www.${raw.replace(/^www\./i, '')}`;
      }
      clearDirty();
      onSubmit(raw, { typed: true });
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (ghostVisible) {
        setGhostDismissed(true);
        escArmedRef.current = true;
        return;
      }
      if (open) {
        setOpen(false);
        setActive(-1);
        if (userTypedRef.current !== value && active >= 0) {
          onChange(userTypedRef.current);
        }
        escArmedRef.current = true;
        return;
      }
      if (dirtyRef.current || (pageCanonical && value !== pageCanonical)) {
        onChange(pageCanonical);
        clearDirty();
        escArmedRef.current = true;
        requestAnimationFrame(() => {
          const el = inputRef.current;
          if (!el) return;
          el.focus();
          el.select();
        });
        return;
      }
      setOpen(false);
      setActive(-1);
      clearDirty();
      inputRef.current?.blur();
      try {
        const wv = document.querySelector('webview:not(.hidden)') as HTMLElement | null;
        wv?.focus?.();
      } catch {
        /* */
      }
      return;
    }

    if (tor) return;

    if (e.key === 'ArrowDown' && show) {
      e.preventDefault();
      e.stopPropagation();
      const next = Math.min(selectable.length - 1, active + 1);
      if (active < 0) userTypedRef.current = value;
      setActive(next);
      const item = selectable[next]?.item;
      if (item) onChange(itemDisplay(item));
      return;
    }
    if (e.key === 'ArrowUp' && show) {
      e.preventDefault();
      e.stopPropagation();
      const next = Math.max(-1, active - 1);
      setActive(next);
      if (next < 0) {
        onChange(userTypedRef.current);
      } else {
        const item = selectable[next]?.item;
        if (item) onChange(itemDisplay(item));
      }
      return;
    }

    if ((e.key === 'Tab' || e.key === 'ArrowRight') && ghostVisible && active < 0) {
      const el = inputRef.current;
      const atEnd = el && el.selectionStart === value.length && el.selectionEnd === value.length;
      if (e.key === 'Tab' || atEnd) {
        if (acceptGhost()) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }
    }

    if (e.key === 'Enter' && active < 0) {
      e.preventDefault();
      e.stopPropagation();
      clearDirty();
      if (ghostVisible && effectiveFill) {
        onSubmit(ghostNavigateUrl(value, effectiveFill), { typed: true, fromSuggest: true });
      } else {
        onSubmit(value, { typed: true });
      }
      blurOmnibox();
      return;
    }
    if (e.key === 'Enter' && active >= 0 && selectable[active]?.item) {
      e.preventDefault();
      e.stopPropagation();
      runItem(selectable[active].item);
      return;
    }
    if (e.key === 'Delete' && e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      const item = active >= 0 ? selectable[active]?.item : null;
      if (item && item.kind !== 'completion') void removeItem(item);
    }
  };

  useLayoutEffect(() => {
    if (!ghostVisible || !ghostRef.current || !inputRef.current) return;
    const input = inputRef.current;
    const ghost = ghostRef.current;
    const cs = getComputedStyle(input);
    ghost.style.font = cs.font;
    ghost.style.letterSpacing = cs.letterSpacing;
    ghost.style.paddingLeft = cs.paddingLeft;
    ghost.style.paddingRight = cs.paddingRight;
    ghost.style.paddingTop = cs.paddingTop;
    ghost.style.paddingBottom = cs.paddingBottom;
  }, [ghostVisible, value, ghostSuffix]);

  // Readable query / host when blurred; full URL only while the field is focused.
  const inputDisplayValue =
    !focused && isHttpNavigableUrl(value) ? formatOmniboxIdleDisplay(value) : value;
  const idleSplit = useMemo(() => {
    if (focused || ghostVisible) return null;
    if (!value && idleLabel) return { host: idleLabel, rest: '' };
    return splitOmniboxIdle(value);
  }, [focused, ghostVisible, value, idleLabel]);
  /** First click focuses and selects all; mouseup must not collapse that selection. */
  const keepSelectionRef = useRef(false);
  const idleRef = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    if (!idleSplit || !idleRef.current || !inputRef.current) return;
    const cs = getComputedStyle(inputRef.current);
    const el = idleRef.current;
    el.style.font = cs.font;
    el.style.letterSpacing = cs.letterSpacing;
    el.style.paddingLeft = cs.paddingLeft;
    el.style.paddingRight = cs.paddingRight;
  }, [idleSplit]);

  return (
    <div className={`omnibox-suggest-wrap ${className || ''}`}>
      <div className={`omnibox-input-stack ${idleSplit ? 'has-idle' : ''}`}>
        <input
          ref={inputRef}
          id={inputId}
          value={inputDisplayValue}
          onChange={(e) => {
            markDirty();
            escArmedRef.current = false;
            setGhostDismissed(false);
            setActive(-1);
            userTypedRef.current = e.target.value;
            onChange(e.target.value);
            setOpen(true);
            requestAnimationFrame(syncCaret);
          }}
          onSelect={syncCaret}
          onClick={syncCaret}
          onKeyUp={syncCaret}
          onScroll={(e) => setScrollLeft((e.target as HTMLInputElement).scrollLeft)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => {
            setComposing(false);
            requestAnimationFrame(syncCaret);
          }}
          onPaste={() => {
            setGhostDismissed(true);
            setComposing(false);
          }}
          onMouseUp={(e) => {
            if (!keepSelectionRef.current) return;
            keepSelectionRef.current = false;
            const el = e.currentTarget;
            if (el.selectionStart === el.selectionEnd) el.select();
            e.preventDefault();
          }}
          onMouseDown={() => {
            keepSelectionRef.current = !focused;
            pointerFocusRef.current = true;
            if (focused) setOpen(true);
          }}
          onFocus={(e) => {
            const byPointer = pointerFocusRef.current;
            pointerFocusRef.current = false;
            setFocused(true);
            onFocusChange?.(true);
            escArmedRef.current = false;
            setGhostDismissed(false);
            // Always expand to the real page URL when focusing a clean (non-dirty) field.
            if (pageCanonical && !dirtyRef.current) {
              onChange(pageCanonical);
            }
            requestAnimationFrame(() => {
              e.target.select();
              syncCaret();
            });
            if (!quietFocus || byPointer) setOpen(true);
          }}
          onBlur={() => {
            setFocused(false);
            onFocusChange?.(false);
            setTimeout(() => setOpen(false), 160);
            if (!dirtyRef.current) onEditingChange?.(false);
          }}
          onKeyDown={onKeyDown}
          onContextMenu={onContextMenu}
          placeholder={idleSplit ? '' : placeholder}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
        />
        {idleSplit ? (
          <span className="omnibox-idle" aria-hidden ref={idleRef}>
            <span className="omnibox-idle-host">{idleSplit.host}</span>
            <span className="omnibox-idle-rest">{idleSplit.rest}</span>
          </span>
        ) : null}
        {ghostVisible ? (
          <span className="omnibox-ghost" aria-hidden ref={ghostRef}>
            <span
              className="omnibox-ghost-inner"
              style={{ transform: `translateX(${-scrollLeft}px)` }}
            >
              <span className="omnibox-ghost-pad">{value}</span>
              <span className="omnibox-ghost-rest">{ghostSuffix}</span>
            </span>
          </span>
        ) : null}
      </div>

      {show ? (
        <SuggestList
          className="omnibox-suggest"
          rows={listRows}
          active={
            active >= 0
              ? active
              : listRows[0]?.item.kind === 'completion' && ghostVisible
                ? 0
                : -1
          }
          query={userTypedRef.current || value}
          completionSuffix={ghostSuffix}
          onHover={(i) => {
            const item = listRows[i]?.item;
            if (!item) return;
            if (item.kind === 'completion' && active < 0) return;
            if (active < 0) userTypedRef.current = value;
            setActive(i);
            onChange(itemDisplay(item));
          }}
          onPick={runItem}
          onRemove={(item) => void removeItem(item)}
        />
      ) : null}
    </div>
  );
}
