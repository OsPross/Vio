import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import {
  ArrowLeft,
  Download,
  Filter,
  Info,
  LayoutGrid,
  Lock,
  Palette,
  Puzzle,
  Search,
  SlidersHorizontal,
  Home,
  Wrench,
  X,
} from 'lucide-react';
import { useT } from '../../i18n';
import { useStore, type SettingsTab } from '../../store';
import { sectionTransition } from '../../lib/motionPresets';
import { useMotionOff } from '../../hooks/useMotionOff';
import { PasswordsPanel } from '../PasswordsPanel';
import { ResourcesPanel } from '../metrics/ResourcesPanel';
import { SettingsGroup, SettingsSearchProvider } from './SettingsControls';
import { AdblockSection } from './sections/AdblockSection';
import { AdvancedSection } from './sections/AdvancedSection';
import { AppearanceSection } from './sections/AppearanceSection';
import { ExtensionsSection } from './sections/ExtensionsSection';
import { GeneralSection } from './sections/GeneralSection';
import { HomeSection } from './sections/HomeSection';
import { PerformanceSection } from './sections/PerformanceSection';
import { PrivacySection } from './sections/PrivacySection';
import { SearchSection } from './sections/SearchSection';
import { ShortcutsSection } from './sections/ShortcutsSection';
import { SidebarSection } from './sections/SidebarSection';
import { SETTINGS_SEARCH_EVENT, takePendingSettingsSearch } from '../../lib/settingsJump';

/** Categories shown in the list (order = list order). */
type CategoryId =
  | 'general'
  | 'look'
  | 'home'
  | 'search'
  | 'tabs'
  | 'downloads'
  | 'privacy'
  | 'adblock'
  | 'extensions'
  | 'advanced'
  | 'about';

/**
 * Old tab ids (menus, shortcuts, the shield, persisted state) still work: they open the
 * category the options moved to and scroll to the matching group.
 */
const ALIASES: Partial<Record<SettingsTab, { cat: CategoryId; anchor?: string }>> = {
  sidebar: { cat: 'look', anchor: 'sidebar' },
  shortcuts: { cat: 'home', anchor: 'shortcuts' },
  passwords: { cat: 'privacy', anchor: 'passwords' },
  performance: { cat: 'advanced', anchor: 'performance' },
  resources: { cat: 'advanced', anchor: 'resources' },
};

type Category = {
  id: CategoryId;
  icon: ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }>;
  /** Rendered in the category view. */
  render: () => ReactNode;
  /** Rendered in search results (live panels are left out). */
  search?: () => ReactNode;
};

function Anchor({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div className="settings-anchor" data-settings-anchor={id}>
      {children}
    </div>
  );
}

