import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';

type Props = {
  url: string;
  errorCode: number;
  description?: string;
  onRetry: () => void;
  /** crash | network */
  kind?: 'crash' | 'network';
};

type ErrorKind =
  | 'crash'
  | 'offline'
  | 'dns'
  | 'timeout'
  | 'certificate'
  | 'refused'
  | 'protocol'
  | 'address'
  | 'generic';

const CERT_CODES = new Set([-200, -201, -202, -203, -204, -205, -206, -207, -208, -210, -211, -212, -213, -214, -215, -216, -217, -218, -219, -324]);

export function classifyError(code: number, kind?: string, description?: string): ErrorKind {
  if (kind === 'crash' || code === -9001) return 'crash';
  if (code === -106 || code === -21) return 'offline';
  if (code === -105 || code === -137) return 'dns';
  if (code === -7 || code === -118) return 'timeout';
  if (CERT_CODES.has(code) || /CERT|SSL|CERTIFICATE/i.test(description || '')) return 'certificate';
  if (code === -102 || code === -101 || code === -100 || code === -109) return 'refused';
  if (code === -501 || code === -301) return 'protocol';
  if (code === -300 || code === -302) return 'address';
  return 'generic';
}

/** Kinds that usually fix themselves when the network comes back. */
const NETWORK_KINDS = new Set<ErrorKind>(['offline', 'dns', 'timeout', 'refused', 'generic']);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function ErrorPage({ url, errorCode, description, onRetry, kind }: Props) {
  const t = useT();
  const k = classifyError(errorCode, kind, description);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const retryRef = useRef(onRetry);
  retryRef.current = onRetry;

  // Back online → reload by itself (never for certificate problems).
  useEffect(() => {
    if (!NETWORK_KINDS.has(k)) return;
    const onOnline = () => {
      setOffline(false);
      retryRef.current();
    };
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [k]);

  const shownKind = offline && NETWORK_KINDS.has(k) ? 'offline' : k;
  const host = hostOf(url);

  return (
    <div className="page-error-overlay" role="alert">
      <div className="page-error-card">
        <h2>{t(`errors.kind.${shownKind}.title`)}</h2>
        <p className="page-error-desc">{t(`errors.kind.${shownKind}.text`, { host })}</p>
        {host ? <p className="page-error-host">{host}</p> : null}
        <div className="page-error-actions">
          <button type="button" className="sbtn primary" onClick={onRetry}>
            {t('errors.tryAgain')}
          </button>
        </div>
        {shownKind === 'offline' ? (
          <p className="page-error-wait">{t('errors.autoReload')}</p>
        ) : null}
        {kind !== 'crash' ? (
          <details className="page-error-details">
            <summary>{t('errors.details')}</summary>
            <p>{t('errors.errorCode', { code: errorCode })}</p>
            {description ? <p>{description}</p> : null}
            <p className="page-error-url">{url}</p>
          </details>
        ) : null}
      </div>
    </div>
  );
}
