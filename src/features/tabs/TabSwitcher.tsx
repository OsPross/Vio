import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Globe } from 'lucide-react';
import { useT } from '../../i18n';
import { formatUrlPlain } from '../../lib/url-display';
import { isInternalPageUrl, titleForInternalUrl } from '../../lib/tabNavigate';
import { EASE_SPRING } from '../../lib/motionPresets';
import { getTabThumb, useTabThumbsVersion } from '../../lib/tabThumbs';
import {
  cancelTabSwitcher,
  commitTabSwitcher,
  getTabSwitcherState,
  selectTabSwitcher,
  useTabSwitcher,
} from '../../lib/tabSwitcher';
import { isPrivateTab, isTorTab, useStore } from '../../store';

/** Wait a beat before drawing, so a quick Ctrl+Tab tap just flips tabs without a flash. */
const SHOW_DELAY_MS = 110;

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return formatUrlPlain(url);
  }
}

export function TabSwitcher({ motionOff }: { motionOff: boolean }) {
  const tr = useT();
  const sw = useTabSwitcher();
  useTabThumbsVersion();
  const tabs = useStore((s) => s.tabs);
  const [visible, setVisible] = useState(false);
  const sinkRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Take keyboard focus away from the page so Ctrl release / Esc / arrows reach us.
  useLayoutEffect(() => {
    if (!sw.open) {
      setVisible(false);
      return;
    }
    const el = document.activeElement as HTMLElement | null;
    if (el && el.tagName === 'WEBVIEW') el.blur();
    sinkRef.current?.focus({ preventScroll: true });
    const t = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [sw.open]);

  useEffect(() => {
    if (!sw.open) return;
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Meta') commitTabSwitcher();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const cols = Math.max(
        1,
        Math.round((gridRef.current?.clientWidth ?? 0) / ((gridRef.current?.firstElementChild as HTMLElement | null)?.offsetWidth || 1)),
      );
      const cur = getTabSwitcherState();
      const n = Math.max(1, cur.order.length);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelTabSwitcher();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        commitTabSwitcher();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        selectTabSwitcher((cur.index + (e.key === 'ArrowRight' ? 1 : -1) + n) % n);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = cur.index + (e.key === 'ArrowDown' ? cols : -cols);
        if (next >= 0 && next < n) selectTabSwitcher(next);
      }
    };
    // Ctrl released while a page still had focus (forwarded from main).
    const off = window.shell?.onShortcut?.((p) => {
      if (p.type === 'keyUp') commitTabSwitcher();
    });
    const onBlur = () => cancelTabSwitcher();
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      off?.();
    };
  }, [sw.open]);

  const items = sw.order
    .map((id) => tabs.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  return (
    <>
      {sw.open && <div ref={sinkRef} tabIndex={-1} className="tab-switcher-sink" aria-hidden />}
      <AnimatePresence>
        {sw.open && visible && (
          <motion.div
            key="tab-switcher"
            className="tab-switcher-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: motionOff ? 0 : 0.12 } }}
            transition={{ duration: motionOff ? 0 : 0.12 }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) cancelTabSwitcher();
            }}
          >
            <motion.div
              className="tab-switcher"
              role="listbox"
              aria-label={tr('tabs.switcherLabel')}
              initial={motionOff ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.24, ease: EASE_SPRING }}
            >
              <div className="tab-switcher-grid" ref={gridRef}>
                {items.map((t, i) => {
                  const internal = isInternalPageUrl(t.url);
                  const title = internal
                    ? titleForInternalUrl(t.url, isTorTab(t), isPrivateTab(t))
                    : t.title || tr('tabs.untitled');
                  const thumb = t.discarded ? null : getTabThumb(t.id, t.url);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="option"
                      aria-selected={i === sw.index}
                      className={`tab-switcher-item ${i === sw.index ? 'is-on' : ''}`}
                      onMouseEnter={() => selectTabSwitcher(i)}
                      onClick={() => commitTabSwitcher(i)}
                    >
                      <span className="tab-switcher-thumb">
                        {thumb ? (
                          <img src={thumb} alt="" draggable={false} />
                        ) : t.favicon ? (
                          <img className="tab-switcher-fav-lg" src={t.favicon} alt="" width={28} height={28} />
                        ) : (
                          <Globe size={24} strokeWidth={1.5} />
                        )}
                      </span>
                      <span className="tab-switcher-meta">
                        {t.favicon && <img src={t.favicon} alt="" width={14} height={14} />}
                        <span className="tab-switcher-title">{title}</span>
                      </span>
                      {!internal && <span className="tab-switcher-host">{hostOf(t.url)}</span>}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

