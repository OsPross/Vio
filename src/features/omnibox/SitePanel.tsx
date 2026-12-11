import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Switch } from '../../components/ui/Switch';
import { useMotionOff } from '../../hooks/useMotionOff';
import { popupTransition } from '../../lib/motionPresets';
import { useT } from '../../i18n';
import { useStore } from '../../store';

type Info = {
  origin: string;
  blocked: number;
  permissions: Record<string, 'allow' | 'deny' | undefined>;
  popups: boolean;
};

const ROWS = ['camera', 'microphone', 'geolocation', 'notifications', 'popups'] as const;

type Props = {
  url: string;
  webContentsId: number;
  tor: boolean;
  isPrivate: boolean;
  className: string;
  /** The lock / warning / onion icon of the address bar. */
  children: ReactNode;
};

export function SitePanel({ url, webContentsId, tor, isPrivate, className, children }: Props) {
  const t = useT();
  const motionOff = useMotionOff();
  const pop = popupTransition(motionOff);
  const setSettingsTab = useStore((s) => s.setSettingsTab);
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<Info | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [toast, setToast] = useState('');
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const secure = /^https:/i.test(url);
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    /* */
  }

  const refresh = () => {
    void window.shell?.siteInfo?.(webContentsId).then((v) => setInfo(v));
  };

  useEffect(() => {
    setOpen(false);
    setInfo(null);
  }, [webContentsId, host]);

  useEffect(() => {
    if (!open) return;
    setConfirming(false);
    refresh();
    const timer = setInterval(refresh, 1500);
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node | null;
      if (n && (panelRef.current?.contains(n) || btnRef.current?.contains(n))) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    const onBlur = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    return () => {
      clearInterval(timer);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [open, webContentsId]);

  useLayoutEffect(() => {
    if (!open) return;
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.round(r.left - 8), top: Math.round(r.bottom + 10) });
  }, [open]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const isOn = (key: (typeof ROWS)[number]) =>
    key === 'popups' ? Boolean(info?.popups) : info?.permissions[key] === 'allow';

  const toggle = (key: (typeof ROWS)[number], on: boolean) => {
    setInfo((cur) =>
      !cur
        ? cur
        : key === 'popups'
          ? { ...cur, popups: on }
          : { ...cur, permissions: { ...cur.permissions, [key]: on ? 'allow' : 'deny' } },
    );
    void window.shell?.siteSetPermission?.(webContentsId, key, on).then(refresh);
  };

  const clearData = () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    void window.shell?.siteClearData?.(webContentsId).then((r) => {
      setToast(r?.ok ? t('site.cleared', { host }) : t('site.clearFailed'));
      setOpen(false);
    });
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`${className} omnibox-sec-btn`}
        title={t('site.open')}
        aria-label={t('site.open')}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {children}
      </button>
      {createPortal(
        <>
          <AnimatePresence>
            {open && (
              <motion.div
                ref={panelRef}
                className="site-pop"
                role="dialog"
                aria-label={host}
                style={{ left: pos.left, top: pos.top, transformOrigin: 'top left' }}
                initial={pop.initial}
                animate={pop.animate}
                exit={pop.exit}
                transition={pop.transition}
              >
                <div className="site-pop-host">{host}</div>
                <p className={`site-pop-state ${!tor && !secure ? 'is-warn' : ''}`}>
                  {tor ? t('site.tor') : secure ? t('site.secure') : t('site.insecure')}
                </p>
                {isPrivate && !tor && <p className="site-pop-note">{t('site.private')}</p>}
                {!tor && info && (
                  <p className="site-pop-line">
                    <span>{t('site.blocked')}</span>
                    <span className="site-pop-num">{info.blocked}</span>
                  </p>
                )}
                <div className="site-pop-section">
                  {tor ? (
                    <p className="site-pop-note">{t('site.torNoPermissions')}</p>
                  ) : (
                    ROWS.filter((k) => secure || k === 'popups').map((key) => (
                      <label className="site-pop-line" key={key}>
                        <span>{t(`site.perm.${key}`)}</span>
                        <Switch
                          on={isOn(key)}
                          onChange={(on: boolean) => toggle(key, on)}
                          aria-label={t(`site.perm.${key}`)}
                        />
                      </label>
                    ))
                  )}
                </div>
                <div className="site-pop-section">
                  <button
                    type="button"
                    className={`site-pop-action ${confirming ? 'is-danger' : ''}`}
                    onClick={clearData}
                  >
                    {confirming ? t('site.clearConfirm') : t('site.clear')}
                  </button>
                  <button
                    type="button"
                    className="site-pop-action"
                    onClick={() => {
                      setOpen(false);
                      setSettingsTab('privacy');
                    }}
                  >
                    {t('site.settings')}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {toast && (
            <div className="site-toast" role="status">
              {toast}
            </div>
          )}
        </>,
        document.body,
      )}
    </>
  );
}
