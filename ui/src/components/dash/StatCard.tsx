interface Props {
  label: string;
  value: string;
  /** 数值后缀，用小一号字（如 `/ 5`、` MB/s`）。 */
  suffix?: string;
  /** 悬停说明。聚合数字必须能解释自己是怎么算出来的。 */
  hint?: string;
  active?: boolean;
  tone?: 'default' | 'p2p' | 'relay' | 'warn';
  onClick?: () => void;
}

/** KPI 卡。可点击的卡当筛选器用，避免另造一排筛选按钮。 */
export function StatCard({ label, value, suffix, hint, active, tone = 'default', onClick }: Props) {
  const className = `kpi kpi-${tone} ${active ? 'is-on' : ''} ${onClick ? 'is-clickable' : ''}`;
  const body = (
    <>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value mono">
        {value}
        {suffix && <em>{suffix}</em>}
      </span>
    </>
  );

  if (onClick) {
    return (
      <button className={className} onClick={onClick} title={hint} aria-pressed={active}>
        {body}
      </button>
    );
  }
  return (
    <div className={className} title={hint}>
      {body}
    </div>
  );
}
