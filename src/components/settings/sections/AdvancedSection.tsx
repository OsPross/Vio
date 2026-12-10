import { useCallback, useEffect, useState } from 'react';
import { useT } from '../../../i18n';
import { useStore } from '../../../store';
import { useAppInfo } from '../../../hooks/useAppInfo';
import { FieldRow, Row, SettingsGroup, Toggle } from '../SettingsControls';
import { SoulLog } from './SoulLog';

type DevSyncCommit = { hash: string; author: string; subject: string };
type DevSyncCheck = {
  ok: boolean;
  error?: string;
  dirty?: boolean;
  behind?: number;
  ahead?: number;
  canFastForward?: boolean;
  message?: string;
  commits?: DevSyncCommit[];
};

export function AdvancedSection({ part = 'advanced' }: { part?: 'advanced' | 'about' } = {}) {
  const settings = useStore((s) => s.settings);
  const patchSettings = useStore((s) => s.patchSettings);
  const resetSettings = useStore((s) => s.resetSettings);
  const t = useT();

  const [devSyncOn, setDevSyncOn] = useState(false);
  const [devBusy, setDevBusy] = useState(false);
  const [devMsg, setDevMsg] = useState<string | null>(null);
  const [devCheck, setDevCheck] = useState<DevSyncCheck | null>(null);

  const [updBusy, setUpdBusy] = useState(false);
  const [updMsg, setUpdMsg] = useState<string | null>(null);
  const [updReady, setUpdReady] = useState(false);
  const [updPct, setUpdPct] = useState<number | null>(null);
  const appInfo = useAppInfo();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const info = await window.shell?.appInfo?.();
      const av = await window.shell?.devSyncAvailable?.();
      if (cancelled) return;
      setDevSyncOn(Boolean(av?.available) && info?.packaged === false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const off = window.shell?.onUpdateStatus?.((p) => {
      if (p.status === 'downloading') {
        const pct = Number((p.info as { percent?: number } | undefined)?.percent);
        setUpdPct(Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0);
        setUpdMsg(t('settings.advanced.updateDownloading'));
        return;
      }
      setUpdPct(null);
      if (p.status === 'downloaded') {
        setUpdReady(true);
        setUpdMsg(t('settings.advanced.updateDownloaded'));
      } else if (p.status === 'available') {
        setUpdMsg(t('settings.advanced.updateAvailable'));
      } else if (p.status === 'not-available') {
        setUpdMsg(t('settings.advanced.updateNotAvailable'));
      } else if (p.status === 'error') {
        setUpdMsg(String(p.error || t('settings.advanced.updateError')));
      }
    });
    return () => off?.();
  }, [t]);

  const onDevCheck = useCallback(async () => {
    setDevBusy(true);
    setDevMsg(null);
    try {
      const r = (await window.shell?.devSyncCheck?.()) as DevSyncCheck;
      setDevCheck(r || null);
      setDevMsg(r?.error || r?.message || null);
    } finally {
      setDevBusy(false);
    }
  }, []);

  const onDevApply = useCallback(async () => {
    if (!devCheck?.canFastForward) return;
    const n = devCheck.behind || 0;
    const authorsList = [...new Set((devCheck.commits || []).map((c) => c.author))].join(', ');
    const authors = authorsList ? t('settings.advanced.devPullAuthors', { authors: authorsList }) : '';
    const ok = confirm(t('settings.advanced.devPullConfirm', { n, authors }));
    if (!ok) return;
    setDevBusy(true);
    setDevMsg(null);
    try {
      const r = await window.shell?.devSyncApply?.();
      setDevMsg(r?.error || r?.message || null);
      if (!r?.ok) setDevBusy(false);
    } catch (err) {
      setDevMsg(String((err as Error)?.message || err));
      setDevBusy(false);
    }
  }, [devCheck, t]);

  const onUpdateCheck = useCallback(async () => {
    setUpdBusy(true);
    setUpdMsg(null);
    try {
      const r = await window.shell?.updateCheck?.();
      if (!r?.ok) setUpdMsg(t('settings.advanced.updateCheckFail'));
    } finally {
      setUpdBusy(false);
    }
  }, [t]);

  const onUpdateInstall = useCallback(async () => {
    setUpdBusy(true);
    try {
      const r = await window.shell?.updateInstall?.();
      if (!r?.ok) setUpdMsg(r?.error || t('settings.advanced.updateInstallFail'));
    } finally {
      setUpdBusy(false);
    }
  }, [t]);

  return (
    <div className="settings-stack">
      {part === 'about' && (
        <div className="about-vio">
          <img className="about-vio-icon" src="./vio-256.png" alt="" width={96} height={96} />
          <h3 className="about-vio-name">{settings.appName?.trim() || 'Vio'}</h3>
          <p className="about-vio-version">
            {appInfo ? t('settings.advanced.versionLabel', { v: appInfo.appVersion }) : ' '}
          </p>
          {updReady ? (
            <button
              type="button"
              className="sbtn primary"
              disabled={updBusy}
              onClick={() => void onUpdateInstall()}
            >
              {t('settings.advanced.restartToInstall')}
            </button>
          ) : (
            <button
              type="button"
              className="sbtn"
              disabled={updBusy || updPct != null}
              onClick={() => void onUpdateCheck()}
            >
              {t('settings.advanced.checkUpdatesBtn')}
            </button>
          )}
          {updPct != null && (
            <div
              className="about-vio-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(updPct)}
            >
              <i style={{ transform: `scaleX(${updPct / 100})` }} />
            </div>
          )}
          <p className="about-vio-status" aria-live="polite">
            {updMsg || ' '}
          </p>
        </div>
      )}
      {part === 'advanced' && (
      <SettingsGroup title={t('settings.advanced.devtools')}>
        <Toggle
          label={t('settings.advanced.allowInspect')}
          hint={t('settings.advanced.allowInspectHint')}
          on={settings.allowInspect}
          onChange={(v) => patchSettings({ allowInspect: v })}
        />
      </SettingsGroup>
      )}
      {part === 'advanced' && (
      <SettingsGroup title={t('settings.advanced.soul')}>
        <Toggle
          label={t('settings.advanced.automationEnabled')}
          hint={t('settings.advanced.automationHint')}
          on={settings.automationEnabled}
          onChange={(v) => patchSettings({ automationEnabled: v })}
        />
        {settings.automationEnabled && <SoulLog />}
      </SettingsGroup>
      )}

      {part === 'advanced' && devSyncOn && (
        <SettingsGroup title={t('settings.advanced.devCollab')}>
          <Row label={t('settings.advanced.checkRemote')}>
            <button type="button" className="sbtn" disabled={devBusy} onClick={() => void onDevCheck()}>
              {t('settings.advanced.checkChanges')}
            </button>
          </Row>
          {devCheck?.commits && devCheck.commits.length > 0 && (
            <ul className="snote" style={{ margin: '0.5rem 0', paddingLeft: '1.2rem' }}>
              {devCheck.commits.map((c) => (
                <li key={c.hash}>
                  <code>{c.hash}</code> · {c.author} — {c.subject}
                </li>
              ))}
            </ul>
          )}
          <Row label={t('settings.advanced.downloadChanges')}>
            <button
              type="button"
              className="sbtn"
              disabled={devBusy || !devCheck?.canFastForward}
              onClick={() => void onDevApply()}
            >
              {t('settings.advanced.fetchChanges')}
            </button>
          </Row>
          {devMsg && <p className="snote">{devMsg}</p>}
        </SettingsGroup>
      )}


      {part === 'advanced' && (
      <SettingsGroup title={t('settings.advanced.reset')}>
        <Row label={t('settings.advanced.resetAllLabel')}>
          <button
            type="button"
            className="sbtn danger-text"
            onClick={() => {
              if (confirm(t('settings.advanced.resetAllConfirm'))) resetSettings();
            }}
          >
            {t('settings.advanced.resetAll')}
          </button>
        </Row>
      </SettingsGroup>
      )}
    </div>
  );
}
