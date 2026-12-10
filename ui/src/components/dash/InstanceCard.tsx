import type { DashboardInstance } from '../../types';
import { FAULT_LABELS } from '../../types';
import { formatBps, formatMs, sinceMsText } from '../../format';
import { Sparkline } from './Sparkline';
import type { TrafficPoint } from '../../hooks/useDashboard';

/** 超过这个时间没采到数据，就认为卡片上的数字已经不可信。 */
const STALE_MS = 5_000;

interface Props {
  row: DashboardInstance;
  points: TrafficPoint[];
  busy: boolean;
  onOpen: () => void;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onShare: () => void;
}

export function InstanceCard({ row, points, busy, onOpen, onStart, onStop, onRestart, onShare }: Props) {
  const running = row.state === 'running';
  const stale = running && row.has_data && row.stale_ms > STALE_MS;
  const noData = running && !row.has_data;
  const degraded = row.health === 'degraded';
  const conflict = row.conflict_count > 0;
  const estimated = row.has_data && row.traffic_source !== 'stats';

  // 警示 tag 可能同时来三个（故障 + 失联 + 冲突），全铺开卡片头部就炸了。
  // 只亮最严重的一条，其余收进 +N 的悬停提示。
  const warnTags = [
    row.fault ? FAULT_LABELS[row.fault] : null,
    degraded ? '控制面失联' : null,
    conflict ? 'IP 冲突' : null,
  ].filter((s): s is string => s !== null);
  const alerting = warnTags.length > 0;

  const stateTag = stale ? (
    <span className="tag tag-warn">数据滞后 {Math.round(row.stale_ms / 1000)}s</span>
  ) : (
    <span className={`state state-${row.state}`}>{row.state_label}</span>
  );

  return (
    <article
      className={`icard ${running ? '' : 'is-idle'} ${stale ? 'is-stale' : ''} ${alerting ? 'is-alert' : ''}`}
      data-state={row.state}
      data-health={row.health}
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <header className="icard-head">
        <span className={`dot dot-${row.health}`} />
        <span className="icard-name" title={row.network_name}>
          {row.name}
        </span>
        {row.kind === 'relay' && <span className="tag">中转</span>}
        {warnTags[0] && <span className="tag tag-warn">{warnTags[0]}</span>}
        {warnTags.length > 1 && (
          <span className="tag tag-warn" title={warnTags.slice(1).join('、')}>
            +{warnTags.length - 1}
          </span>
        )}
        <div className="flex-1" />
        {stateTag}
      </header>

      <div className="icard-kv">
        <div className="kv">
          <b className="mono">{row.ipv4 ?? (row.kind === 'relay' ? '仅中转' : '—')}</b>
          <i>虚拟 IP</i>
        </div>
        <div className="kv">
          <b className="mono">{running ? row.online : '—'}</b>
          <i>在线节点</i>
        </div>
        <div className="kv">
          <b className="mono">{running ? formatMs(row.avg_latency_ms) : '—'}</b>
          <i>平均延迟</i>
        </div>
      </div>

      {/* 停止的实例不画图表区：一整块 40px 的空白只为了说一句「不采样」，
          而那句话放进页脚就够了。运行中才需要曲线。 */}
      {running && (
        <div className="icard-chart">
          {points.length >= 2 && points.every((p) => p.tx === 0 && p.rx === 0) ? (
            <div className="spark-empty">链路空闲，无收发字节</div>
          ) : (
            <Sparkline points={points} emptyText={noData ? '等待采样' : '积累中…'} />
          )}
        </div>
      )}

      <footer className="icard-foot">
        <span className="mono dim">
          {running
            ? `↑${formatBps(row.rate.tx_bps)} · ↓${formatBps(row.rate.rx_bps)}`
            : `${sinceMsText(row.last_event_at_ms)}停止`}
        </span>
        {estimated && (
          <span className="tag tag-warn" title="内核未提供精确流量，按链路字节粗算">
            估算
          </span>
        )}
        <div className="flex-1" />
        <div className="icard-actions" onClick={(e) => e.stopPropagation()}>
          {running ? (
            <>
              <button className="ghost small" disabled={busy} onClick={onRestart}>
                重启
              </button>
              <button className="ghost small" disabled={busy} onClick={onStop}>
                停止
              </button>
            </>
          ) : (
            <button className="small" disabled={busy} onClick={onStart}>
              {busy ? '启动中…' : '启动'}
            </button>
          )}
          <button className="ghost small" onClick={onShare} title="复制分享链接">
            分享
          </button>
        </div>
      </footer>
    </article>
  );
}
