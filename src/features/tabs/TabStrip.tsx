import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Plus } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
} from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { useT } from '../../i18n';
import { sleepTabNow } from '../../lib/tabDiscard';
import { BOOKMARKS_BAR_FOLDER_ID, isPrivateTab, isTorTab, useStore } from '../../store';
import { fitMenu } from '../../lib/fitMenu';
import { tabTransition, MENU_MOTION } from '../../lib/motionPresets';
import { pruneTabGroups } from '../../store/tabGroupsSlice';
import { TabHoverCard, useTabHoverCard } from './TabHoverCard';
import { TabItem } from './TabItem';
import { TabSwitcher } from './TabSwitcher';
import { TabDragGhost } from './TabDragGhost';
import { canTearOff, tearOffTab, useTabReceive } from '../../lib/tabTearOff';
import { TabGroupChip, TabGroupEditor, type GroupEditorState } from './TabGroupChip';
import { addBookmarkWithToast } from '../../lib/bookmarkToast';

export type TabMenuState = { x: number; y: number; tabId: string } | null;
export type NewTabMenuState = { x: number; y: number } | null;

export type TabStripProps = {
  hotTabs: Record<string, number>;
  torBusy: boolean;
  openTorTab: (url?: string) => void | Promise<void>;
  tabMenu: TabMenuState;
  newTabMenu: NewTabMenuState;
  setTabMenu: Dispatch<SetStateAction<TabMenuState>>;
  setNewTabMenu: Dispatch<SetStateAction<NewTabMenuState>>;
};

type DragPhase = 'idle' | 'dragging' | 'dropped';

