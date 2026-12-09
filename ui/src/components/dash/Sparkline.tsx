import { useId } from 'react';

import type { TrafficPoint } from '../../hooks/useDashboard';

interface Props {
  points: TrafficPoint[];
  height?: number;
  /** 折线下方填充渐变。总览的全局吞吐用它，卡片内迷你图不用（太矮会糊成一块）。 */
  fill?: boolean;
  /** 空数据时显示的文案；传空串则不占位。 */
  emptyText?: string;
}

/**
 * 迷你吞吐曲线（纯 SVG）。
 *
 * 为什么不用 uPlot：详情页那张图是 canvas 实例 + ResizeObserver，一个实例一份开销；
 * 总览要同时画 N 张，而且只有 60 个点、几十像素高。这里的折线没有实例化成本，
 * `vector-effect` 保证拉伸后线宽不变。
 *
 * 坐标用 0..100 归一化 + preserveAspectRatio="none"，宽高完全交给 CSS。
 */
export function Sparkline({ points, height = 34, fill = false, emptyText = '等待采样' }: Props) {
  const uid = useId().replace(/:/g, '');

  if (points.length < 2) {
    return emptyText ? (
      <div className="spark-empty" style={{ height }}>
        {emptyText}
      </div>
    ) : (
      <div style={{ height }} />
    );
  }

  const max = Math.max(1, ...points.map((p) => Math.max(p.tx, p.rx)));
  const step = 100 / Math.max(points.length - 1, 1);
  const y = (v: number) => 100 - (v / max) * 96;
  const line = (pick: (p: TrafficPoint) => number) =>
    points.map((p, i) => `${(i * step).toFixed(2)},${y(pick(p)).toFixed(2)}`).join(' ');
  const area = (pick: (p: TrafficPoint) => number) =>
    `0,100 ${line(pick)} 100,100`;

  return (
    <svg
      className="spark"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ height }}
      role="img"
      aria-label="吞吐趋势"
    >
      {fill && (
        <defs>
          <linearGradient id={`tx-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent-tx)" stopOpacity="0.32" />
            <stop offset="100%" stopColor="var(--accent-tx)" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`rx-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent-rx)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent-rx)" stopOpacity="0" />
          </linearGradient>
        </defs>
      )}
      {fill && (
        <>
          <polygon points={area((p) => p.tx)} fill={`url(#tx-${uid})`} />
          <polygon points={area((p) => p.rx)} fill={`url(#rx-${uid})`} />
        </>
      )}
      <polyline className="spark-tx" points={line((p) => p.tx)} />
      <polyline className="spark-rx" points={line((p) => p.rx)} />
    </svg>
  );
}
