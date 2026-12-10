import type { CSSProperties } from 'react';
import { Cpu } from 'lucide-react';
import { useT } from '../i18n';
import { useMetrics } from '../lib/useMetrics';
import { useStore } from '../store';

function Stat({ value, label, detail }: { value: number | null; label: string; detail?: string }) {
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div
      className="hw-res-stat"
      role="img"
      aria-label={value == null ? label : `${label} ${Math.round(pct)}%`}
    >
      <span className="hw-res-head">
        <span className="hw-res-label">{label}</span>
        <strong className="hw-res-value">
          {value == null ? '—' : Math.round(pct)}
          <small>%</small>
        </strong>
      </span>
      <span className="hw-res-bar" style={{ '--pct': pct / 100 } as CSSProperties}>
        <i />
      </span>
      <span className="hw-res-detail">{detail ?? ' '}</span>
    </div>
  );
}

const gb = (mb: number) => (mb / 1024).toFixed(mb >= 10240 ? 0 : 1);

export function ResourcesWidget({ size, preview }: { size: 'S' | 'M' | 'L'; preview?: boolean }) {
  const t = useT();
  const lowPower = useStore((s) => s.settings.perfLowPowerClock);
  const data = useMetrics(!preview, lowPower);

  const cpu = preview ? 34 : data ? (data.system.cpu ?? 0) : null;
  const ram = preview ? 58 : data ? (data.system.memPercent ?? 0) : null;
  const ramDetail = preview
    ? t('widgets.ui.resources.ramOf', { used: '9.3', total: '16' })
    : data && data.system.memTotalMb > 0
      ? t('widgets.ui.resources.ramOf', {
          used: gb(data.system.memUsedMb),
          total: gb(data.system.memTotalMb),
        })
      : undefined;

  return (
    <div className={`hw-resources hw-size-${size}`}>
      <Stat value={cpu} label={t('widgets.ui.resources.cpu')} detail={t('widgets.ui.resources.cpuDetail')} />
      <Stat value={ram} label={t('widgets.ui.resources.ram')} detail={ramDetail} />
    </div>
  );
}

export const ResourcesIcon = Cpu;
