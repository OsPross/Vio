import { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useT } from '../i18n';
import { useMotionOff } from '../hooks/useMotionOff';
import {
  BOOKMARKS_URL,
  DOWNLOADS_URL,
  EXTENSIONS_URL,
  HISTORY_URL,
  useStore,
} from '../store';

export type LibraryTab = 'bookmarks' | 'history' | 'downloads' | 'extensions';

const TABS: { id: LibraryTab; url: string; labelKey: string }[] = [
  { id: 'bookmarks', url: BOOKMARKS_URL, labelKey: 'internal.bookmarks' },
  { id: 'history', url: HISTORY_URL, labelKey: 'internal.history' },
  { id: 'downloads', url: DOWNLOADS_URL, labelKey: 'internal.downloads' },
  { id: 'extensions', url: EXTENSIONS_URL, labelKey: 'internal.extensions' },
];

/**
 * Each Library page mounts its own switcher, so the thumb remembers where it was and
 * springs from there to the new tab (a shared layoutId does not survive the remount).
 */
let lastThumb: { x: number; width: number } | null = null;

const SPRING = { type: 'spring' as const, stiffness: 520, damping: 40, mass: 0.8 };

export function LibrarySwitcher({ active }: { active: LibraryTab }) {
  const t = useT();
  const activeId = useStore((s) => s.activeId);
  const updateTab = useStore((s) => s.updateTab);
  const motionOff = useMotionOff();
  const rootRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; width: number } | null>(null);
  const [from] = useState(() => lastThumb);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const btn = root?.querySelector<HTMLButtonElement>(`[data-lib-tab="${active}"]`);
    if (!root || !btn) return;
    const measure = () => {
      const next = { x: btn.offsetLeft, width: btn.offsetWidth };
      lastThumb = next;
      setThumb(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [active]);

  return (
    <div className="library-switch" role="tablist" aria-label={t('internal.libraryNav')} ref={rootRef}>
      {thumb ? (
        <motion.span
          className="library-switch-thumb"
          aria-hidden
          // Width is set, never animated: the move is x + scaleX (transform only).
          style={{ width: thumb.width, originX: 0 }}
          initial={
            motionOff || !from || !thumb.width
              ? false
              : { x: from.x, scaleX: from.width / thumb.width }
          }
          animate={{ x: thumb.x, scaleX: 1 }}
          transition={motionOff ? { duration: 0 } : SPRING}
        />
      ) : null}
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          data-lib-tab={tab.id}
          aria-selected={active === tab.id}
          className={active === tab.id ? 'on' : ''}
          onClick={() => {
            if (!activeId || active === tab.id) return;
            updateTab(activeId, { url: tab.url, title: t(tab.labelKey) });
          }}
        >
          {t(tab.labelKey)}
        </button>
      ))}
    </div>
  );
}
