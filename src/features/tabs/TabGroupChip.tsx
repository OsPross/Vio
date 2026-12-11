import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useT } from '../../i18n';
import { fitMenu } from '../../lib/fitMenu';
import { MENU_MOTION } from '../../lib/motionPresets';
import { TAB_GROUP_COLORS, useStore, type TabGroup } from '../../store';

export type GroupEditorState = { groupId: string; x: number; y: number } | null;

export function TabGroupChip({
  group,
  count,
  layoutOn,
  onEdit,
}: {
  group: TabGroup;
  count: number;
  layoutOn: boolean;
  onEdit: (groupId: string, el: HTMLElement) => void;
}) {
  const tr = useT();
  const toggle = useStore((s) => s.toggleTabGroupCollapsed);
  const name = group.name.trim();
  return (
    <motion.button
      type="button"
      layout={layoutOn ? 'position' : false}
      className={`tab-group-chip ${name ? '' : 'is-unnamed'} ${group.collapsed ? 'is-collapsed' : ''}`}
      style={{ '--tab-group-color': `var(--group-${group.color})` } as React.CSSProperties}
      aria-expanded={!group.collapsed}
      aria-label={name || tr('tabs.groupUnnamed')}
      title={group.collapsed ? tr('tabs.groupExpand') : tr('tabs.groupCollapse')}
      onClick={() => toggle(group.id)}
      onDoubleClick={(e) => onEdit(group.id, e.currentTarget)}
      onContextMenu={(e) => {
        e.preventDefault();
        onEdit(group.id, e.currentTarget);
      }}
    >
      {name ? <span className="tab-group-name">{name}</span> : <span className="tab-group-dot" />}
      {group.collapsed && <span className="tab-group-count">{count}</span>}
    </motion.button>
  );
}

export function TabGroupEditor({
  state,
  onClose,
}: {
  state: GroupEditorState;
  onClose: () => void;
}) {
  const tr = useT();
  const group = useStore((s) => (state ? s.tabGroups.find((g) => g.id === state.groupId) : undefined));
  const updateTabGroup = useStore((s) => s.updateTabGroup);
  const ungroupTabs = useStore((s) => s.ungroupTabs);
  const closeTabGroup = useStore((s) => s.closeTabGroup);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state) requestAnimationFrame(() => inputRef.current?.focus());
  }, [state?.groupId]);

  return (
    <AnimatePresence>
      {state && group && (
        <div
          className="tab-ctx-backdrop"
          onMouseDown={onClose}
          onContextMenu={(e) => {
            e.preventDefault();
            onClose();
          }}
        >
          <motion.div
            {...MENU_MOTION}
            className="tab-ctx-menu tab-group-editor"
            ref={fitMenu}
            style={{ left: state.x, top: state.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <input
              ref={inputRef}
              className="tab-group-input"
              value={group.name}
              placeholder={tr('tabs.groupNamePlaceholder')}
              aria-label={tr('tabs.groupNamePlaceholder')}
              maxLength={60}
              onChange={(e) => updateTabGroup(group.id, { name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') onClose();
              }}
            />
            <div className="tab-group-swatches" role="radiogroup" aria-label={tr('tabs.groupColor')}>
              {TAB_GROUP_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={group.color === c}
                  aria-label={tr(`tabs.groupColors.${c}`)}
                  title={tr(`tabs.groupColors.${c}`)}
                  className={`tab-group-swatch ${group.color === c ? 'is-on' : ''}`}
                  style={{ '--tab-group-color': `var(--group-${c})` } as React.CSSProperties}
                  onClick={() => updateTabGroup(group.id, { color: c })}
                />
              ))}
            </div>
            <hr />
            <button
              type="button"
              onClick={() => {
                ungroupTabs(group.id);
                onClose();
              }}
            >
              {tr('tabs.groupUngroup')}
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                closeTabGroup(group.id);
              }}
            >
              {tr('tabs.groupClose')}
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
