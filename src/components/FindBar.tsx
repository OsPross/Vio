import { useLayoutEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useMotionOff } from '../hooks/useMotionOff';
import { useT } from '../i18n';

type Props = {
  query: string;
  activeMatch: number;
  matchCount: number;
  onQueryChange: (q: string) => void;
  onClose: () => void;
  onNext: (backward?: boolean) => void;
};

/** Floating "find on page" bar at the right edge, just under the address bar. */
export function FindBar({ query, activeMatch, matchCount, onQueryChange, onClose, onNext }: Props) {
  const t = useT();
  const motionOff = useMotionOff();
  const typed = query.trim().length > 0;
  const none = typed && matchCount === 0;
  // The page area starts under the toolbar (and the bookmarks bar, when shown).
  const [top, setTop] = useState(56);
  useLayoutEffect(() => {
    const stage = document.querySelector('.stage')?.getBoundingClientRect();
    if (stage?.height) setTop(Math.round(stage.top) + 8);
  }, []);

  return (
    <motion.div
      className="find-bar"
      role="search"
      style={{ top }}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: motionOff ? 0 : 0.16, ease: [0.2, 0.8, 0.2, 1] }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <input
        autoFocus
        id="find-in-page-input"
        className={none ? 'is-empty' : ''}
        value={query}
        placeholder={t('chrome.findPlaceholder')}
        aria-label={t('chrome.find')}
        spellCheck={false}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onNext(e.shiftKey);
          }
        }}
      />
      <span className="find-bar-count" aria-live="polite">
        {typed ? t('chrome.findCount', { a: matchCount ? activeMatch : 0, n: matchCount }) : ''}
      </span>
      <button
        type="button"
        className="icon-btn sm"
        title={t('chrome.findPrev')}
        aria-label={t('chrome.findPrev')}
        disabled={!matchCount}
        onClick={() => onNext(true)}
      >
        <ChevronUp size={14} />
      </button>
      <button
        type="button"
        className="icon-btn sm"
        title={t('chrome.findNext')}
        aria-label={t('chrome.findNext')}
        disabled={!matchCount}
        onClick={() => onNext(false)}
      >
        <ChevronDown size={14} />
      </button>
      <button
        type="button"
        className="icon-btn sm"
        title={t('chrome.findCloseEsc')}
        aria-label={t('chrome.findCloseEsc')}
        onClick={onClose}
      >
        <X size={14} />
      </button>
    </motion.div>
  );
}
