import { useState } from 'react';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { useT } from '../../../i18n';
import { useStore, type UiLocale } from '../../../store';
import { HOME_URL } from '../../../store/constants';
import { FieldRow, SettingsGroup, Toggle } from '../SettingsControls';

/**
 * General options, split across categories:
 *  - general:   language, name, home page, startup, spell check
 *  - downloads: where files go
 *  - tabs:      picture-in-picture, link preview
 *  - search:    how searches open
 */
export function GeneralSection({
  part = 'general',
}: {
  part?: 'general' | 'downloads' | 'tabs' | 'search';
}) {
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const t = useT();
  const isVioHome = !settings.homepage || settings.homepage === HOME_URL;
  const [homeMode, setHomeMode] = useState<'vio' | 'custom'>(isVioHome ? 'vio' : 'custom');

  if (part === 'downloads') {
    return (
      <div className="settings-stack">
        <SettingsGroup title={t('settings.general.downloads')}>
          <Toggle
            label={t('settings.general.askWhere')}
            on={settings.downloadsAskWhere}
            onChange={(v) => patchSettings({ downloadsAskWhere: v })}
          />
          <FieldRow label={t('settings.general.downloadsFolder')}>
            <Input
              value={settings.downloadsFolder || ''}
              onChange={(e) => patchSettings({ downloadsFolder: e.target.value })}
              placeholder="C:\\Users\\…\\Downloads"
            />
          </FieldRow>
        </SettingsGroup>
      </div>
    );
  }

  if (part === 'tabs') {
    return (
      <div className="settings-stack">
        <SettingsGroup title={t('settings.tabs.behavior')}>
          <Toggle
            label={t('settings.general.linkPreview')}
            on={settings.linkPreviewEnabled !== false}
            onChange={(v) => patchSettings({ linkPreviewEnabled: v })}
          />
          <Toggle
            label={t('settings.general.autoPip')}
            on={settings.autoPipOnTabSwitch}
            onChange={(v) => patchSettings({ autoPipOnTabSwitch: v })}
          />
        </SettingsGroup>
      </div>
    );
  }

  if (part === 'search') {
    return (
      <div className="settings-stack">
        <SettingsGroup title={t('settings.search.opening')}>
          <Toggle
            label={t('settings.general.newTabIsSearch')}
            on={settings.newTabIsSearch}
            onChange={(v) => patchSettings({ newTabIsSearch: v })}
          />
          <Toggle
            label={t('settings.general.openSearchInNewTab')}
            on={settings.openSearchInNewTab}
            onChange={(v) => patchSettings({ openSearchInNewTab: v })}
          />
        </SettingsGroup>
      </div>
    );
  }

  return (
    <div className="settings-stack">
      <SettingsGroup title={t('settings.general.app')}>
        <FieldRow label={t('settings.general.uiLocale')}>
          <Select
            aria-label={t('settings.general.uiLocale')}
            value={settings.uiLocale || 'pl'}
            onChange={(v) => patchSettings({ uiLocale: v as UiLocale })}
            options={[
              { value: 'pl', label: t('settings.general.localePl') },
              { value: 'en', label: t('settings.general.localeEn') },
            ]}
          />
        </FieldRow>
        <FieldRow label={t('settings.general.appName')}>
          <Input
            value={settings.appName}
            onChange={(e) => patchSettings({ appName: e.target.value })}
          />
        </FieldRow>
        <FieldRow label={t('settings.general.homepage')}>
          <Select
            aria-label={t('settings.general.homepage')}
            value={homeMode}
            onChange={(v) => {
              const mode = v as 'vio' | 'custom';
              setHomeMode(mode);
              if (mode === 'vio') patchSettings({ homepage: HOME_URL });
            }}
            options={[
              { value: 'vio', label: t('settings.general.homepageVio') },
              { value: 'custom', label: t('settings.general.homepageCustom') },
            ]}
          />
        </FieldRow>
        {homeMode === 'custom' && (
          <FieldRow label={t('settings.general.homepageUrl')}>
            <Input
              value={isVioHome ? '' : settings.homepage}
              onChange={(e) => patchSettings({ homepage: e.target.value.trim() || HOME_URL })}
              placeholder="https://"
              spellCheck={false}
            />
          </FieldRow>
        )}
        <Toggle
          label={t('settings.perf.spellcheck')}
          on={settings.perfSpellcheck}
          onChange={(v) => patchSettings({ perfSpellcheck: v })}
        />
      </SettingsGroup>

      <SettingsGroup title={t('settings.general.behavior')}>
        <FieldRow label={t('settings.general.onStartup')}>
          <Select
            aria-label={t('settings.general.onStartup')}
            value={settings.startupMode || 'session'}
            onChange={(v) =>
              patchSettings({
                startupMode: v as 'session' | 'newtab' | 'pages',
              })
            }
            options={[
              { value: 'session', label: t('settings.general.startupSession') },
              { value: 'newtab', label: t('settings.general.startupNewtab') },
              { value: 'pages', label: t('settings.general.startupPages') },
            ]}
          />
        </FieldRow>
        {(settings.startupMode || 'session') === 'pages' && (
          <FieldRow
            label={t('settings.general.startupPagesLabel')}
            desc={t('settings.general.startupPagesDesc')}
          >
            <textarea
              rows={4}
              value={settings.startupPages || ''}
              onChange={(e) => patchSettings({ startupPages: e.target.value })}
              placeholder={'https://example.com\nhttps://wikipedia.org'}
            />
          </FieldRow>
        )}
        <Toggle
          label={t('settings.general.openExternalInApp')}
          on={settings.openExternalInApp}
          onChange={(v) => patchSettings({ openExternalInApp: v })}
        />
      </SettingsGroup>
    </div>
  );
}
