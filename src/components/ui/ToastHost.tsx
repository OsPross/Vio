import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionOff } from '../../hooks/useMotionOff';
import { t as translate } from '../../i18n/core';
import { dismissToast, getToasts, subscribeToasts, toast, type ToastItem } from '../../lib/toast';

function Pill({ item, motionOff }: { item: ToastItem; motionOff: boolean }) {
  const [hover, setHover] = useState(false);
  const left = useRef(item.duration ?? 3000);

  // A replaced toast starts its countdown again.
  useEffect(() => {
    left.current = item.duration ?? 3000;
  }, [item.rev, item.duration]);

  useEffect(() => {
    if (hover) return;
    const started = Date.now();
    const timer = setTimeout(() => dismissToast(item.id, 'timeout'), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(600, left.current - (Date.now() - started));
    };
  }, [hover, item.id, item.rev]);

  return (
    <motion.div
      layout={motionOff ? false : 'position'}
      className="vio-toast"
      role="status"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: motionOff ? 0 : 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    >
      <span className="vio-toast-text">{item.text}</span>
      {item.action && (
        <button
          type="button"
          className="vio-toast-action"
          onClick={() => {
            item.action?.run();
            dismissToast(item.id, 'action');
          }}
        >
          {item.action.label}
        </button>
      )}
    </motion.div>
  );
}

type Download = { id: string; filename: string; state: string; tor?: boolean };

/** "Download finished" for every file that completes while this window is open. */
function useDownloadToasts() {
  useEffect(() => {
    let states: Map<string, string> | null = null;
    const apply = (list: unknown) => {
      if (!Array.isArray(list)) return;
      const rows = list as Download[];
      if (states) {
        for (const row of rows) {
          if (row.state !== 'completed' || states.get(row.id) === 'completed') continue;
          toast(translate('toast.downloaded', { name: row.filename }), {
            id: `download-${row.id}`,
            duration: 5000,
            action: row.tor
              ? undefined
              : {
                  label: translate('toast.show'),
                  run: () => void window.shell?.downloadsShow?.(row.id),
                },
          });
        }
      }
      states = new Map(rows.map((r) => [r.id, r.state]));
    };
    const off = window.shell?.onDownloadsChanged?.(apply);
    void window.shell?.downloadsList?.().then((list) => {
      if (!states) apply(list);
    });
    return () => off?.();
  }, []);
}

export function ToastHost() {
  const items = useSyncExternalStore(subscribeToasts, getToasts);
  const motionOff = useMotionOff();
  useDownloadToasts();
  return createPortal(
    <div className="vio-toasts">
      <AnimatePresence initial={false}>
        {items.map((item) => (
          <Pill key={item.id} item={item} motionOff={motionOff} />
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
