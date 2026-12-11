import { useEffect, useState } from 'react';
import { useTabLoading } from './tabLoading';

type Phase = 'idle' | 'start' | 'run' | 'done';

/** Thin accent line under the toolbar. Render with key={tabId} so tabs don't share a state. */
export function LoadingLine({ tabId }: { tabId: string }) {
  const loading = useTabLoading(tabId);
  const [phase, setPhase] = useState<Phase>('idle');

  useEffect(() => {
    if (loading) {
      setPhase('start');
      const raf = requestAnimationFrame(() => requestAnimationFrame(() => setPhase('run')));
      return () => cancelAnimationFrame(raf);
    }
    setPhase((p) => (p === 'idle' ? 'idle' : 'done'));
    const timer = setTimeout(() => setPhase('idle'), 500);
    return () => clearTimeout(timer);
  }, [loading]);

  if (phase === 'idle') return null;
  return <span className={`load-line is-${phase}`} aria-hidden />;
}
