import { useEffect, useRef, useState, type KeyboardEvent as RKE } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronRight } from 'lucide-react';
import { useT } from '../i18n';
import { fitMenu } from '../lib/fitMenu';
import { MENU_MOTION } from '../lib/motionPresets';
import { toast } from '../lib/toast';
import { SEARCH_ENGINES, useStore } from '../store';

type PageMenu = Parameters<Parameters<NonNullable<Window['shell']>['onPageMenu']>[0]>[0];
type PageMenuItem = PageMenu['items'][number];
type Open = PageMenu & { left: number; top: number };

type Guest = HTMLElement & { getWebContentsId?: () => number };

function guestById(id: number): Guest | null {
  for (const el of document.querySelectorAll<Guest>('webview')) {
    try {
      if (el.getWebContentsId?.() === id) return el;
    } catch {
      /* not attached yet */
    }
  }
  return null;
}

/** Hidden entries out, no leading / doubled / trailing separators. */
function tidy(items: PageMenuItem[]): PageMenuItem[] {
  const out: PageMenuItem[] = [];
  for (const it of items) {
    if (!it.visible) continue;
    if (it.type === 'separator' && (!out.length || out[out.length - 1].type === 'separator'))
      continue;
    out.push(it);
  }
  if (out[out.length - 1]?.type === 'separator') out.pop();
  return out;
}

/** The page's right-click menu, drawn like Vio's other menus. Actions run in main. */
export function PageContextMenu() {
  const t = useT();
  const engineId = useStore((s) => s.settings.searchEngine);
  const activeId = useStore((s) => s.activeId);
  const [menu, setMenu] = useState<Open | null>(null);
  const [expanded, setExpanded] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const off = window.shell?.onPageMenu?.((m) => {
      setExpanded('');
      // Electron reports the click in window coordinates.
      setMenu({ ...m, left: m.x, top: m.y });
    });
    return () => off?.();
  }, []);

  useEffect(() => setMenu(null), [activeId]);

  const close = () => {
    if (menu) guestById(menu.webContentsId)?.focus();
    setMenu(null);
  };

  useEffect(() => {
    if (!menu) return;
    const gone = () => setMenu(null);
    window.addEventListener('blur', gone);
    window.addEventListener('resize', gone);
    return () => {
      window.removeEventListener('blur', gone);
      window.removeEventListener('resize', gone);
    };
  }, [menu]);

  const onKeyDown = (e: RKE<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...(menuRef.current?.querySelectorAll('button:not(:disabled)') ?? [])];
    if (!rows.length) return;
    const at = rows.indexOf(document.activeElement as Element);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length;
    (rows[next] as HTMLButtonElement).focus();
  };

  const run = (path: number[], tag: string) => {
    if (!menu) return;
    // Main needs page coordinates for "copy image" / "inspect": send where the page starts.
    const rect = guestById(menu.webContentsId)?.getBoundingClientRect();
    const offset = { x: rect?.left ?? 0, y: rect?.top ?? 0 };
    void window.shell?.pageMenuRun?.(menu.token, path, offset).then((r) => {
      if (r?.ok && tag === 'copy-link') toast(t('toast.linkCopied'), { id: 'copied' });
    });
    setMenu(null);
  };

  const engine = SEARCH_ENGINES.find((e) => e.id === engineId)?.label;

  const rows = (items: PageMenuItem[], parent: number[]) =>
    tidy(items).map((it) => {
      const path = [...parent, it.index];
      const key = path.join('.');
      if (it.type === 'separator') return <hr key={key} />;
      const label =
        it.tag === 'search' && engine ? t('menu.searchWith', { engine }) : it.label;
      const sub = it.items;
      return (
        <div key={key} className="page-ctx-entry">
          <button
            type="button"
            role="menuitem"
            disabled={!it.enabled}
            aria-expanded={sub ? expanded === key : undefined}
            onClick={() => (sub ? setExpanded(expanded === key ? '' : key) : run(path, it.tag))}
          >
            <span className="page-ctx-label">
              {it.icon && <img src={it.icon} alt="" width={16} height={16} />}
              {label}
            </span>
            {sub ? (
              <ChevronRight size={13} strokeWidth={1.75} />
            ) : it.checked ? (
              <Check size={13} strokeWidth={2} />
            ) : it.accelerator ? (
              <kbd>{it.accelerator.replace(/CmdOrCtrl|CommandOrControl/g, 'Ctrl')}</kbd>
            ) : null}
          </button>
          {sub && expanded === key && <div className="page-ctx-sub">{rows(sub, path)}</div>}
        </div>
      );
    });

  return (
    <AnimatePresence>
      {menu && (
        <div
          key="page-menu"
          className="tab-ctx-backdrop"
          onMouseDown={close}
          onContextMenu={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <motion.div
            key={menu.token}
            ref={(el) => {
              menuRef.current = el;
              fitMenu(el);
              if (el && !el.contains(document.activeElement)) el.focus();
            }}
            tabIndex={-1}
            role="menu"
            className="tab-ctx-menu page-ctx-menu"
            style={{ left: menu.left, top: menu.top }}
            onKeyDown={onKeyDown}
            onMouseDown={(e) => e.stopPropagation()}
            {...MENU_MOTION}
          >
            {rows(menu.items, [])}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
