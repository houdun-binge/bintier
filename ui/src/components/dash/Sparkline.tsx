import type { TrafficPoint } from '../../hooks/useDashboard';

interface Props {
  points: TrafficPoint[];
  height?: number;
}

/**
 * 卡片内的迷你吞吐曲线。
 *
 * 为什么不用 uPlot：详情页那张图是 canvas 实例 + ResizeObserver，一个实例一份开销；
 * 总览要同时画 N 张，而且只有 60 个点、34px 高。这里的折线是纯 SVG，
 * 没有实例化成本，`vector-effect` 保证拉伸后线宽不变。
 */
export function Sparkline({ points, height = 34 }: Props) {
  if (points.length < 2) {
    return (
      <div className="spark-empty" style={{ height }}>
        等待采样
      </div>
    );
  }

  // 0..100 归一化坐标 + preserveAspectRatio="none"，宽度由 CSS 决定。
  const max = Math.max(1, ...points.map((p) => Math.max(p.tx, p.rx)));
  const step = 100 / Math.max(points.length - 1, 1);
  const path = (pick: (p: TrafficPoint) => number) =>
    points
      .map((p, i) => `${(i * step).toFixed(2)},${(100 - (pick(p) / max) * 96).toFixed(2)}`)
      .join(' ');

  return (
    <svg
      className="spark"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ height }}
      role="img"
      aria-label="吞吐趋势"
    >
      <polyline className="spark-tx" points={path((p) => p.tx)} />
      <polyline className="spark-rx" points={path((p) => p.rx)} />
    </svg>
  );
}
