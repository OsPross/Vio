import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import type { PermAsk } from '../../hooks/useIpcEvents';
import { useMotionOff } from '../../hooks/useMotionOff';
import { useT } from '../../i18n';

const KNOWN = new Set([
  'camera',
  'microphone',
  'camera+microphone',
  'geolocation',
  'notifications',
  'clipboard',
  'midi',
  'display-capture',
]);

type Props = {
  ask: PermAsk | null;
  onDone: (askId: string) => void;
};

function Card({ ask, onDone }: { ask: PermAsk; onDone: Props['onDone'] }) {
  const t = useT();
  const motionOff = useMotionOff();
  const [remember, setRemember] = useState(true);
  const [pos, setPos] = useState({ left: 12, top: 12 });
  const ref = useRef<HTMLDivElement>(null);

  const host = ask.origin.replace(/^https?:\/\//, '').replace(/^www\./, '');
  const key = KNOWN.has(ask.permission) ? ask.permission : 'other';
  const [before, after = ''] = t(`permAsk.${key}`, { host: '\u0000' }).split('\u0000');

  const answer = (allow: boolean, keep: boolean) => {
    void window.shell?.permissionsRespond?.(ask.askId, allow, keep, ask.origin, ask.permission);
    onDone(ask.askId);
  };

  useLayoutEffect(() => {
    const r = document.querySelector('.bar .omnibox')?.getBoundingClientRect();
    if (r && r.width) setPos({ left: Math.round(r.left), top: Math.round(r.bottom + 8) });
    // Focus the card (not a button) so Esc works and Enter can't grant by accident.
    ref.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      answer(false, false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <motion.div
      ref={ref}
      tabIndex={-1}
      className="perm-pop"
      role="alertdialog"
      aria-label={t(`permAsk.${key}`, { host })}
      style={{ left: pos.left, top: pos.top }}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: motionOff ? 0 : 0.18, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <p className="perm-pop-text">
        {before}
        <strong>{host}</strong>
        {after}
      </p>
      <label className="perm-pop-remember">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        {t('permAsk.remember')}
      </label>
      <div className="perm-pop-actions">
        <button type="button" className="sbtn ghost" onClick={() => answer(false, remember)}>
          {t('permAsk.deny')}
        </button>
        <button type="button" className="sbtn primary" onClick={() => answer(true, remember)}>
          {t('permAsk.allow')}
        </button>
      </div>
    </motion.div>
  );
}

/** "site wants to use your microphone", sliding out under the address bar. */
export function PermissionPrompt({ ask, onDone }: Props) {
  return createPortal(
    <AnimatePresence>{ask && <Card key={ask.askId} ask={ask} onDone={onDone} />}</AnimatePresence>,
    document.body,
  );
}
