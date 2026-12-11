import type { RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Globe } from 'lucide-react';
import { getTabThumb, useTabThumbsVersion } from '../../lib/tabThumbs';
import { useStore } from '../../store';

/**
 * Small preview that follows the cursor while a tab is being torn off.
 * Uses the hover-preview thumbnail when there is one, otherwise favicon + title.
 * Position is written straight to the element (transform) by the drag handler.
 */
export function TabDragGhost({
  tabId,
  ghostRef,
}: {
  tabId: string | null;
  ghostRef: RefObject<HTMLDivElement | null>;
}) {
  useTabThumbsVersion();
  const tab = useStore((s) => (tabId ? s.tabs.find((t) => t.id === tabId) : undefined));
  if (!tabId || !tab) return null;
  const thumb = tab.discarded ? null : getTabThumb(tab.id, tab.url);
  return createPortal(
    <div ref={ghostRef} className="tab-drag-ghost" style={{ transform: 'translate(-9999px, -9999px)' }} aria-hidden>
      {thumb ? <img className="tab-drag-ghost-thumb" src={thumb} alt="" draggable={false} /> : null}
      <div className="tab-drag-ghost-meta">
        {tab.favicon ? (
          <img src={tab.favicon} alt="" width={14} height={14} draggable={false} />
        ) : (
          <Globe size={13} strokeWidth={1.8} />
        )}
        <span>{tab.title || tab.url}</span>
      </div>
    </div>,
    document.body,
  );
}
