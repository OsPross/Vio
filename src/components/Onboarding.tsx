import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useT } from '../i18n';
import { countChromeImportPreview, parseChromeBookmarksJson } from '../lib/bookmarksChrome';
import { EASE_SPRING } from '../lib/motionPresets';
import { SEARCH_ENGINES, THEMES, useStore, type SearchEngine, type ThemeId } from '../store';

type Profile = { browser: string; path: string; exists: boolean };
type ImportState = { browser: string; status: 'busy' | 'done' | 'none' | 'error'; count?: number } | null;

const STEPS = 3;
const ENGINES: SearchEngine[] = ['brave', 'google', 'ddg', 'startpage', 'bing', 'ecosia', 'qwant'];
const THEME_CHOICES: { id: ThemeId; key: 'light' | 'dark' }[] = [
  { id: 'paper', key: 'light' },
  { id: 'midnight', key: 'dark' },
];

/**
 * First run (fresh profile only): theme, search engine, bookmarks from another browser.
 * "Skip" is always there; finishing or skipping sets settings.onboardingDone.
 */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const t = useT();
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const mergeImportedBookmarks = useStore((s) => s.mergeImportedBookmarks);
  const motionOff = Boolean(settings.perfReduceMotion || !settings.uiMotion);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [imp, setImp] = useState<ImportState>(null);

  useEffect(() => {
    void window.shell
      ?.bookmarksDiscoverProfiles?.()
      .then((list) => {
        if (Array.isArray(list)) setProfiles((list as Profile[]).filter((p) => p.exists));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDone();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStep(next);
  };

  const importFrom = async (p: Profile) => {
    setImp({ browser: p.browser, status: 'busy' });
    try {
      // Main only reads the Bookmarks file of known browser profiles (read-only).
      const text = await window.shell?.bookmarksReadProfile?.(p.path);
      const count = text ? countChromeImportPreview(text) : 0;
      if (!text || !count) {
        setImp({ browser: p.browser, status: 'none' });
        return;
      }
      mergeImportedBookmarks(parseChromeBookmarksJson(text));
      setImp({ browser: p.browser, status: 'done', count });
    } catch {
      setImp({ browser: p.browser, status: 'error' });
    }
  };

  const slide = motionOff
    ? { initial: false as const, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, x: 16 * dir },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -16 * dir },
      };

  return (
    <motion.div
      className="onb-root"
      role="dialog"
      aria-modal="true"
      aria-label={t('onboarding.label')}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: motionOff ? 0 : 0.24 }}
    >
      <motion.div
        className="onb-panel"
        initial={motionOff ? false : { opacity: 0, y: 8, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: motionOff ? 0 : 0.24, ease: EASE_SPRING }}
      >
        <button type="button" className="onb-skip" onClick={onDone}>
          {t('onboarding.skip')}
        </button>

        <div className="onb-body">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={step}
              className="onb-step"
              {...slide}
              transition={{ duration: motionOff ? 0 : 0.24, ease: EASE_SPRING }}
            >
              {step === 0 && (
                <>
                  <h2 className="onb-title">{t('onboarding.welcomeTitle')}</h2>
                  <p className="onb-text">{t('onboarding.themeText')}</p>
                  <div className="onb-themes" role="radiogroup" aria-label={t('onboarding.themeText')}>
                    {THEME_CHOICES.map(({ id, key }) => {
                      const th = THEMES[id];
                      const on = key === 'light' ? settings.theme === 'paper' : settings.theme !== 'paper';
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          className={`onb-theme ${on ? 'is-on' : ''}`}
                          onClick={() => {
                            if (key === 'light') patchSettings({ theme: 'paper' });
                            else if (settings.theme === 'paper') patchSettings({ theme: 'midnight' });
                          }}
                        >
                          <span className="onb-theme-preview" style={{ background: th.bg }} aria-hidden>
                            <span style={{ background: th.elev }} />
                            <span style={{ background: th.fg3 }} />
                            <span style={{ background: th.fg3, width: '40%' }} />
                          </span>
                          <span className="onb-theme-name">{t(`onboarding.theme.${key}`)}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <h2 className="onb-title">{t('onboarding.searchTitle')}</h2>
                  <p className="onb-text">{t('onboarding.searchText')}</p>
                  <div className="onb-list" role="radiogroup" aria-label={t('onboarding.searchTitle')}>
                    {ENGINES.map((id) => {
                      const e = SEARCH_ENGINES.find((x) => x.id === id);
                      if (!e) return null;
                      const on = settings.searchEngine === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          className={`onb-option ${on ? 'is-on' : ''}`}
                          onClick={() => patchSettings({ searchEngine: id })}
                        >
                          <span className="onb-radio" aria-hidden />
                          {e.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <h2 className="onb-title">{t('onboarding.importTitle')}</h2>
                  <p className="onb-text">{t('onboarding.importText')}</p>
                  {profiles.length ? (
                    <div className="onb-list">
                      {profiles.map((p) => {
                        const mine = imp?.browser === p.browser ? imp : null;
                        return (
                          <button
                            key={p.browser}
                            type="button"
                            className={`onb-option ${mine?.status === 'done' ? 'is-on' : ''}`}
                            disabled={imp?.status === 'busy' || mine?.status === 'done'}
                            onClick={() => void importFrom(p)}
                          >
                            <span className="onb-option-main">{t('onboarding.importFrom', { browser: p.browser })}</span>
                            <span className="onb-option-side">
                              {mine?.status === 'busy'
                                ? t('onboarding.importBusy')
                                : mine?.status === 'done'
                                  ? t('onboarding.importDone', { n: mine.count ?? 0 })
                                  : mine?.status === 'none'
                                    ? t('onboarding.importNone')
                                    : mine?.status === 'error'
                                      ? t('onboarding.importError')
                                      : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="onb-text onb-muted">{t('onboarding.importNoBrowsers')}</p>
                  )}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="onb-foot">
          <div className="onb-dots" aria-label={t('onboarding.stepOf', { n: step + 1, total: STEPS })}>
            {Array.from({ length: STEPS }, (_, i) => (
              <span key={i} className={i === step ? 'is-on' : ''} />
            ))}
          </div>
          <div className="onb-actions">
            {step > 0 && (
              <button type="button" className="onb-btn" onClick={() => go(step - 1)}>
                {t('onboarding.back')}
              </button>
            )}
            {step < STEPS - 1 ? (
              <button type="button" className="onb-btn onb-btn-primary" onClick={() => go(step + 1)}>
                {t('onboarding.next')}
              </button>
            ) : (
              <button type="button" className="onb-btn onb-btn-primary" onClick={onDone}>
                {t('onboarding.done')}
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
