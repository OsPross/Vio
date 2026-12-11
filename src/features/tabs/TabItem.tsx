import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import { motion } from 'motion/react';
import { useSortable } from '@dnd-kit/sortable';
import { Globe, Moon, X } from 'lucide-react';
import { PerfGate } from '../../components/PerfGate';
import { useT } from '../../i18n';
import { formatUrlPlain } from '../../lib/url-display';
import { sleepTabNow } from '../../lib/tabDiscard';
import { isInternalPageUrl, titleForInternalUrl } from '../../lib/tabNavigate';
import { EASE_SPRING, type tabTransition } from '../../lib/motionPresets';
import { isPrivateTab, isTorTab, type Tab, type TabGroupColor } from '../../store';

type TabMotion = ReturnType<typeof tabTransition>;

export type TabItemProps = {
  tab: Tab;
  active: boolean;
  hot: number;
  motionOff: boolean;
  /** Layout animation is paused right around a drag so transforms do not fight. */
  layoutOn: boolean;
  /** Right after a drop: jump transforms to 0 (the reorder already moved the tab). */
  snapX: boolean;
  /** Being torn off the strip: shown faded, a ghost follows the cursor. */
  detaching?: boolean;
  tabMotion: TabMotion;
  groupColor?: TabGroupColor;
  onActivate: (id: string) => void;
  onClose: (id: string) => void;
  onMenu: (e: ReactMouseEvent, id: string) => void;
  onHoverEnter: (id: string, el: HTMLElement) => void;
  onHoverLeave: () => void;
};

export function TabItem({
  tab: t,
  active,
  hot,
  motionOff,
  layoutOn,
  snapX,
  detaching,
  tabMotion,
  groupColor,
  onActivate,
  onClose,
  onMenu,
  onHoverEnter,
  onHoverLeave,
}: TabItemProps) {
  const tr = useT();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({ id: t.id });
  const x = transform?.x ?? 0;
  const style = {
    originX: 0,
    zIndex: isDragging ? 2 : undefined,
    ...(groupColor ? { '--tab-group-color': `var(--group-${groupColor})` } : {}),
  } as unknown as CSSProperties;

  const label =
    t.discarded && !active
      ? tr('tabs.discardedTitle', { title: t.title || formatUrlPlain(t.url) || tr('tabs.untitled') })
      : t.mode === 'tor'
        ? tr('tabs.torTabTitle')
        : t.title || (t.url ? formatUrlPlain(t.url) : undefined);

  return (
    <motion.button
      ref={setNodeRef}
      type="button"
      layout={layoutOn && !motionOff}
      {...attributes}
      {...listeners}
      aria-label={label}
      data-tab-id={t.id}
      className={`tab ${active ? 'active' : ''} ${t.mode === 'tor' ? 'tor-tab' : ''} ${t.mode === 'private' ? 'private-tab' : ''} ${t.pinned ? 'pinned' : ''} ${t.muted ? 'muted-tab' : ''} ${t.discarded && !active ? 'is-discarded' : ''} ${groupColor ? 'in-group' : ''} ${isDragging ? 'is-dragging' : ''} ${detaching ? 'is-detaching' : ''}`}
      onClick={() => onActivate(t.id)}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') onHoverEnter(t.id, e.currentTarget);
      }}
      onPointerLeave={onHoverLeave}
      onPointerDown={(e) => {
        onHoverLeave();
        listeners?.onPointerDown?.(e);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e, t.id);
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          onClose(t.id);
        }
      }}
      initial={tabMotion.initial}
      animate={{ ...tabMotion.animate, x }}
      exit={tabMotion.exit}
      transition={{
        ...tabMotion.transition,
        // The dragged tab follows the pointer 1:1; neighbours slide aside.
        x: isDragging || motionOff || snapX ? { duration: 0 } : { duration: 0.2, ease: EASE_SPRING },
      }}
      style={style}
    >
      <PerfGate id={`Tab:${t.id}`}>
        {active && !motionOff && (
          <motion.span
            className="tab-indicator"
            layoutId="tab-active-indicator"
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
          />
        )}
        {active && motionOff && <span className="tab-indicator" />}
        {t.mode === 'tor' ? (
          <span className="tab-onion" aria-hidden>
            ◉
          </span>
        ) : t.favicon ? (
          <img
            className="tab-fav"
            src={t.favicon}
            alt=""
            width={14}
            height={14}
            draggable={false}
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        ) : (
          <Globe size={12} strokeWidth={1.8} className="tab-fav-fallback" />
        )}
        <span className="tab-title">
          {isInternalPageUrl(t.url)
            ? titleForInternalUrl(t.url, isTorTab(t), isPrivateTab(t))
            : t.title || tr('tabs.untitled')}
        </span>
        {!t.pinned && hot >= 3 && !t.discarded && (
          <span className="tab-cpu-hint" title={tr('tabs.highCpuSleep')}>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                void sleepTabNow(t.id);
              }}
            >
              <Moon size={11} strokeWidth={1.75} />
            </button>
          </span>
        )}
        <span
          className="tab-x"
          role="button"
          tabIndex={-1}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClose(t.id);
          }}
        >
          <X size={12} />
        </span>
      </PerfGate>
    </motion.button>
  );
}
