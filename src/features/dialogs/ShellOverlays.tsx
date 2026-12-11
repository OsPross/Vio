import { Suspense, type Dispatch, type SetStateAction } from 'react';
import { AnimatePresence } from 'motion/react';
import { getWindowMode } from '../../lib/windowBoot';
import { normalizeInput, useStore } from '../../store';
import { CommandPalette, Onboarding, TabArchiveOverlay, TaskManagerOverlay } from './lazy';

export type ShellOverlaysProps = {
  taskMgrOpen: boolean;
  setTaskMgrOpen: Dispatch<SetStateAction<boolean>>;
  archiveOpen: boolean;
  setArchiveOpen: Dispatch<SetStateAction<boolean>>;
  paletteOpen: boolean;
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setDraft: Dispatch<SetStateAction<string>>;
  go: (raw: string, opts?: { typed?: boolean; fromSuggest?: boolean }) => void;
};

export function ShellOverlays({
  taskMgrOpen,
  setTaskMgrOpen,
  archiveOpen,
  setArchiveOpen,
  paletteOpen,
  setPaletteOpen,
  setDraft,
  go,
}: ShellOverlaysProps) {
  const newTab = useStore((s) => s.newTab);
  const setActive = useStore((s) => s.setActive);
  const setView = useStore((s) => s.setView);
  const settings = useStore((s) => s.settings);
  const bangs = useStore((s) => s.bangs);
  const sessionReady = useStore((s) => s.sessionReady);
  const patchSettings = useStore((s) => s.patchSettings);
  const showOnboarding =
    settings.onboardingDone === false && sessionReady && getWindowMode() === 'normal';

  return (
    <>
      <Suspense fallback={null}>
        <AnimatePresence>
          {showOnboarding && (
            <Onboarding key="onboarding" onDone={() => patchSettings({ onboardingDone: true })} />
          )}
        </AnimatePresence>
      </Suspense>
      <Suspense fallback={null}>
        <TaskManagerOverlay open={taskMgrOpen} onClose={() => setTaskMgrOpen(false)} />
      </Suspense>
      <Suspense fallback={null}>
        <TabArchiveOverlay open={archiveOpen} onClose={() => setArchiveOpen(false)} />
      </Suspense>
      <Suspense fallback={null}>
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          onNavigate={(url, opts) => {
            if (opts?.newTab) newTab(normalizeInput(url, settings, bangs));
            else go(url);
          }}
          onSwitchTab={(id) => {
            setActive(id);
            setView('browser');
          }}
          onRunBang={(fill) => {
            setDraft(fill);
            document.getElementById('omnibox-input')?.focus();
          }}
        />
      </Suspense>
    </>
  );
}
