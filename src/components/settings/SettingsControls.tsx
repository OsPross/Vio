import { createContext, useContext, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Switch } from '../ui';
import { splitMatch } from '../../features/suggest/suggestModel';

/**
 * Settings search: rows hide themselves when they do not match, matched text is
 * highlighted. A group whose title matches shows all of its rows.
 */
type SearchState = { query: string; groupMatch: boolean };
const SettingsSearchContext = createContext<SearchState>({ query: '', groupMatch: false });

export function SettingsSearchProvider({ query, children }: { query: string; children: ReactNode }) {
  return (
    <SettingsSearchContext.Provider value={{ query: query.trim(), groupMatch: false }}>
      {children}
    </SettingsSearchContext.Provider>
  );
}

function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l');
}

function settingsTextMatches(query: string, ...texts: (string | undefined)[]): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  return texts.some((t) => Boolean(t) && fold(t as string).includes(q));
}

/** Row is visible for the current search (always true when not searching). */
function useRowVisible(label: string, desc?: string): boolean {
  const { query, groupMatch } = useContext(SettingsSearchContext);
  if (!query || groupMatch) return true;
  return settingsTextMatches(query, label, desc);
}

function Label({ text }: { text: string }) {
  const { query } = useContext(SettingsSearchContext);
  if (!query) return <>{text}</>;
  return (
    <>
      {splitMatch(text, query).map((p, i) =>
        p.match ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>,
      )}
    </>
  );
}

export function SettingsGroup({
  title,
  anchor,
  children,
}: {
  title: string;
  /** Target for links that open a specific group (e.g. old "Passwords" tab). */
  anchor?: string;
  children: ReactNode;
}) {
  const search = useContext(SettingsSearchContext);
  const groupMatch = Boolean(search.query) && settingsTextMatches(search.query, title);
  return (
    <section
      className="sg"
      data-settings-anchor={anchor}
      data-match={groupMatch ? '' : undefined}
    >
      <h3 className="sg-label">
        <Label text={title} />
      </h3>
      <div className="sg-block">
        <SettingsSearchContext.Provider value={{ query: search.query, groupMatch }}>
          {children}
        </SettingsSearchContext.Provider>
      </div>
    </section>
  );
}

/** Collapsible block inside a settings group — use for long lists. */
export function SettingsDisclosure({
  title,
  summary,
  badge,
  defaultOpen = false,
  children,
}: {
  title: string;
  summary?: string;
  badge?: string | number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const { query } = useContext(SettingsSearchContext);
  // While searching, matches inside must be visible.
  const isOpen = open || Boolean(query);

  return (
    <details
      className={`sfold${isOpen ? ' is-open' : ''}`}
      open={isOpen}
      onToggle={(e) => {
        if (query) return;
        const next = (e.currentTarget as HTMLDetailsElement).open;
        setOpen(next);
      }}
    >
      <summary className="sfold-sum">
        <span className="sfold-sum-copy">
          <span className="sfold-title">{title}</span>
          {summary ? <span className="sfold-desc">{summary}</span> : null}
        </span>
        {badge != null && badge !== '' ? <span className="sfold-badge">{badge}</span> : null}
        <ChevronDown size={16} strokeWidth={1.75} className="sfold-chevron" aria-hidden />
      </summary>
      <div className="sfold-body">{children}</div>
    </details>
  );
}

/** One-line toggle for dense lists (exceptions, filter lists). */
export function CompactToggle({
  label,
  detail,
  on,
  onChange,
}: {
  label: string;
  detail?: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  const visible = useRowVisible(label, detail);
  if (!visible) return null;
  const showDetail = Boolean(detail && detail !== label);

  return (
    <div className={`sdense-row${on ? ' on' : ''}`} data-srow="">
      <div className="sdense-copy sdense-copy-inline">
        <span className="sdense-label truncate">
          <Label text={label} />
        </span>
        {showDetail ? <span className="sdense-detail mono truncate">{detail}</span> : null}
      </div>
      <Switch on={on} onChange={onChange} aria-label={label} />
    </div>
  );
}

export function Row({ label, desc, children }: { label: string; desc?: string; children: ReactNode }) {
  const visible = useRowVisible(label, desc);
  if (!visible) return null;
  return (
    <div className={`sr${desc ? ' sr-has-desc' : ''}`} data-srow="">
      <div className="sr-copy">
        <span className="sr-title">
          <Label text={label} />
        </span>
        {desc ? <span className="sr-desc">{desc}</span> : null}
      </div>
      <div className="sr-control">{children}</div>
    </div>
  );
}

export function FieldRow({
  label,
  desc,
  children,
}: {
  label: string;
  desc?: string;
  children: ReactNode;
}) {
  const visible = useRowVisible(label, desc);
  if (!visible) return null;
  return (
    <div className={`sr sr-field${desc ? ' sr-has-desc' : ''}`} data-srow="">
      <div className="sr-copy">
        <span className="sr-title">
          <Label text={label} />
        </span>
        {desc ? <span className="sr-desc">{desc}</span> : null}
      </div>
      <div className="sr-control">{children}</div>
    </div>
  );
}

export function Toggle({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  const visible = useRowVisible(label, hint);
  if (!visible) return null;
  return (
    <div className={`sr${on ? ' on' : ''}${hint ? ' sr-has-desc' : ''}`} data-srow="">
      <div className="sr-copy">
        <span className="sr-title">
          <Label text={label} />
        </span>
        {hint ? <span className="sr-desc">{hint}</span> : null}
      </div>
      <div className="sr-control">
        <Switch on={on} onChange={onChange} aria-label={label} />
      </div>
    </div>
  );
}

export function SliderRow({
  label,
  desc,
  value,
  valueNum,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string;
  desc?: string;
  value: string;
  valueNum: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange: (n: number) => void;
}) {
  const visible = useRowVisible(label, desc);
  if (!visible) return null;
  return (
    <div className={`sr${disabled ? ' is-disabled' : ''}${desc ? ' sr-has-desc' : ''}`} data-srow="">
      <div className="sr-copy">
        <span className="sr-title">
          <Label text={label} />
        </span>
        {desc ? <span className="sr-desc">{desc}</span> : null}
      </div>
      <div className="sr-control">
        <div className="sslider">
          <input
            type="range"
            min={min}
            max={max}
            step={step ?? 1}
            value={valueNum}
            disabled={disabled}
            aria-label={label}
            onChange={(e) => onChange(Number(e.target.value))}
          />
        </div>
        <span className="sr-value">{value}</span>
      </div>
    </div>
  );
}