export function SettingsPage() {
  const appName = useStore((s) => s.settings.appName);
  const settingsTab = useStore((s) => s.settingsTab);
  const setView = useStore((s) => s.setView);
  const setSettingsTab = useStore((s) => s.setSettingsTab);
  const t = useT();
  const motionOff = useMotionOff();
  const sectionMotion = sectionTransition(motionOff);
  // The command palette can open Settings already filtered to one option.
  const [query, setQuery] = useState(() => takePendingSettingsSearch() ?? '');
  useEffect(() => {
    const on = (e: Event) => {
      takePendingSettingsSearch();
      setQuery(String((e as CustomEvent<string>).detail ?? ''));
    };
    window.addEventListener(SETTINGS_SEARCH_EVENT, on);
    return () => window.removeEventListener(SETTINGS_SEARCH_EVENT, on);
  }, []);
  const bodyRef = useRef<HTMLDivElement>(null);

  const alias = ALIASES[settingsTab];
  const current: CategoryId = alias ? alias.cat : (settingsTab as CategoryId);

  const categories = useMemo(
    (): Category[] => [
      {
        id: 'general',
        icon: SlidersHorizontal,
        render: () => <GeneralSection part="general" />,
      },
      {
        id: 'look',
        icon: Palette,
        render: () => (
          <>
            <AppearanceSection />
            <Anchor id="sidebar">
              <SidebarSection />
            </Anchor>
          </>
        ),
      },
      {
        id: 'home',
        icon: Home,
        render: () => (
          <>
            <HomeSection />
            <Anchor id="shortcuts">
              <ShortcutsSection />
            </Anchor>
          </>
        ),
      },
      {
        id: 'search',
        icon: Search,
        render: () => (
          <>
            <SearchSection part="search" />
            <GeneralSection part="search" />
          </>
        ),
      },
      {
        id: 'tabs',
        icon: LayoutGrid,
        render: () => (
          <>
            <GeneralSection part="tabs" />
            <PerformanceSection part="tabs" />
          </>
        ),
      },
      { id: 'downloads', icon: Download, render: () => <GeneralSection part="downloads" /> },
      {
        id: 'privacy',
        icon: Lock,
        render: () => (
          <>
            <PrivacySection />
            <Anchor id="passwords">
              <div className="settings-stack">
                <SettingsGroup title={t('settings.nav.passwords')} anchor="passwords">
                  <PasswordsPanel />
                </SettingsGroup>
              </div>
            </Anchor>
            <SearchSection part="tor" />
          </>
        ),
        search: () => (
          <>
            <PrivacySection />
            <SearchSection part="tor" />
          </>
        ),
      },
      { id: 'adblock', icon: Filter, render: () => <AdblockSection /> },
      { id: 'extensions', icon: Puzzle, render: () => <ExtensionsSection /> },
      {
        id: 'advanced',
        icon: Wrench,
        render: () => (
          <>
            <Anchor id="performance">
              <PerformanceSection part="advanced" />
            </Anchor>
            <AdvancedSection part="advanced" />
            <Anchor id="resources">
              <div className="settings-stack">
                <SettingsGroup title={t('settings.nav.resources')}>
                  <ResourcesPanel active />
                </SettingsGroup>
              </div>
            </Anchor>
          </>
        ),
        search: () => (
          <>
            <PerformanceSection part="advanced" />
            <AdvancedSection part="advanced" />
          </>
        ),
      },
      { id: 'about', icon: Info, render: () => <AdvancedSection part="about" /> },
    ],
    [t],
  );

  const label = (id: CategoryId) => t(`settings.nav.${id}`);
  const active = categories.find((c) => c.id === current) ?? categories[0];
  const searching = query.trim().length > 0;

  // Opened via an old tab id → scroll to the group the options moved to.
  useEffect(() => {
    if (!alias?.anchor || searching) return;
    const id = requestAnimationFrame(() => {
      bodyRef.current
        ?.querySelector(`[data-settings-anchor="${alias.anchor}"]`)
        ?.scrollIntoView({ block: 'start', behavior: motionOff ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(id);
  }, [alias?.anchor, searching, motionOff]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [current, searching]);

  return (
    <div className="settings-page">
      <aside className="settings-nav">
        <button type="button" className="settings-back" onClick={() => setView('browser')}>
          <ArrowLeft size={16} strokeWidth={1.6} />
          {t('settings.backToBrowser')}
        </button>

        <div className="settings-brand">
          <div>
            <strong>{t('settings.brand')}</strong>
            <span>{appName || 'Vio'}</span>
          </div>
        </div>

        <label className="settings-search">
          <Search size={14} strokeWidth={1.75} aria-hidden />
          <input
            type="search"
            value={query}
            placeholder={t('settings.searchPlaceholder')}
            aria-label={t('settings.searchPlaceholder')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault();
                e.stopPropagation();
                setQuery('');
              }
            }}
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="settings-search-clear"
              aria-label={t('common.clear')}
              onClick={() => setQuery('')}
            >
              <X size={12} strokeWidth={2} />
            </button>
          ) : null}
        </label>

        <nav className="settings-nav-groups" aria-label={t('settings.brand')}>
          <LayoutGroup id="settings-nav">
            <div className="settings-nav-group">
              {categories.map((item) => {
                const Icon = item.icon;
                const on = !searching && current === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`settings-nav-item ${on ? 'active' : ''}`}
                    aria-current={on ? 'page' : undefined}
                    onClick={() => {
                      setQuery('');
                      setSettingsTab(item.id);
                    }}
                  >
                    {on && !motionOff && (
                      <motion.span
                        className="settings-nav-indicator"
                        layoutId="settings-nav-active"
                        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                      />
                    )}
                    {on && motionOff && <span className="settings-nav-indicator" />}
                    <Icon size={16} strokeWidth={1.6} aria-hidden />
                    <strong>{label(item.id)}</strong>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </nav>
      </aside>

      <div className="settings-body" ref={bodyRef}>
        {searching ? (
          <SettingsSearchProvider query={query}>
            <div className="settings-search-results">
              {categories.map((c) => (
                <section key={c.id} className="settings-search-cat">
                  <h2 className="settings-search-cat-title">{label(c.id)}</h2>
                  {(c.search ?? c.render)()}
                </section>
              ))}
            </div>
            <p className="settings-search-empty">{t('settings.searchEmpty')}</p>
          </SettingsSearchProvider>
        ) : (
          <>
            <header className="settings-hero">
              <h2>{label(active.id)}</h2>
            </header>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={active.id}
                className="settings-section-fade"
                initial={sectionMotion.initial}
                animate={sectionMotion.animate}
                exit={sectionMotion.exit}
                transition={sectionMotion.transition}
              >
                {active.render()}
              </motion.div>
            </AnimatePresence>
          </>
        )}
      </div>
    </div>
  );
}
