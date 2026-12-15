import type { ReactNode } from 'react';

export type MetricTone = 'default' | 'accent' | 'success' | 'warning' | 'danger';

export interface MetricTileProps {
  label: string;
  value: ReactNode;
  suffix?: ReactNode;
  foot?: ReactNode;
  tone?: MetricTone;
  onClick?: () => void;
}

export function MetricTile({ label, value, suffix, foot, tone = 'default', onClick }: MetricTileProps) {
  const classes = ['v2-kpi', tone !== 'default' ? `v2-kpi--${tone}` : ''].filter(Boolean).join(' ');

  const body = (
    <>
      <span className="v2-kpi__label">{label}</span>
      <span className="v2-kpi__value">
        {value}
        {suffix ? <span className="v2-kpi__suffix">{suffix}</span> : null}
      </span>
      {foot ? <span className="v2-kpi__foot">{foot}</span> : null}
    </>
  );

  return onClick ? (
    <button type="button" className={classes} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={classes}>{body}</div>
  );
}