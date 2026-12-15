import { useCallback, useEffect, useState } from 'react';

import { api, errorText } from '../../api';
import { formatMs } from '../../format';
import type { DashboardInstance, RouteInfo } from '../../types';
import { formatCost, type WorkspaceNotify } from './shared';

export interface FieldRoutesTabProps {
  primary: DashboardInstance | null;
  notify: WorkspaceNotify;
}

export function FieldRoutesTab({ primary, notify }: FieldRoutesTabProps) {
  const primaryId = primary?.id ?? null;
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [loading, setLoading] = useState(Boolean(primaryId));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!primaryId) {
      setRoutes([]);
      return;
    }
    setLoading(true);
    try {
      setRoutes(await api.routes(primaryId));
      setError(null);
    } catch (nextError) {
      const text = errorText(nextError);
      setError(text);
      notify(text, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, primaryId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <div className="f3-ws-toolbar">
        <div>
          <h3 className="f3-ws-section__title">路由</h3>
          <div className="f3-ws-section__hint">
            {primary ? `${primary.name} · ${primary.state_label}` : '当前网络还没有主实例'}
          </div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => void load()}
            disabled={loading || !primary}
          >
            {loading ? '读取中…' : '刷新'}
          </button>
        </div>
      </div>

      <div className="f3-ws-note">
        路由来自当前主实例的 EasyTier 视图；实例停止时可能为空。路径长度是经过的节点数，
        延迟是该路径的采样值。
      </div>

      {error ? <div className="f3-ws-note f3-ws-note--danger">{error}</div> : null}

      {!primary ? (
        <div className="f3-ws-empty">先启动一个实例，才能看到路由表。</div>
      ) : loading ? (
        <div className="f3-ws-empty">正在读取路由…</div>
      ) : routes.length === 0 ? (
        <div className="f3-ws-empty">还没有路由。等对端上线或实例完成一次拓扑采样。</div>
      ) : (
        <div className="f3-ws-list">
          {routes.map((route, index) => {
            const target = route.hostname || route.ipv4 || '未知目标';
            return (
              <div key={`${target}-${index}`} className="f3-ws-row">
                <div className="f3-ws-row__main">
                  <div className="f3-ws-row__name">{target}</div>
                  <div className="f3-ws-row__meta">
                    {route.ipv4 && route.ipv4 !== target ? <span>{route.ipv4}</span> : null}
                    {route.proxy_cidrs.length > 0 ? (
                      <span className="f3-mono">{route.proxy_cidrs.join(', ')}</span>
                    ) : null}
                  </div>
                </div>
                <div className="f3-ws-row__meta">
                  <span>
                    下一跳 {route.next_hop_hostname || route.next_hop_ipv4 || '直连'}
                  </span>
                  <span>路径 {route.path_len} 跳</span>
                  <span>延迟 {formatMs(route.path_latency_ms ?? route.next_hop_latency_ms)}</span>
                </div>
                <div className="f3-ws-row__actions">
                  <span
                    className={`f3-ws-badge${
                      formatCost(route.cost) === '直连'
                        ? ' f3-ws-badge--teal'
                        : formatCost(route.cost) === '中继'
                          ? ' f3-ws-badge--warning'
                          : ''
                    }`}
                  >
                    {formatCost(route.cost)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}