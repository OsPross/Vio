/** Build a session snapshot for main process (Tor tabs stripped). */

import { isTorTab, type ClosedTab, type Tab, type TabGroup } from '../store';

export function buildSessionSnapshot(
  tabs: Tab[],
  activeId: string,
  closedTabs: ClosedTab[],
  navByTabId: Record<string, Tab['navHistory']>,
  groups: TabGroup[] = [],
) {
  const normal = tabs.filter((t) => !isTorTab(t));
  const active = normal.some((t) => t.id === activeId)
    ? activeId
    : normal.find((t) => t.pinned)?.id || normal[0]?.id || null;

  return {
    activeId: active,
    tabs: normal.map((t, index) => ({
      id: t.id,
      url: t.url,
      title: t.title,
      favicon: t.favicon,
      pinned: Boolean(t.pinned),
      ...(t.groupId && !t.pinned ? { groupId: t.groupId } : {}),
      index,
      navHistory: navByTabId[t.id] || t.navHistory || null,
    })),
    groups: groups
      .filter((g) => normal.some((t) => t.groupId === g.id))
      .map((g) => ({ id: g.id, name: g.name, color: g.color, collapsed: Boolean(g.collapsed) })),
    closedTabs: closedTabs
      .filter((c) => c && !/\.onion\b/i.test(c.url || '') && c.url !== 'about:tor')
      .slice(0, 25),
  };
}
