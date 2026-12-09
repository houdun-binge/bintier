/**
 * KPI 卡右下角的迷你图形。
 *
 * 存在的理由很实在：KPI 卡只有一行标签 + 一个数字时，右侧会空掉一大片，
 * 5 张卡并排就是一整排空盒子。这里给每张卡配一个能表达「比例」的小图形，
 * 把空白变成信息，同时给这一行一个视觉重量。
 */

const TONE_COLOR: Record<string, string> = {
  ok: 'var(--p2p)',
  p2p: 'var(--p2p)',
  relay: 'var(--relay)',
  warn: 'var(--relay)',
  danger: 'var(--danger)',
  accent: 'var(--accent)',
};

/** 环形进度：运行中 `3/5` 这种比值用它比数字直观。 */
export function MiniRing({
  value,
  max,
  tone = 'accent',
  size = 38,
}: {
  value: number;
  max: number;
  tone?: keyof typeof TONE_COLOR | string;
  size?: number;
}) {
  const r = size / 2 - 3.5;
  const c = 2 * Math.PI * r;
  const ratio = max > 0 ? Math.min(value / max, 1) : 0;
  const color = TONE_COLOR[tone] ?? 'var(--accent)';

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--grid)"
        strokeWidth="3.5"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${(c * ratio).toFixed(1)} ${c.toFixed(1)}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dasharray .35s ease' }}
      />
    </svg>
  );
}

/** 堆叠条：一段 = 一类节点（p2p / 中转 / 未知），宽度即占比。 */
export function MiniStack({
  segments,
  width = 64,
}: {
  segments: { value: number; color: string }[];
  width?: number;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  return (
    <span className="mini-stack" style={{ width }} aria-hidden="true">
      {total > 0 ? (
        segments
          .filter((s) => s.value > 0)
          .map((s, i) => (
            <i
              key={i}
              style={{ flexGrow: s.value, background: s.color }}
              title={`${s.value}`}
            />
          ))
      ) : (
        <i className="mini-stack-empty" style={{ flexGrow: 1 }} />
      )}
    </span>
  );
}

/** 平坦基线：零流量时别画一条贴底的折线（看着像坏图），给一条虚线更像「静止」。 */
export function MiniFlat({
  width = 56,
  height = 22,
}: {
  width?: number;
  height?: number;
}) {
  return (
    <svg width={width} height={height} aria-hidden="true">
      <line
        x1="0"
        y1={height - 2}
        x2={width}
        y2={height - 2}
        stroke="var(--grid)"
        strokeWidth="1.5"
        strokeDasharray="3 3"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** 刻度条：延迟这种「越低越好、有量级」的值，用色阶刻度比单个数字有信息量。 */
export function MiniTicks({
  level,
  count = 5,
  width = 64,
}: {
  /** 0 = 无数据；1..count = 从好到差的档位。 */
  level: number;
  count?: number;
  width?: number;
}) {
  return (
    <span className="mini-ticks" style={{ width }} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const on = level > 0 && i < level;
        const tone = level <= 2 ? 'ok' : level === 3 ? 'mid' : 'bad';
        return <i key={i} className={on ? `is-on tick-${tone}` : ''} />;
      })}
    </span>
  );
}
