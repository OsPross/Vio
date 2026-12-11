import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { useMotionOff } from '../../hooks/useMotionOff';
import { useT } from '../../i18n';

type Props = {
  percent: number;
  /** Set for a moment after every zoom change (keyboard, wheel, menu). */
  flash: number | null;
  onReset: () => void;
};

export function ZoomIndicator({ percent, flash, onReset }: Props) {
  const t = useT();
  const motionOff = useMotionOff();
  const [shown, setShown] = useState(false);
  const [hover, setHover] = useState(false);
  const [pos, setPos] = useState({ right: 12, top: 48 });
  const anchorRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (flash != null) setShown(true);
  }, [flash]);

  useEffect(() => {
    if (!shown || hover) return;
    const timer = setTimeout(() => setShown(false), 2200);
    return () => clearTimeout(timer);
  }, [shown, hover, flash]);

  useLayoutEffect(() => {
    if (!shown) return;
    const box = anchorRef.current?.closest('.omnibox')?.getBoundingClientRect();
    if (box)
      setPos({
        right: Math.round(window.innerWidth - box.right),
        top: Math.round(box.bottom + 8),
      });
  }, [shown, percent]);

  const Icon = percent < 100 ? ZoomOut : ZoomIn;

  return (
    <>
      <span ref={anchorRef} className="zoom-anchor">
        {percent !== 100 && (
          <button
            type="button"
            className="zoom-btn"
            title={`${percent}%`}
            aria-label={t('chrome.zoomLevel', { n: percent })}
            onClick={() => setShown((v) => !v)}
          >
            <Icon size={15} strokeWidth={1.75} />
          </button>
        )}
      </span>
      {createPortal(
        <AnimatePresence>
          {shown && (
            <motion.div
              className="zoom-pill"
              role="status"
              style={{ right: pos.right, top: pos.top }}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: motionOff ? 0 : 0.16, ease: [0.2, 0.8, 0.2, 1] }}
              onPointerEnter={() => setHover(true)}
              onPointerLeave={() => setHover(false)}
            >
              <span className="zoom-pill-value">{percent}%</span>
              <button type="button" disabled={percent === 100} onClick={onReset}>
                {t('chrome.zoomPillReset')}
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
