import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { useStore, type Tab } from '../../store';
import { useT } from '../../i18n';
import {
  controlTabMedia,
  setMediaPopoverOpen,
  useMediaEntries,
  type MediaEntry,
} from './mediaPlayers';

type Item = { e: MediaEntry; tab: Tab };

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function fmt(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ss = String(sec).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Tor / private tabs never load artwork from the network: favicon only. */
function artFor(it: Item): string {
  if (it.tab.mode === 'tor' || it.tab.mode === 'private') return '';
  return it.e.info?.art || '';
}

function Cover({ it, size }: { it: Item; size: 'sm' | 'md' | 'lg' }) {
  const art = artFor(it);
  const [bad, setBad] = useState('');
  const fav = it.tab.mode === 'tor' ? '' : it.tab.favicon || '';
  const src = art && bad !== art ? art : fav && bad !== fav ? fav : '';
  const isArt = Boolean(src && src === art);
  return (
    <span className={`mp-cover mp-cover-${size} ${isArt ? 'is-art' : 'is-fav'}`} aria-hidden>
      {src ? (
        <img src={src} alt="" draggable={false} onError={() => setBad(src)} />
      ) : (
        <span className="mp-cover-letter">{(hostOf(it.tab.url) || '·').slice(0, 1)}</span>
      )}
    </span>
  );
}

function titleOf(it: Item): string {
  return it.e.info?.title || it.tab.title || hostOf(it.tab.url);
}

function Seek({ it }: { it: Item }) {
  const t = useT();
  const info = it.e.info;
  const dur = info?.dur || 0;
  const canSeek = dur > 0 && Boolean(info?.actions.includes('seekto') || info?.hasEl);
  const [drag, setDrag] = useState<number | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const pos = drag ?? Math.min(info?.pos || 0, dur || 0);
  const frac = dur > 0 ? Math.min(1, pos / dur) : 0;

  const at = (clientX: number) => {
    const r = barRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * dur;
  };
  const onDown = (ev: RPE<HTMLDivElement>) => {
    if (!canSeek) return;
    try {
      ev.currentTarget.setPointerCapture(ev.pointerId);
    } catch {
      /* */
    }
    setDrag(at(ev.clientX));
  };
  const onMove = (ev: RPE<HTMLDivElement>) => {
    if (drag != null) setDrag(at(ev.clientX));
  };
  const onUp = (ev: RPE<HTMLDivElement>) => {
    if (drag == null) return;
    const v = at(ev.clientX);
    setDrag(null);
    void controlTabMedia(it.tab.id, 'seekto', v);
  };

  if (!dur) return null;
  return (
    <div className={`mp-seek ${canSeek ? '' : 'is-static'}`}>
      <div
        ref={barRef}
        className="mp-seek-bar"
        role="slider"
        tabIndex={canSeek ? 0 : -1}
        aria-label={t('media.position')}
        aria-valuemin={0}
        aria-valuemax={Math.round(dur)}
        aria-valuenow={Math.round(pos)}
        aria-valuetext={fmt(pos)}
        aria-disabled={!canSeek}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(ev) => {
          if (!canSeek) return;
          const d = ev.key === 'ArrowRight' ? 5 : ev.key === 'ArrowLeft' ? -5 : 0;
          if (!d) return;
          ev.preventDefault();
          void controlTabMedia(it.tab.id, 'seekto', Math.min(dur, Math.max(0, pos + d)));
        }}
      >
        <span className="mp-seek-fill" style={{ transform: `scaleX(${frac})` }} />
      </div>
      <div className="mp-seek-times">
        <span>{fmt(pos)}</span>
        <span>{fmt(dur)}</span>
      </div>
    </div>
  );
}

function PlayPause({ it, big }: { it: Item; big?: boolean }) {
  const t = useT();
  const paused = it.e.info ? it.e.info.paused : !it.e.playing;
  const Icon = paused ? Play : Pause;
  return (
    <button
      type="button"
      className={`mp-ctl ${big ? 'mp-ctl-main' : ''}`}
      title={paused ? t('media.play') : t('media.pause')}
      aria-label={paused ? t('media.play') : t('media.pause')}
      onClick={(ev) => {
        ev.stopPropagation();
        void controlTabMedia(it.tab.id, paused ? 'play' : 'pause');
      }}
    >
      <Icon size={big ? 22 : 16} strokeWidth={1.75} fill="currentColor" />
    </button>
  );
}

