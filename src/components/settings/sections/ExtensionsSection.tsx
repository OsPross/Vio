import { useEffect, useState } from 'react';
import { useT } from '../../../i18n';
import { EXTENSIONS_URL, useStore } from '../../../store';
import { Row, SettingsGroup } from '../SettingsControls';

const WEBSTORE = 'https://chromewebstore.google.com/';

/** Extensions are managed on their own page; settings only link to it. */
export function ExtensionsSection() {
  const t = useT();
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void window.shell
      ?.extensionsList?.()
      .then((res) => {
        const list = Array.isArray(res) ? res : (res as { extensions?: unknown[] })?.extensions;
        if (alive) setCount(Array.isArray(list) ? list.length : 0);
      })
      .catch(() => {
        if (alive) setCount(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  const open = (url: string) => {
    const st = useStore.getState();
    st.newTab(url);
    st.setView('browser');
  };

  return (
    <div className="settings-stack">
      <SettingsGroup title={t('settings.nav.extensions')}>
        <Row label={t('settings.extensions.installed', { n: count ?? '–' })}>
          <button type="button" className="sbtn" onClick={() => open(EXTENSIONS_URL)}>
            {t('settings.extensions.manage')}
          </button>
        </Row>
        <Row label={t('internal.extOpenWebStore')}>
          <button type="button" className="sbtn text" onClick={() => open(WEBSTORE)}>
            {t('settings.extensions.open')}
          </button>
        </Row>
      </SettingsGroup>
    </div>
  );
}
