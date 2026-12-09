import type { PeerSnapshot } from '../types';
import { costKind } from '../types';
import { formatMs } from '../format';

interface Props {
  peers: PeerSnapshot[];
  /** 本机展示名（hostname）。 */
  selfName: string;
  /** 本机虚拟地址。 */
  selfIp?: string;
}

type Section = {
  key: 'self' | 'user' | 'server';
  title: string;
  hint: string;
  rows: {
    id: string;
    name: string;
    ip: string;
    link: string;
    latency: string;
  }[];
};

/**
 * 在线节点分段列表（本机 / 其他用户 / 服务器）。
 *
 * 对齐 BinEasyTier：段内一眼分清自己、其他用户设备、公共服务器；
 * 段首写清该类别含义，不把公共入口和用户设备混在一锅粥里。
 */
export function PeerList({ peers, selfName, selfIp }: Props) {
  const users: Section['rows'] = [];
  const servers: Section['rows'] = [];

  for (const p of peers) {
    const kind = costKind(p.cost);
    const role = p.role ?? (p.ipv4 ? 'user' : 'server');
    const row = {
      id: p.key,
      name: p.hostname ?? p.key,
      ip: p.ipv4 || '—',
      link: kind === 'relay' ? '中转' : kind === 'p2p' ? '直连' : kind === 'unknown' ? '未知' : '本机',
      latency: formatMs(p.latency_ms),
    };
    if (role === 'server') servers.push(row);
    else users.push(row);
  }

  const sections: Section[] = [
    {
      key: 'self',
      title: '本机',
      hint: '本机虚拟地址',
      rows: [
        {
          id: '__self__',
          name: selfName,
          ip: selfIp || '未分配',
          link: '本机',
          latency: '—',
        },
      ],
    },
    {
      key: 'user',
      title: '其他用户',
      hint: '有虚拟地址的普通设备',
      rows: users,
    },
    {
      key: 'server',
      title: '服务器',
      hint: '公共入口与中转',
      rows: servers,
    },
  ];

  return (
    <section className="panel peer-panel">
      <header className="panel-head">
        <h2>在线节点</h2>
        <span className="dim small">{peers.length + 1} 台</span>
      </header>

      {sections.map((sec) => (
        <div key={sec.key} className={`peer-sec peer-sec-${sec.key}`}>
          <div className="peer-sec-head">
            <span className={`peer-sec-tag tag-${sec.key === 'user' ? 'user' : sec.key === 'server' ? 'server' : 'self'}`}>
              {sec.title}
            </span>
            <span className="dim small">{sec.rows.length}</span>
            <span className="dim small peer-sec-hint">{sec.hint}</span>
          </div>
          {sec.rows.length === 0 ? (
            <div className="peer-empty dim small">暂无</div>
          ) : (
            <ul className="peer-rows">
              {sec.rows.map((r) => (
                <li key={r.id} className={`peer-row peer-row-${sec.key}`}>
                  <div className="peer-name">{r.name}</div>
                  <div className="peer-meta mono">
                    <span>{r.ip}</span>
                    <span className="peer-link">{r.link}</span>
                    <span>{r.latency}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  );
}
