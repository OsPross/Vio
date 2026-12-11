import { useMemo } from 'react';
import { buildQrSvg } from '../lib/miniQr';
import { useT } from '../i18n';
import { copyLinkWithToast } from '../lib/copyLink';

type Props = {
  url: string;
  onClose: () => void;
};

export function QrShareDialog({ url, onClose }: Props) {
  const t = useT();
  const qr = useMemo(() => buildQrSvg(url), [url]);

  return (
    <div className="app-dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="app-dialog"
        role="dialog"
        aria-label={t('dialogs.qrTitle')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h2>{t('dialogs.qrTitle')}</h2>
        <p className="app-dialog-sub">{t('dialogs.qrHint')}</p>
        {qr ? (
          // The code itself is always black on white (scanners), whatever the theme.
          <div
            className="qr-frame"
            style={{ width: qr.px, height: qr.px }}
            aria-label={t('dialogs.qrTitle')}
            dangerouslySetInnerHTML={{ __html: qr.svg }}
          />
        ) : (
          <p className="app-dialog-note">{t('dialogs.qrTooLong')}</p>
        )}
        <code className="app-dialog-url">{url}</code>
        <div className="app-dialog-actions">
          <button
            type="button"
            className="sbtn ghost"
            onClick={() => {
              copyLinkWithToast(url);
            }}
          >
            {t('dialogs.qrCopy')}
          </button>
          <button type="button" className="sbtn" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}

type AboutProps = {
  info: { appVersion: string; electron: string; chrome: string; node: string; platform: string };
  onClose: () => void;
};

export function AboutDialog({ info, onClose }: AboutProps) {
  return (
    <div className="app-dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="app-dialog"
        role="dialog"
        aria-label="O Vio"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="about-hero" style={{ marginBottom: 12 }}>
          <div className="about-logo" aria-hidden>
            <img src="./vio-256.png" alt="" width={48} height={48} />
          </div>
          <div>
            <h2>Vio</h2>
            <p className="app-dialog-sub">Prywatna przeglądarka na Electronie</p>
          </div>
        </div>
        <dl className="about-dl">
          <div>
            <dt>Wersja aplikacji</dt>
            <dd>{info.appVersion}</dd>
          </div>
          <div>
            <dt>Electron</dt>
            <dd>{info.electron}</dd>
          </div>
          <div>
            <dt>Chromium</dt>
            <dd>{info.chrome}</dd>
          </div>
          <div>
            <dt>Node</dt>
            <dd>{info.node}</dd>
          </div>
          <div>
            <dt>Platforma</dt>
            <dd>{info.platform}</dd>
          </div>
        </dl>
        <div className="app-dialog-actions">
          <button type="button" className="sbtn" onClick={onClose}>
            Zamknij
          </button>
        </div>
      </div>
    </div>
  );
}
