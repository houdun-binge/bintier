import { useEffect, useMemo, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';

import type { MetricsTick, Rate, TrafficSource } from '../types';
import { formatBps, formatBytes, formatClock, formatMs } from '../format';

/**
 * canvas 只接受具体颜色值，`var(--x)` 会被当作非法值丢弃并回落到默认黑色。
 * 所以必须先把主题变量解析成实际色值。
 */
function cssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

interface Props {
  samples: MetricsTick[];
  rate: Rate;
  latencyMs?: number;
  source: TrafficSource;
  /** 容量上限，用于画「缓冲未满」的提示。 */
  capacity?: number;
}

/**
 * 速率曲线。
 *
 * 为什么用 uPlot 而不是 recharts / chart.js：这个图每秒重绘一次、最长 5 分钟
 * 300 点，且窗口可能被用户拉到很小。uPlot 是 canvas，1Hz 重绘的 CPU 开销可以忽略；
 * SVG 图表在这个刷新率下会明显掉帧。
 */
export function TrafficChart({ samples, rate, latencyMs, source, capacity = 300 }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<uPlot | null>(null);

  // 采样点转列式：uPlot 要 [x[], y1[], y2[]]，x 是秒级时间戳。
  const data = useMemo<uPlot.AlignedData>(() => {
    const xs: number[] = [];
    const tx: (number | null)[] = [];
    const rx: (number | null)[] = [];

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      xs.push(Math.floor(s.at_ms / 1000));
      if (i === 0) {
        tx.push(null);
        rx.push(null);
        continue;
      }
      const prev = samples[i - 1];
      const dt = (s.at_ms - prev.at_ms) / 1000;
      // 计数器回退（实例重启）时不要画出负数或天文数字：给 null 断线。
      if (dt <= 0 || s.tx_bytes < prev.tx_bytes || s.rx_bytes < prev.rx_bytes) {
        tx.push(null);
        rx.push(null);
        continue;
      }
      tx.push((s.tx_bytes - prev.tx_bytes) / dt);
      rx.push((s.rx_bytes - prev.rx_bytes) / dt);
    }
    return [xs, tx, rx] as uPlot.AlignedData;
  }, [samples]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const axisColor = cssVar('--text-dim', '#8b98a8');
    const gridColor = cssVar('--grid', '#1b2531');
    const txColor = cssVar('--accent-tx', '#4ba3ff');
    const rxColor = cssVar('--accent-rx', '#3ddc97');
    const txFill = cssVar('--accent-tx-fill', 'rgba(75,163,255,0.13)');
    const rxFill = cssVar('--accent-rx-fill', 'rgba(61,220,151,0.13)');

    const opts: uPlot.Options = {
      width: host.clientWidth || 640,
      height: 190,
      padding: [12, 12, 8, 8],
      cursor: { drag: { x: false, y: false } },
      legend: { show: false },
      scales: {
        x: { time: true },
        y: {
          // 0 起步更容易看出「有没有量」，自动缩放反而让人误判。
          range: (_u, _min, max) => [0, max > 0 ? max * 1.15 : 1024],
        },
      },
      axes: [
        {
          stroke: axisColor,
          grid: { stroke: gridColor },
          ticks: { stroke: gridColor },
          font: '11px ui-monospace, SFMono-Regular, Menlo, monospace',
          // 默认的时间刻度会输出「12月 8日 12:10am」这种中英混排，
          // 5 分钟窗口里只需要时分秒。
          values: (_u, splits) => splits.map((v) => formatClock(v * 1000)),
        },
        {
          stroke: axisColor,
          grid: { stroke: gridColor },
          ticks: { stroke: gridColor },
          font: '11px ui-monospace, SFMono-Regular, Menlo, monospace',
          size: 64,
          // 轴上的刻度只留数值，单位由表头说明，否则每个刻度都带 /s 会很挤。
          values: (_u, splits) => splits.map((v) => formatBytes(v)),
        },
      ],
      series: [
        {},
        {
          label: '发送',
          stroke: txColor,
          width: 1.6,
          fill: txFill,
        },
        {
          label: '接收',
          stroke: rxColor,
          width: 1.6,
          fill: rxFill,
        },
      ],
    };

    const plot = new uPlot(opts, data, host);
    plotRef.current = plot;

    const ro = new ResizeObserver(() => {
      // 容器宽度变化时 uPlot 只能通过 setSize 重排，不能重建实例。
      plot.setSize({ width: host.clientWidth || 640, height: 190 });
    });
    ro.observe(host);

    return () => {
      ro.disconnect();
      plot.destroy();
      plotRef.current = null;
    };
    // 只在挂载时建实例：数据更新走下面那个 effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    plotRef.current?.setData(data);
  }, [data]);

  const degraded = source !== 'stats';

  return (
    <section className="panel chart-panel">
      <header className="panel-head">
        <h2>吞吐</h2>
        <div className="rates">
          <span className="rate rate-tx">
            <i />↑ {formatBps(rate.tx_bps)}
          </span>
          <span className="rate rate-rx">
            <i />↓ {formatBps(rate.rx_bps)}
          </span>
          <span className="rate rate-lat">RTT {formatMs(latencyMs)}</span>
        </div>
        <span
          className={`badge ${degraded ? 'badge-warn' : 'badge-muted'}`}
          title={degraded ? '按链路字节粗算，不是内核精确计数' : '取自内核流量计数器'}
        >
          {degraded ? '估算值' : '精确值'}
        </span>
      </header>

      <div className="chart-host" ref={hostRef} />

      <footer className="chart-foot">
        <span>
          {samples.length}/{capacity} 点
        </span>
        <span className="dim">
          共 ↑{formatBytes(samples.at(-1)?.tx_bytes ?? 0)} / ↓
          {formatBytes(samples.at(-1)?.rx_bytes ?? 0)}
        </span>
        {degraded && (
          <span className="warn-text">当前内核未提供精确流量，曲线为链路估算（约 10 字节量级）</span>
        )}
      </footer>
    </section>
  );
}