function NowPlaying({ it, onGo }: { it: Item; onGo: () => void }) {
  const t = useT();
  const muteTab = useStore((s) => s.muteTab);
  const info = it.e.info;
  const canPrev = Boolean(info?.actions.includes('previoustrack') || info?.hasEl);
  const canNext = Boolean(info?.actions.includes('nexttrack'));
  const artist = info?.artist || '';
  const host = hostOf(it.tab.url);
  return (
    <div className="mp-now">
      <div className="mp-head">
        <Cover it={it} size="lg" />
        <div className="mp-meta">
          <div className="mp-title" title={titleOf(it)}>
            {titleOf(it)}
          </div>
          {artist && <div className="mp-artist">{artist}</div>}
          {host && <div className="mp-host">{host}</div>}
        </div>
      </div>
      <Seek it={it} />
      <div className="mp-controls">
        <button
          type="button"
          className="mp-ctl"
          disabled={!canPrev}
          title={t('media.prev')}
          aria-label={t('media.prev')}
          onClick={() => void controlTabMedia(it.tab.id, 'previoustrack')}
        >
          <SkipBack size={18} strokeWidth={1.75} fill="currentColor" />
        </button>
        <PlayPause it={it} big />
        <button
          type="button"
          className="mp-ctl"
          disabled={!canNext}
          title={canNext ? t('media.next') : t('media.nextUnavailable')}
          aria-label={t('media.next')}
          onClick={() => void controlTabMedia(it.tab.id, 'nexttrack')}
        >
          <SkipForward size={18} strokeWidth={1.75} fill="currentColor" />
        </button>
      </div>
      <div className="mp-foot">
        <button type="button" className="mp-link" onClick={() => muteTab(it.tab.id)}>
          {it.tab.muted ? (
            <VolumeX size={14} strokeWidth={1.75} />
          ) : (
            <Volume2 size={14} strokeWidth={1.75} />
          )}
          {it.tab.muted ? t('media.unmute') : t('media.mute')}
        </button>
        <button type="button" className="mp-link" onClick={onGo}>
          {t('media.goTo')}
        </button>
      </div>
    </div>
  );
}

function Ring({ it }: { it: Item }) {
  const info = it.e.info;
  const frac = info && info.dur > 0 ? Math.min(1, info.pos / info.dur) : 0;
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <svg className="mp-ring" viewBox="0 0 40 40" aria-hidden>
      <circle className="mp-ring-track" cx="20" cy="20" r={r} />
      <circle
        className="mp-ring-fill"
        cx="20"
        cy="20"
        r={r}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - frac)}
      />
    </svg>
  );
}

export function MediaMiniPlayer({ motionOff }: { motionOff: boolean }) {
  const t = useT();
  const entries = useMediaEntries();
  const tabs = useStore((s) => s.tabs);
  const setActive = useStore((s) => s.setActive);
  const [open, setOpen] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);

  const items: Item[] = [];
  for (const e of entries) {
    const tab = tabs.find((x) => x.id === e.tabId);
    if (tab && !tab.discarded) items.push({ e, tab });
  }
  const top = items[0];
  const sel = items.find((x) => x.tab.id === selId) ?? top;

  useEffect(() => {
    setMediaPopoverOpen(open);
    return () => setMediaPopoverOpen(false);
  }, [open]);

  useEffect(() => {
    if (!top && open) setOpen(false);
  }, [top, open]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      setPos({ left: Math.round(r.right + 10), bottom: Math.max(8, Math.round(window.innerHeight - r.bottom)) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (ev: PointerEvent) => {
      const n = ev.target as Node | null;
      if (n && (popRef.current?.contains(n) || btnRef.current?.contains(n))) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    const onBlur = () => setOpen(false);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [open]);

  const dur = motionOff ? 0 : 0.18;
  const others = items.filter((x) => x !== sel);

  return (
    <>
      <AnimatePresence initial={false}>
        {top && (
          <motion.button
            key="mp"
            ref={btnRef}
            type="button"
            className={`side-rail-btn mp-dock ${open ? 'is-open' : ''} ${top.e.playing ? 'is-playing' : ''}`}
            title={titleOf(top)}
            aria-label={`${t('media.nowPlaying')}: ${titleOf(top)}`}
            aria-expanded={open}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={{ duration: dur, ease: [0.2, 0.8, 0.2, 1] }}
            onClick={() => {
              setSelId(null);
              setOpen((v) => !v);
            }}
          >
            <Ring it={top} />
            <Cover it={top} size="sm" />
          </motion.button>
        )}
      </AnimatePresence>
      {createPortal(
        <AnimatePresence>
          {open && sel && pos && (
            <motion.div
              ref={popRef}
              className="mp-pop"
              role="dialog"
              aria-label={t('media.nowPlaying')}
              style={{ left: pos.left, bottom: pos.bottom, transformOrigin: 'left bottom' }}
              initial={{ opacity: 0, scale: 0.96, x: -6 }}
              animate={{ opacity: 1, scale: 1, x: 0 }}
              exit={{ opacity: 0, scale: 0.97, x: -4 }}
              transition={{ duration: motionOff ? 0 : 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <NowPlaying
                it={sel}
                onGo={() => {
                  setActive(sel.tab.id);
                  setOpen(false);
                }}
              />
              {others.length > 0 && (
                <ul className="mp-list">
                  {others.map((it) => (
                    <li key={it.tab.id}>
                      <div
                        className="mp-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelId(it.tab.id)}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault();
                            setSelId(it.tab.id);
                          }
                        }}
                      >
                        <Cover it={it} size="md" />
                        <span className="mp-row-text">
                          <span className="mp-row-title">{titleOf(it)}</span>
                          <span className="mp-row-sub">
                            {it.e.info?.artist || hostOf(it.tab.url)}
                          </span>
                        </span>
                        <PlayPause it={it} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
