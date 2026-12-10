import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Globe } from 'lucide-react';
import { useT } from '../../i18n';
import { formatUrlPlain } from '../../lib/url-display';
import { isInternalPageUrl, titleForInternalUrl } from '../../lib/tabNavigate';
import { getTabThumb, useTabThumbsVersion } from '../../lib/tabThumbs';
import { isPrivateTab, isTorTab, useStore } from '../../store';

const DELAY_MS = 500;
const CARD_W = 240;

type Hover = { tabId: string; left: number; top: number };

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return formatUrlPlain(url);
  }
}

/**
 * Hover preview for tab-strip tabs: after ~500 ms a small card with a thumbnail (when one
 * was captured earlier), title and domain. Sleeping tabs only get favicon + title.
 */
export function useTabHoverCard(disabled: boolean) {
  const [hover, setHover] = useState<Hover | null>(null);
  const timer = useRef<number | null>(null);
  const shown = useRef(false);

  const clear = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const hide = useCallback(() => {
    clear();
    shown.current = false;
    setHover(null);
  }, [clear]);

  const enter = useCallback(
    (tabId: string, el: HTMLElement) => {
      clear();
      const place = () => {
        const r = el.getBoundingClientRect();
        const left = Math.max(8, Math.min(r.left, window.innerWidth - CARD_W - 8));
        shown.current = true;
        setHover({ tabId, left, top: r.bottom + 6 });
      };
      // Once a card is up, moving between tabs swaps it immediately (like macOS).
      if (shown.current) place();
      else timer.current = window.setTimeout(place, DELAY_MS);
    },
    [clear],
  );

  useEffect(() => {
    if (disabled) hide();
  }, [disabled, hide]);

  useEffect(() => {
    const off = () => hide();
    window.addEventListener('blur', off);
    window.addEventListener('wheel', off, { passive: true });
    return () => {
      window.removeEventListener('blur', off);
      window.removeEventListener('wheel', off);
      clear();
    };
  }, [hide, clear]);

  return { hover, enter, leave: hide };
}

export function TabHoverCard({ hover, motionOff }: { hover: Hover | null; motionOff: boolean }) {
  const tr = useT();
  useTabThumbsVersion();
  const tab = useStore((s) => (hover ? s.tabs.find((t) => t.id === hover.tabId) : undefined));
  const activeId = useStore((s) => s.activeId);
  const show = Boolean(hover && tab && tab.id !== activeId);

  let body = null;
  if (show && tab && hover) {
    const internal = isInternalPageUrl(tab.url);
    const title = internal
      ? titleForInternalUrl(tab.url, isTorTab(tab), isPrivateTab(tab))
      : tab.title || tr('tabs.untitled');
    const host = internal ? '' : hostOf(tab.url);
    const thumb = tab.discarded ? null : getTabThumb(tab.id, tab.url);
    body = (
      <motion.div
        key="tab-hover-card"
        className="tab-hover-card"
        role="tooltip"
        style={{ left: hover.left, top: hover.top, width: CARD_W }}
        initial={motionOff ? false : { opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={motionOff ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4 }}
        transition={{ duration: 0.12, ease: [0.32, 0.72, 0, 1] }}
      >
        {thumb && <img className="tab-hover-thumb" src={thumb} alt="" draggable={false} />}
        <div className="tab-hover-meta">
          {!thumb &&
            (tab.favicon ? (
              <img className="tab-hover-fav" src={tab.favicon} alt="" width={16} height={16} />
            ) : (
              <Globe size={14} strokeWidth={1.8} className="tab-hover-fav" />
            ))}
          <div className="tab-hover-text">
            <div className="tab-hover-title">{title}</div>
            {(host || tab.discarded) && (
              <div className="tab-hover-host">
                {host}
                {tab.discarded ? `${host ? ' · ' : ''}${tr('tabs.hoverSleeping')}` : ''}
              </div>
            )}
          </div>
        </div>
      </motion.div>
    );
  }
  return <AnimatePresence>{body}</AnimatePresence>;
}
