import { Lock, Search, TriangleAlert } from 'lucide-react';
import { useT } from '../../i18n';
import { SitePanel } from './SitePanel';

type Props = {
  url: string;
  webContentsId: number | undefined;
  tor: boolean;
  isPrivate: boolean;
};

/** Address-bar icon; on a web page it opens the site panel. */
export function SiteSecurityIcon({ url, webContentsId, tor, isPrivate }: Props) {
  const t = useT();
  const web = /^https?:\/\//i.test(url);
  const http = /^http:\/\//i.test(url);
  const className = `omnibox-sec ${tor ? 'tor' : http ? 'warn' : web ? 'ok' : ''}`;
  const icon = tor ? (
    <span aria-hidden style={{ fontSize: 13, lineHeight: 1 }}>
      ◉
    </span>
  ) : http ? (
    <TriangleAlert size={16} strokeWidth={1.75} />
  ) : web ? (
    <Lock size={16} strokeWidth={1.75} />
  ) : (
    <Search size={16} strokeWidth={1.6} />
  );

  if (web && webContentsId) {
    return (
      <SitePanel
        url={url}
        webContentsId={webContentsId}
        tor={tor}
        isPrivate={isPrivate}
        className={className}
      >
        {icon}
      </SitePanel>
    );
  }
  const title = tor
    ? t('chrome.connectionTor')
    : http
      ? t('chrome.connectionHttp')
      : web
        ? t('chrome.connectionHttps')
        : t('chrome.connectionHome');
  return (
    <span className={className} title={title}>
      {icon}
    </span>
  );
}
