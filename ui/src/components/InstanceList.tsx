import { useMemo, useState } from 'react';

import type { InstanceView } from '../types';
import { sinceMsText } from '../format';

interface Props {
  instances: InstanceView[];
  selectedId: string | null;
  busyId: string | null;
  onSelect: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onRestart: (id: string) => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onCreate: () => void;
  /** 导出配置分享链接。 */
  onShare: (id: string) => void;
}

/**
 * 实例列表。
 *
 * 状态与健康度是两个维度，必须都显示：`运行中 + 控制面失联` 是最容易被误判
 * 成「一切正常」的组合（进程活着、RPC 死了）。
 * 顶栏统计卡 + 搜索/状态筛选对齐 BinEasyTier 总览式首页。
 */
export function InstanceList({
  instances,
  selectedId,
  busyId,
  onSelect,
  onStart,
  onStop,
  onRestart,
  onEdit,
  onRemove,
  onCreate,
  onShare,
}: Props) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'running' | 'stopped'>('all');

  const stats = useMemo(() => {
    const running = instances.filter((i) => i.status.state === 'running').length;
    return { running, stopped: instances.length - running, total: instances.length };
  }, [instances]);

  const filtered = useMemo(() => {
    const key = q.trim().toLowerCase();
    return instances.filter((it) => {
      if (status === 'running' && it.status.state !== 'running') return false;
      if (status === 'stopped' && it.status.state === 'running') return false;
      if (!key) return true;
      const hay = `${it.name} ${it.hostname} ${it.ipv4 ?? ''} ${it.network_name}`.toLowerCase();
      return hay.includes(key);
    });
  }, [instances, q, status]);

  if (instances.length === 0) {
    return (
      <aside className="sidebar">
        <div className="empty small">
          <p>还没有实例</p>
          <p className="dim">先导入 2.6.4 内核，再新建一个网络。</p>
          <button style={{ marginTop: 12 }} onClick={onCreate}>
            新建实例
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <header className="sidebar-head">
        <h2>实例</h2>
        <span className="dim">{instances.length}</span>
        <button className="ghost small" onClick={onCreate} title="新建实例">
          ＋
        </button>
      </header>

      <div className="stat-row">
        <button
          className={`stat-card ${status === 'running' ? 'is-on' : ''}`}
          onClick={() => setStatus(status === 'running' ? 'all' : 'running')}
        >
          <b>{stats.running}</b>
          <span>运行中</span>
        </button>
        <button
          className={`stat-card ${status === 'stopped' ? 'is-on' : ''}`}
          onClick={() => setStatus(status === 'stopped' ? 'all' : 'stopped')}
        >
          <b>{stats.stopped}</b>
          <span>已停止</span>
        </button>
        <button
          className={`stat-card ${status === 'all' ? 'is-on' : ''}`}
          onClick={() => setStatus('all')}
        >
          <b>{stats.total}</b>
          <span>全部</span>
        </button>
      </div>

      <div className="filter-row">
        <input
          className="filter-input"
          placeholder="搜索名称 / IP / 网络"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {q && (
          <button className="ghost small" onClick={() => setQ('')}>
            清
          </button>
        )}
      </div>
      {filtered.length !== instances.length && (
        <div className="dim small filter-count">筛出 {filtered.length} / 共 {instances.length}</div>
      )}

      <ul className="inst-list">
        {filtered.map((it) => {
          const running = it.status.state === 'running';
          const degraded = it.health === 'degraded';
          const busy = busyId === it.id;
          const conflict = (it.subnet_conflicts_with?.length ?? 0) > 0;

          return (
            <li
              key={it.id}
              className={`inst ${selectedId === it.id ? 'is-selected' : ''}`}
              onClick={() => onSelect(it.id)}
            >
              <div className="inst-main">
                <span className={`dot dot-${it.health}`} />
                <div className="inst-text">
                  <div className="inst-name">{it.name}</div>
                  <div className="inst-meta">
                    <span className={`state state-${it.status.state}`}>{it.state_label}</span>
                    {it.status.restart_count > 0 && (
                      <span className="tag tag-warn">自动重启 {it.status.restart_count} 次</span>
                    )}
                    {it.kind === 'relay' && <span className="tag">中转节点</span>}
                    {it.kind === 'proxy' && <span className="tag">无 TUN</span>}
                    {degraded && <span className="tag tag-warn">控制面失联</span>}
                    {conflict && <span className="tag tag-warn">IP 冲突</span>}
                  </div>
                </div>
              </div>

              <div className="inst-foot">
                <span className="mono dim">{it.ipv4 ?? '无地址'}</span>
                {/* 用落盘事件的时间，不用 status.since：后者跨进程时会被填成当前时间，
                  永远显示「刚刚」 */}
                <span className="dim">
                  {sinceMsText(it.last_event_at_ms ?? new Date(it.status.since).getTime())}
                </span>
              </div>

              <div className="inst-actions" onClick={(e) => e.stopPropagation()}>
                {running ? (
                  <>
                    <button disabled={busy} onClick={() => onRestart(it.id)}>
                      重启
                    </button>
                    <button className="ghost" disabled={busy} onClick={() => onStop(it.id)}>
                      停止
                    </button>
                    <button className="ghost" onClick={() => onShare(it.id)} title="复制分享链接">
                      分享
                    </button>
                  </>
                ) : (
                  <>
                    <button disabled={busy} onClick={() => onStart(it.id)}>
                      {busy ? '启动中…' : '启动'}
                    </button>
                    <button className="ghost" disabled={busy} onClick={() => onEdit(it.id)}>
                      编辑
                    </button>
                    <button className="ghost" onClick={() => onShare(it.id)} title="复制分享链接">
                      分享
                    </button>
                    <button
                      className="ghost danger"
                      disabled={busy}
                      onClick={() => onRemove(it.id)}
                      title="删除实例"
                    >
                      删
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