export function TabStrip({
  hotTabs,
  torBusy,
  openTorTab,
  tabMenu,
  newTabMenu,
  setTabMenu,
  setNewTabMenu,
}: TabStripProps) {
  const {
    tabs,
    activeId,
    closedTabs,
    newTab,
    newTabBeside,
    closeTab,
    setActive,
    pinTab,
    muteTab,
    reopenClosedTab,
    closeOtherTabs,
    closeTabsToRight,
    duplicateTab,
    settings,
    tabGroups,
  } = useStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeId: s.activeId,
      closedTabs: s.closedTabs,
      newTab: s.newTab,
      newTabBeside: s.newTabBeside,
      closeTab: s.closeTab,
      setActive: s.setActive,
      pinTab: s.pinTab,
      muteTab: s.muteTab,
      reopenClosedTab: s.reopenClosedTab,
      closeOtherTabs: s.closeOtherTabs,
      closeTabsToRight: s.closeTabsToRight,
      duplicateTab: s.duplicateTab,
      settings: s.settings,
      tabGroups: s.tabGroups,
    })),
  );

  const tr = useT();

  const motionOff =
    settings.perfReduceMotion ||
    !settings.uiMotion ||
    (typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const tabMotion = tabTransition(Boolean(motionOff));

  const [dragPhase, setDragPhase] = useState<DragPhase>('idle');
  const [groupEditor, setGroupEditor] = useState<GroupEditorState>(null);
  const [menuView, setMenuView] = useState<'main' | 'groups'>('main');
  const hoverCard = useTabHoverCard(Boolean(tabMenu || newTabMenu || groupEditor || dragPhase !== 'idle'));
  const pointerStart = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  // Tear-off: the dragged tab left the strip (>40 px vertically or out of the window).
  const [detachId, setDetachId] = useState<string | null>(null);
  const detachRef = useRef(false);
  useTabReceive();
  // No drop target while tearing off, so the neighbours close the gap.
  const collision: CollisionDetection = (args) => (detachRef.current ? [] : closestCenter(args));

  const pointerAt = (delta: { x: number; y: number }) => {
    const s = pointerStart.current;
    return s ? { x: s.x + delta.x, y: s.y + delta.y, sx: s.sx + delta.x, sy: s.sy + delta.y } : null;
  };
  const overBookmarksBar = (x: number, y: number) =>
    Boolean(document.elementFromPoint(x, y)?.closest('.bookmarks-bar'));

  const onDragMove = (ev: DragMoveEvent) => {
    const p = pointerAt(ev.delta);
    const rect = stripRef.current?.getBoundingClientRect();
    if (!p || !rect) return;
    const outOfWindow = p.x < 0 || p.y < 0 || p.x > window.innerWidth || p.y > window.innerHeight;
    const away = p.y < rect.top - 40 || p.y > rect.bottom + 40;
    const next =
      (outOfWindow || away) && !overBookmarksBar(p.x, p.y) && canTearOff(String(ev.active.id));
    if (next !== detachRef.current) {
      detachRef.current = next;
      setDetachId(next ? String(ev.active.id) : null);
    }
    if (ghostRef.current) ghostRef.current.style.transform = `translate(${p.x + 12}px, ${p.y + 12}px)`;
  };

  const endDetach = () => {
    detachRef.current = false;
    setDetachId(null);
    document.documentElement.classList.remove('tab-dragging');
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // Groups without tabs disappear; the active tab never hides inside a collapsed group.
  useEffect(() => {
    const st = useStore.getState();
    const pruned = pruneTabGroups(st.tabGroups, st.tabs);
    if (pruned !== st.tabGroups) st.setTabGroups(pruned);
  }, [tabs]);
  useEffect(() => {
    const gid = tabs.find((t) => t.id === activeId)?.groupId;
    const g = gid ? tabGroups.find((x) => x.id === gid) : undefined;
    if (g?.collapsed) useStore.getState().toggleTabGroupCollapsed(g.id);
  }, [activeId, tabs, tabGroups]);
  useEffect(() => {
    if (!tabMenu) setMenuView('main');
  }, [tabMenu]);

  const groupById = new Map(tabGroups.map((g) => [g.id, g]));
  const visibleTabs = tabs.filter((t) => {
    const g = t.groupId ? groupById.get(t.groupId) : undefined;
    return !g?.collapsed;
  });

  const openGroupEditor = (groupId: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setGroupEditor({ groupId, x: r.left, y: r.bottom + 4 });
  };

  const onDragEnd = (ev: DragEndEvent) => {
    setDragPhase('dropped');
    const tearing = detachRef.current;
    endDetach();
    // Released over the bookmarks bar: keep the old "drag a tab to bookmark it" gesture.
    const start = pointerStart.current;
    const p = pointerAt(ev.delta);
    if (start && p) {
      const { x, y } = p;
      const hit = document.elementFromPoint(x, y);
      const tab = tabs.find((t) => t.id === String(ev.active.id));
      if (tearing && tab && !hit?.closest('.bookmarks-bar')) {
        // Leaves this window (and its group); main picks the target window.
        void tearOffTab(tab.id, p.sx, p.sy);
      } else if (hit?.closest('.bookmarks-bar') && tab && /^https?:\/\//i.test(tab.url) && !isTorTab(tab)) {
        addBookmarkWithToast({
          title: tab.title || tab.url,
          url: tab.url,
          folderId: BOOKMARKS_BAR_FOLDER_ID,
        });
      } else if (ev.over && ev.over.id !== ev.active.id) {
        useStore.getState().moveTab(String(ev.active.id), String(ev.over.id));
      }
    }
    pointerStart.current = null;
    requestAnimationFrame(() => requestAnimationFrame(() => setDragPhase('idle')));
  };

  const renderStrip = () => {
    const out: React.ReactNode[] = [];
    const seen = new Set<string>();
    for (const t of tabs) {
      const g = t.groupId ? groupById.get(t.groupId) : undefined;
      if (g && !seen.has(g.id)) {
        seen.add(g.id);
        out.push(
          <TabGroupChip
            key={`group-${g.id}`}
            group={g}
            count={tabs.filter((x) => x.groupId === g.id).length}
            layoutOn={dragPhase === 'idle' && !motionOff}
            onEdit={openGroupEditor}
          />,
        );
      }
      if (g?.collapsed) continue;
      out.push(
        <TabItem
          key={t.id}
          tab={t}
          active={t.id === activeId}
          hot={hotTabs[t.id] || 0}
          motionOff={Boolean(motionOff)}
          layoutOn={dragPhase === 'idle'}
          snapX={dragPhase === 'dropped'}
          detaching={detachId === t.id}
          tabMotion={tabMotion}
          groupColor={g?.color}
          onActivate={setActive}
          onClose={closeTab}
          onMenu={(e, id) => setTabMenu({ x: e.clientX, y: e.clientY, tabId: id })}
          onHoverEnter={hoverCard.enter}
          onHoverLeave={hoverCard.leave}
        />,
      );
    }
    return out;
  };

  return (
    <>
      <div
        className="tabs"
        ref={stripRef}
        onDragOver={(e) => {
          if (
            e.dataTransfer.types.includes('text/uri-list') ||
            e.dataTransfer.types.includes('Files')
          ) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'link';
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const uri = e.dataTransfer.getData('text/uri-list').split('\n')[0]?.trim();
          if (uri) {
            const st = useStore.getState();
            const tab = st.tabs.find((t) => t.id === st.activeId);
            if (isTorTab(tab)) {
              const part = st.tabs.find((t) => t.mode === 'tor')?.partition;
              if (part) st.newTorTab({ url: uri, partition: part });
            } else {
              newTab(uri);
            }
            return;
          }
          const file = e.dataTransfer.files?.[0];
          if (file) {
            const path = (file as File & { path?: string }).path;
            if (path) {
              const fileUrl = path.startsWith('file:')
                ? path
                : `file:///${path.replace(/\\/g, '/').replace(/^\/+/, '')}`;
              newTab(fileUrl);
            }
          }
        }}
      >
        <DndContext
          sensors={sensors}
          collisionDetection={collision}
          onDragMove={onDragMove}
          onDragStart={(ev) => {
            const e = ev.activatorEvent as PointerEvent;
            pointerStart.current = { x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY };
            // Pages would swallow pointer moves; let the drag see them everywhere.
            document.documentElement.classList.add('tab-dragging');
            setDragPhase('dragging');
          }}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            endDetach();
            pointerStart.current = null;
            setDragPhase('dropped');
            requestAnimationFrame(() => setDragPhase('idle'));
          }}
        >
          <SortableContext items={visibleTabs.map((t) => t.id)} strategy={horizontalListSortingStrategy}>
            <LayoutGroup id="chrome-tabs">
              <AnimatePresence initial={false} mode="popLayout">
                {renderStrip()}
              </AnimatePresence>
            </LayoutGroup>
          </SortableContext>
        </DndContext>
        <TabHoverCard hover={hoverCard.hover} motionOff={Boolean(motionOff)} />
        <TabDragGhost tabId={detachId} ghostRef={ghostRef} />
        <button
          type="button"
          className="tab-add"
          title={tr('tabs.newTabTitle')}
          onClick={() => newTab()}
          onContextMenu={(e) => {
            e.preventDefault();
            setNewTabMenu({ x: e.clientX, y: e.clientY });
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const target = e.currentTarget;
            const timer = window.setTimeout(() => {
              const r = target.getBoundingClientRect();
              setNewTabMenu({ x: r.left, y: r.bottom + 4 });
            }, 450);
            const clear = () => {
              window.clearTimeout(timer);
              target.removeEventListener('pointerup', clear);
              target.removeEventListener('pointerleave', clear);
            };
            target.addEventListener('pointerup', clear);
            target.addEventListener('pointerleave', clear);
          }}
        >
          <Plus size={15} strokeWidth={1.8} />
        </button>
      </div>

      <TabGroupEditor state={groupEditor} onClose={() => setGroupEditor(null)} />
      <TabSwitcher motionOff={Boolean(motionOff)} />
      <AnimatePresence>{newTabMenu && (
        <div
          className="tab-ctx-backdrop"
          onMouseDown={() => setNewTabMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setNewTabMenu(null);
          }}
        >
          <motion.div {...MENU_MOTION}
            className="tab-ctx-menu"
            ref={fitMenu}
            style={{ left: newTabMenu.x, top: newTabMenu.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                newTab();
                setNewTabMenu(null);
              }}
            >
              {tr('tabs.newTab')}
              <kbd>Ctrl+T</kbd>
            </button>
            <button
              type="button"
              disabled={torBusy}
              onClick={() => {
                setNewTabMenu(null);
                void openTorTab();
              }}
            >
              {tr('tabs.newTorTab')}
              <kbd>Shift+Alt+N</kbd>
            </button>
            <button
              type="button"
              onClick={() => {
                setNewTabMenu(null);
                void window.shell?.newWindow?.({ boot: 'tor' });
              }}
            >
              {tr('tabs.newTorWindow')}
            </button>
          </motion.div>
        </div>
      )}</AnimatePresence>
      <AnimatePresence>{tabMenu && (
        <div
          className="tab-ctx-backdrop"
          onMouseDown={() => setTabMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setTabMenu(null);
          }}
        >
          <motion.div {...MENU_MOTION}
            className="tab-ctx-menu"
            ref={fitMenu}
            style={{ left: tabMenu.x, top: tabMenu.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {(() => {
              const tab = tabs.find((x) => x.id === tabMenu.tabId);
              const tor = isTorTab(tab);
              const priv = isPrivateTab(tab);
              const st = useStore.getState();
              if (menuView === 'groups' && tab) {
                return (
                  <>
                    <button type="button" onClick={() => setMenuView('main')}>
                      {tr('tabs.groupBack')}
                    </button>
                    <hr />
                    <button
                      type="button"
                      onClick={() => {
                        const r = { x: tabMenu.x, y: tabMenu.y };
                        const gid = st.createTabGroup(tab.id);
                        setTabMenu(null);
                        if (gid) setGroupEditor({ groupId: gid, ...r });
                      }}
                    >
                      {tr('tabs.groupNew')}
                    </button>
                    {tabGroups
                      .filter((g) => g.id !== tab.groupId)
                      .map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          className="tab-ctx-group-row"
                          onClick={() => {
                            st.addTabToGroup(tab.id, g.id);
                            setTabMenu(null);
                          }}
                        >
                          <span
                            className="tab-group-dot"
                            style={{ '--tab-group-color': `var(--group-${g.color})` } as React.CSSProperties}
                          />
                          {g.name.trim() || tr('tabs.groupUnnamed')}
                        </button>
                      ))}
                  </>
                );
              }
              return (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      newTabBeside(tabMenu.tabId);
                      setTabMenu(null);
                    }}
                  >
                    {tr('tabs.newTabBeside')}
                    <kbd>Ctrl+T</kbd>
                  </button>
                  <button
                    type="button"
                    disabled={tor}
                    onClick={() => {
                      duplicateTab(tabMenu.tabId);
                      setTabMenu(null);
                    }}
                  >
                    {tr('tabs.duplicate')}
                  </button>
                  <button
                    type="button"
                    disabled={tor}
                    onClick={() => {
                      if (tab) pinTab(tab.id);
                      setTabMenu(null);
                    }}
                  >
                    {tab?.pinned ? tr('tabs.unpin') : tr('tabs.pin')}
                  </button>
                  <button
                    type="button"
                    disabled={tor || !tab || tab.url.startsWith('about:')}
                    onClick={() => {
                      if (tab) muteTab(tab.id);
                      setTabMenu(null);
                    }}
                  >
                    {tab?.muted ? tr('tabs.unmute') : tr('tabs.mute')}
                  </button>
                  <button
                    type="button"
                    disabled={tor || !tab?.url || tab.url.startsWith('about:')}
                    onClick={() => {
                      const u = tab?.url;
                      setTabMenu(null);
                      if (u) void openTorTab(u);
                    }}
                  >
                    {tr('tabs.openInTor')}
                  </button>
                  <button
                    type="button"
                    disabled={
                      !tab ||
                      tab.id === activeId ||
                      Boolean(tab.discarded) ||
                      tor ||
                      priv ||
                      !tab.url ||
                      tab.url.startsWith('about:') ||
                      tab.url.startsWith('djxxr://')
                    }
                    onClick={() => {
                      const id = tabMenu.tabId;
                      setTabMenu(null);
                      void sleepTabNow(id);
                    }}
                  >
                    {tr('tabs.sleepNow')}
                  </button>
                  <hr />
                  <button
                    type="button"
                    disabled={!tab || Boolean(tab.pinned)}
                    onClick={() => {
                      if (!tab) return;
                      if (!tabGroups.length) {
                        const r = { x: tabMenu.x, y: tabMenu.y };
                        const gid = st.createTabGroup(tab.id);
                        setTabMenu(null);
                        if (gid) setGroupEditor({ groupId: gid, ...r });
                      } else setMenuView('groups');
                    }}
                  >
                    {tabGroups.length ? tr('tabs.groupAddTo') : tr('tabs.groupNewWithTab')}
                  </button>
                  {tab?.groupId && (
                    <button
                      type="button"
                      onClick={() => {
                        st.removeTabFromGroup(tab.id);
                        setTabMenu(null);
                      }}
                    >
                      {tr('tabs.groupRemoveFrom')}
                    </button>
                  )}
                  <hr />
                  <button
                    type="button"
                    onClick={() => {
                      closeOtherTabs(tabMenu.tabId);
                      setTabMenu(null);
                    }}
                  >
                    {tr('tabs.closeOthers')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeTabsToRight(tabMenu.tabId);
                      setTabMenu(null);
                    }}
                  >
                    {tr('tabs.closeToRight')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeTab(tabMenu.tabId);
                      setTabMenu(null);
                    }}
                  >
                    {tr('tabs.closeTab')}
                    <kbd>Ctrl+W</kbd>
                  </button>
                  <hr />
                  <button
                    type="button"
                    disabled={!closedTabs.length || tor || priv}
                    onClick={() => {
                      reopenClosedTab();
                      setTabMenu(null);
                    }}
                  >
                    {tr('tabs.reopenClosed')}
                    {closedTabs.length ? ` (${closedTabs.length})` : ''}
                    <kbd>Ctrl+Shift+T</kbd>
                  </button>
                </>
              );
            })()}
          </motion.div>
        </div>
      )}</AnimatePresence>
    </>
  );
}
