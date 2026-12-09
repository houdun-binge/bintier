import type { InstanceView, LogTail, NodeInfo, RouteInfo } from '../types';
import { costKind, isEasySymmetricNat, isSymmetricNat, natLabel } from '../types';
import { formatMs, formatTime } from '../format';

interface Props {
  view: InstanceView | null;
  node: NodeInfo | null;
  routes: RouteInfo[];
  log: LogTail | null;
  onRefreshLog: () => void;
  logBusy: boolean;
}

/**
 * 右侧详情：本机信息 / 路由表 / 日志尾。
 *
 * NAT 类型单独高亮是有原因的：2.6.4 的**硬**对称 NAT 打洞成功率明显低于 2.7.x，
 * 用户遇到「连上了但很慢」大多是这个原因。界面必须提前说清楚，
 * 而不是等用户在拓扑图里看到一条虚线的中转边再来问。
 * `symmetric_easy_*` 端口可预测，仍能打洞，不能跟着标红。
 */
export function DetailPanel({ view, node, routes, log, onRefreshLog, logBusy }: Props) {
  const symmetric = isSymmetricNat(node?.nat_type);
  const easySym = isEasySymmetricNat(node?.nat_type);

  return (
    <div className="detail-col">
      <section className="panel">
        <header className="panel-head">
          <h2>本机</h2>
          {node?.version && <span className="mono dim">{node.version}</span>}
        </header>

        <dl className="kv">
          <dt>主机名</dt>
          <dd>{node?.hostname ?? view?.hostname ?? '—'}</dd>
          <dt>虚拟地址</dt>
          <dd className="mono">{node?.ipv4_cidr ?? view?.ipv4 ?? '未分配（仅中转）'}</dd>
          <dt>Peer ID</dt>
          <dd className="mono">{node?.peer_id ?? '—'}</dd>
          <dt>公网地址</dt>
          <dd className="mono">{node?.public_ip ?? '—'}</dd>
          <dt>NAT 类型</dt>
          <dd className={symmetric ? 'warn-text' : ''}>
            {natLabel(node?.nat_type)}
            {symmetric && <span className="hint-inline">打洞成功率低，预期走中转</span>}
            {easySym && <span className="hint-inline">端口可预测，仍可打洞</span>}
          </dd>
          <dt>RPC 端口</dt>
          <dd className="mono">{view?.status.rpc_port || view?.running?.rpc_port || '—'}</dd>
          <dt>进程</dt>
          <dd className="mono">
            {view?.running?.pid ? `pid ${view.running.pid}` : '—'}
            {view?.running && !view.running.job_attached && (
              <span className="hint-inline"> 分离式运行，宿主退出后仍保留</span>
            )}
          </dd>
          <dt>密钥</dt>
          <dd>{view?.has_secret ? '已保存（平台保护）' : '缺失'}</dd>
        </dl>

        {node && node.listeners.length > 0 && (
          <div className="listeners">
            <div className="label">监听</div>
            <ul className="mono">
              {node.listeners.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="panel">
        <header className="panel-head">
          <h2>路由</h2>
          <span className="dim">{routes.length} 条</span>
        </header>

        {routes.length === 0 ? (
          <p className="dim pad">没有路由。实例未运行时读不到路由表。</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>节点</th>
                <th>下一跳</th>
                <th>链路</th>
                <th className="num">跳数</th>
                <th className="num">延迟</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => {
                const kind = costKind(r.cost);
                return (
                  <tr key={`${r.hostname}-${r.ipv4}`}>
                    <td>
                      <div className="mono">{r.ipv4 || '—'}</div>
                      <div className="dim small">{r.hostname ?? ''}</div>
                    </td>
                    <td className="mono dim">{r.next_hop_hostname ?? '—'}</td>
                    <td>
                      <span className={`tag tag-${kind}`}>
                        {kind === 'relay'
                          ? '中转'
                          : kind === 'p2p'
                            ? '直连'
                            : kind === 'local'
                              ? '本机'
                              : '未知'}
                      </span>
                    </td>
                    <td className="num mono">{r.path_len}</td>
                    <td className="num mono">{formatMs(r.path_latency_ms)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel grow">
        <header className="panel-head">
          <h2>日志</h2>
          <button className="ghost small" onClick={onRefreshLog} disabled={logBusy}>
            {logBusy ? '读取中…' : '刷新'}
          </button>
        </header>
        <div className="log">
          {log ? (
            <>
              {log.truncated && <div className="dim pad">仅显示末尾 {log.lines.length} 行</div>}
              {log.lines.map((line, i) => (
                <div key={i} className="log-line">
                  {line}
                </div>
              ))}
            </>
          ) : (
            <p className="dim pad">暂无日志</p>
          )}
        </div>
      </section>
    </div>
  );
}

/** 供其它地方复用的时间格式，避免各处各写一份。 */
export const formatStamp = formatTime;
