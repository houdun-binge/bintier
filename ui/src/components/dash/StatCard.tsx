import type { ReactNode } from 'react';

interface Props {
  label: string;
  value: string;
  /** 数值后缀，用小一号字（如 `/ 5`、` MB/s`）。 */
  suffix?: string;
  /** 悬停说明。聚合数字必须能解释自己是怎么算出来的。 */
  hint?: string;
  /** 卡片右下角的迷你图形（环 / 堆叠条 / 刻度），用来填掉空卡并表达比例。 */
  mini?: ReactNode;
  /** 数值下方的一行补充说明。 */
  foot?: ReactNode;
  active?: boolean;
  tone?: 'default' | 'p2p' | 'relay' | 'warn' | 'ok' | 'accent';
  onClick?: () => void;
}

/**
 * KPI 卡。
 *
 * 三行结构：标签 → 数值 → 说明/图形。左侧 2px 语义色条是这一行唯一的
 * 装饰，作用是让 5 张卡在扫视时能被颜色归组，而不是靠读文字。
 * 可点击的卡当筛选器用，避免另造一排筛选按钮。
 */
export function StatCard({
  label,
  value,
  suffix,
  hint,
  mini,
  foot,
  active,
  tone = 'default',
  onClick,
}: Props) {
  const className = `kpi kpi-${tone} ${active ? 'is-on' : ''} ${onClick ? 'is-clickable' : ''}`;
  // 聚合值前面那个 ≈ 不该跟数字同字号，否则看起来像两位数。
  const approx = value.startsWith('≈');
  const shown = approx ? value.slice(1).trimStart() : value;
  const body = (
    <>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value mono">
        {approx && <i className="kpi-approx">≈</i>}
        {shown}
        {suffix && <em>{suffix}</em>}
      </span>
      {foot ? <span className="kpi-foot">{foot}</span> : null}
      {mini ? <span className="kpi-mini">{mini}</span> : null}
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
