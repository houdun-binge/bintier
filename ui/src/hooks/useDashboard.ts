import { useCallback, useEffect, useRef, useState } from 'react';

import { api, getBridge } from '../api';
import type { AppEvent, DashboardView } from '../types';

/** 全局吞吐曲线的一个点。跨实例求和，窗口 60 点（2s × 60 = 2 分钟）。 */
export interface TrafficPoint {
  at: number;
  tx: number;
  rx: number;
}

const REFRESH_MS = 2_000;
const HISTORY_CAP = 60;

/**
 * 总览数据源。
 *
 * 三条设计纪律：
 * 1. **一次 IPC**。总览不再对每个实例调 metrics/topology/node —— 那是 3N 次调用、
 *    N 次子进程；后端 `dashboard_summary` 已经把聚合做完；
 * 2. **首屏 fast**。挂载时只读缓存不采样，界面 300ms 内就能出来，下一拍再补真数据；
 * 3. **只跟 instance 事件**。`fault` 事件在控制面持续失联时是 1Hz 连发的，
 *    跟着它刷新等于把总览变成轮询放大器。
 */
export function useDashboard(enabled: boolean) {
  const [view, setView] = useState<DashboardView | null>(null);
  const [history, setHistory] = useState<TrafficPoint[]>([]);
  /** 每个实例自己的 60 点序列（卡片迷你图用）。 */
  const [series, setSeries] = useState<Record<string, TrafficPoint[]>>({});
  const [error, setError] = useState<unknown>(null);

  // 上一拍还没回来就跳过这一拍：慢采样时不要堆请求。
  const inFlight = useRef(false);

  const pull = useCallback(async (fast: boolean) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const next = await api.dashboard(fast);
      setView(next);
      setError(null);
      if (!fast) {
        const at = next.generated_at_ms;
        setHistory((prev) => {
          const points = prev.concat({
            at,
            tx: next.totals.tx_bps,
            rx: next.totals.rx_bps,
          });
          return points.length > HISTORY_CAP ? points.slice(points.length - HISTORY_CAP) : points;
        });
        setSeries((prev) => {
          const out: Record<string, TrafficPoint[]> = {};
          for (const row of next.instances) {
            // 未运行的实例不画曲线：留着上次运行的残影会骗人。
            if (row.state !== 'running') continue;
            const points = (prev[row.id] ?? []).concat({
              at,
              tx: row.rate.tx_bps,
              rx: row.rate.rx_bps,
            });
            out[row.id] = points.length > HISTORY_CAP ? points.slice(points.length - HISTORY_CAP) : points;
          }
          return out;
        });
      }
    } catch (e) {
      setError(e);
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void pull(true);
    const timer = setInterval(() => {
      if (!alive) return;
      // 窗口不可见（托盘 / 后台）时跳过：总览本来就不是实时安全监控，
      // 切回可见时立即补一拍即可。
      if (document.visibilityState === 'hidden') return;
      void pull(false);
    }, REFRESH_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void pull(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, pull]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let un: (() => void) | undefined;

    void (async () => {
      const bridge = await getBridge();
      if (!alive) return;
      un = await bridge.listen((ev: AppEvent) => {
        if (ev.kind === 'instance') void pull(false);
      });
    })();

    return () => {
      alive = false;
      un?.();
    };
  }, [enabled, pull]);

  return { view, history, series, error, refresh: () => void pull(false) };
}
