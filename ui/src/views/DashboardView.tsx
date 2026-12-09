import { useMemo, useState } from 'react';

import { errorText } from '../api';
import { formatBps, formatClock, formatMs } from '../format';
import { FAULT_LABELS } from '../types';
import type { DashboardInstance, SystemView } from '../types';
import { useDashboard } from '../hooks/useDashboard';
import { AlertStrip } from '../components/dash/AlertStrip';
import type { DashAlert } from '../components/dash/AlertStrip';
import { DashEmpty } from '../components/dash/DashEmpty';
import { EventFeed } from '../components/dash/EventFeed';
import { InstanceCard } from '../components/dash/InstanceCard';
import { MiniRing, MiniStack, MiniTicks, MiniFlat } from '../components/dash/KpiMini';
import { Sparkline } from '../components/dash/Sparkline';
import { StatCard } from '../components/dash/StatCard';

const STALE_MS = 5_000;
/** 超过这个时间没有新数据就当作「停滞」，而不是继续显示一个好看的相对时间。 */
const STALL_MS = 6_000;

/**
 * 底部「刷新于」。
 *
 * 不显示绝对时钟：总览本来就是 2 秒一拍，绝对时间永远比任务栏慢 0~2 秒，
 * 而且只会在偶数秒跳，盯着看就像坏了。相对时间才是它真正表达的东西。
 * 真停滞（轮询卡住 / 窗口被系统节流）时如实说出来，别假装还在刷新。
 */
function RefreshStamp({ atMs, className = 'dim mono' }: { atMs: number; className?: string }) {
  const age = Math.max(0, Date.now() - atMs);
  const sec = Math.round(age / 1000);
  const stalled = age > STALL_MS;
  return (
    <span
      className={stalled ? `${className} warn-text` : className}
      title={`数据生成于 ${formatClock(atMs)}（本机时间）`}
    >
      {stalled ? `已 ${sec} 秒未更新` : sec < 3 ? '刚刚刷新' : `${sec} 秒前刷新`}
    </span>
  );
}

/** 延迟档位：给刻度条用，1 最好、5 最差。 */
function latencyLevel(ms: number | null | undefined): number {
  if (ms == null) return 0;
  if (ms < 40) return 1;
  if (ms < 80) return 2;
  if (ms < 150) return 3;
  if (ms < 300) return 4;
  return 5;
}

type Filter = 'all' | 'running' | 'alert';

interface Props {
  /** 数据由 `App` 持有：切到详情页时停止轮询，但 2 分钟窗口不丢。 */
  data: ReturnType<typeof useDashboard>;
  system: SystemView | null;
  busyId: string | null;
  onOpen: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onRestart: (id: string) => void;
  onShare: (id: string) => void;
  onCreate: () => void;
  onOpenKernel: () => void;
  onRestartElevated: () => void;
}

/** 异常置顶 → 运行中 → 已停止；同组按名称。 */
function sortWeight(r: DashboardInstance): number {
  if (r.fault || r.health === 'degraded' || r.conflict_count > 0) return 0;
  return r.state === 'running' ? 1 : 2;
}

function buildAlerts(
  rows: DashboardInstance[],
  system: SystemView | null,
  onOpen: (id: string) => void,
  onRestart: (id: string) => void,
  onRestartElevated: () => void,
): DashAlert[] {
  const alerts: DashAlert[] = [];
  for (const r of rows) {
    if (r.fault) {
      alerts.push({
        key: `fault-${r.id}`,
        level: 'error',
        text: `${r.name}：${FAULT_LABELS[r.fault]}`,
        actions: [
          { label: '重启', run: () => onRestart(r.id), primary: true },
          { label: '查看', run: () => onOpen(r.id) },
        ],
      });
    } else if (r.health === 'degraded') {
      alerts.push({
        key: `deg-${r.id}`,
        level: 'warn',
        text: `${r.name}：控制面失联（进程在，RPC 读不到数据）`,
        actions: [
          { label: '重启', run: () => onRestart(r.id), primary: true },
          { label: '查看', run: () => onOpen(r.id) },
        ],
      });
    }
    if (r.conflict_count > 0) {
      alerts.push({
        key: `conf-${r.id}`,
        level: 'warn',
        text: `${r.name}：虚拟 IP 与其它实例重复，启动必失败`,
        actions: [{ label: '改地址', run: () => onOpen(r.id) }],
      });
    }
    if (r.state === 'running' && r.has_data && r.stale_ms > STALE_MS) {
      alerts.push({
        key: `stale-${r.id}`,
        level: 'warn',
        text: `${r.name}：数据滞后 ${Math.round(r.stale_ms / 1000)} 秒`,
        actions: [
          { label: '重启', run: () => onRestart(r.id) },
          { label: '查看', run: () => onOpen(r.id) },
        ],
      });
    }
  }
  if (system && !system.elevated && rows.some((r) => r.kind === 'tun')) {
    alerts.push({
      key: 'elevated',
      level: 'warn',
      text: '未提权：TUN 组网需要管理员权限，启动会直接拒绝（E5001）',
      actions: [{ label: '以管理员重启', run: onRestartElevated, primary: true }],
    });
  }
  // 错误优先：用户从上往下读，第一条应该是「现在就坏了的」。
  return alerts.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
}

/**
 * 总览页。
 *
 * 一件事只在一处说：顶栏说全局状态、KPI 说聚合数字、卡片说单实例、
 * 告警条只说「需要你动手的事」。所以这里没有第二个实例列表，
 * 侧栏在总览视图中是隐藏的（[`App`] 负责）。
 */
export function DashboardView({
  data,
  system,
  busyId,
  onOpen,
  onStart,
  onStop,
  onRestart,
  onShare,
  onCreate,
  onOpenKernel,
  onRestartElevated,
}: Props) {
  const { view, history, series, error } = data;
  const [filter, setFilter] = useState<Filter>('all');

  const rows = view?.instances ?? [];
  const totals = view?.totals;

  const sorted = useMemo(() => {
    const list = rows.slice().sort((a, b) => sortWeight(a) - sortWeight(b) || a.name.localeCompare(b.name));
    if (filter === 'running') return list.filter((r) => r.state === 'running');
    if (filter === 'alert') {
      return list.filter((r) => r.fault || r.health === 'degraded' || r.conflict_count > 0);
    }
    return list;
  }, [rows, filter]);

  const alerts = useMemo(
    () => buildAlerts(rows, system, onOpen, onRestart, onRestartElevated),
    [rows, system, onOpen, onRestart, onRestartElevated],
  );

  if (!view) {
    return (
      <main className="dash">
        <div className="panel pad dim">
          {error ? `加载失败：${errorText(error)}` : '正在读取实例总览…'}
        </div>
      </main>
    );
  }

  if (rows.length === 0) {
    return (
      <main className="dash">
        {error ? <div className="banner banner-error">刷新失败：{errorText(error)}</div> : null}
        <DashEmpty system={system} onOpenKernel={onOpenKernel} onCreate={onCreate} />
      </main>
    );
  }

  const t = totals!;
  const totalRate = t.tx_bps + t.rx_bps;
  // 有采样点不等于有流量：全程 0 时画出来是一条贴底的线，看着像坏图。
  const hasTraffic = history.some((p) => p.tx > 0 || p.rx > 0);

  return (
    <main className="dash">
      {error ? <div className="banner banner-error">刷新失败：{errorText(error)}</div> : null}

      {/* 滚动区只包上半部分：事件流要常驻底部，实例再多也不能把它挤出屏幕。 */}
      <div className="dash-scroll">
        <section className="kpi-row">
        <StatCard
          label="运行中"
          value={String(t.running)}
          suffix={`/ ${t.instances}`}
          tone={t.running > 0 ? 'ok' : 'default'}
          active={filter === 'running'}
          hint="点击只看运行中的实例"
          foot={`${t.instances - t.running} 个未运行`}
          mini={<MiniRing value={t.running} max={t.instances} tone={t.running > 0 ? 'ok' : 'accent'} />}
          onClick={() => setFilter(filter === 'running' ? 'all' : 'running')}
        />
        <StatCard
          label="在线节点"
          value={String(t.online)}
          suffix={t.unknown > 0 ? `· ${t.unknown} 未知` : undefined}
          tone={t.online > 0 ? 'accent' : 'default'}
          hint="所有运行实例的远端节点之和（不含本机）"
          foot={
            t.online > 0
              ? `${t.p2p} 直连 · ${t.relay} 中转`
              : '暂无远端节点'
          }
          mini={
            <MiniStack
              segments={[
                { value: t.p2p, color: 'var(--p2p)' },
                { value: t.relay, color: 'var(--relay)' },
                { value: t.unknown, color: 'var(--grid)' },
              ]}
            />
          }
        />
        <StatCard
          label="P2P / 中转"
          value={String(t.p2p)}
          suffix={`/ ${t.relay}`}
          tone={t.p2p > 0 ? 'p2p' : 'default'}
          hint="直连与经中继的节点数；relay 越多延迟越高"
          foot={
            t.online > 0
              ? `${Math.round((t.p2p / Math.max(t.online, 1)) * 100)}% 直连率`
              : '无链路'
          }
          mini={
            <MiniStack
              segments={[
                { value: t.p2p, color: 'var(--p2p)' },
                { value: t.relay, color: 'var(--relay)' },
              ]}
            />
          }
        />
        <StatCard
          label="总吞吐"
          value={`≈ ${formatBps(totalRate)}`}
          tone={totalRate > 0 ? 'accent' : 'default'}
          hint="各实例瞬时速率之和。采样时刻不同，只能算近似值"
          foot={
            <span className="mono">
              <b className="tx">↑{formatBps(t.tx_bps)}</b>
              <b className="rx">↓{formatBps(t.rx_bps)}</b>
            </span>
          }
          mini={
            hasTraffic ? (
              <Sparkline points={history} height={22} emptyText="" />
            ) : (
              <MiniFlat />
            )
          }
        />
        <StatCard
          label="平均延迟"
          value={formatMs(t.avg_latency_ms)}
          suffix={t.online > 0 ? `· ${t.online} 加权` : undefined}
          tone={
            t.avg_latency_ms == null
              ? 'default'
              : t.avg_latency_ms < 80
                ? 'ok'
                : 'relay'
          }
          hint="按各实例在线节点数加权，不是简单平均"
          foot={
            t.avg_latency_ms == null
              ? '无可用样本'
              : t.avg_latency_ms < 80
                ? '链路良好'
                : t.avg_latency_ms < 150
                  ? '一般，可接受'
                  : '偏高，注意中转占比'
          }
          mini={<MiniTicks level={latencyLevel(t.avg_latency_ms)} />}
        />
      </section>

      <AlertStrip alerts={alerts} />

      <section className="panel dash-trend">
        <header className="panel-head">
          <h2>全局吞吐</h2>
          <div className="rates">
            <span className="rate rate-tx">
              <i />↑ {formatBps(t.tx_bps)}
            </span>
            <span className="rate rate-rx">
              <i />↓ {formatBps(t.rx_bps)}
            </span>
          </div>
          <span className="badge badge-muted" title="各实例采样时刻不同，求和后只能算近似值">
            ≈ 聚合
          </span>
        </header>
        {hasTraffic ? (
          <>
            <div className="trend-body">
              <Sparkline points={history} height={88} fill />
            </div>
            <footer className="chart-foot">
              <span className="dim">2 分钟窗口 · {history.length} 点</span>
              {t.estimated > 0 && (
                <span className="warn-text">{t.estimated} 个实例的流量为估算值</span>
              )}
              <RefreshStamp atMs={view.generated_at_ms} className="dim" />
            </footer>
          </>
        ) : (
          <div className="trend-empty">
            {t.running === 0
              ? '没有运行中的实例，暂无可采样的流量'
              : history.length < 2
                ? '正在积累采样点，约 2 秒后出现曲线'
                : '链路空闲，近 2 分钟无收发字节'}
          </div>
        )}
      </section>

      <header className="dash-head">
        <h2>实例</h2>
        <span className="dim">
          {sorted.length}/{rows.length}
        </span>
        <div className="seg">
          <button
            className={filter === 'all' ? 'is-on' : ''}
            onClick={() => setFilter('all')}
          >
            全部
          </button>
          <button
            className={filter === 'running' ? 'is-on' : ''}
            onClick={() => setFilter('running')}
          >
            运行中
          </button>
          <button
            className={filter === 'alert' ? 'is-on' : ''}
            onClick={() => setFilter('alert')}
            disabled={alerts.length === 0}
          >
            需处理
          </button>
        </div>
        <div className="flex-1" />
        <span className="dim small">点击任意卡片进入详情</span>
      </header>

      <section className="icard-grid">
        {sorted.length === 0 && (
          <div className="panel pad dim">没有符合条件的实例，切回「全部」看看</div>
        )}
        {sorted.map((row) => (
          <InstanceCard
            key={row.id}
            row={row}
            points={series[row.id] ?? []}
            busy={busyId === row.id}
            onOpen={() => onOpen(row.id)}
            onStart={() => onStart(row.id)}
            onStop={() => onStop(row.id)}
            onRestart={() => onRestart(row.id)}
            onShare={() => onShare(row.id)}
          />
        ))}
      </section>
      </div>

      <EventFeed entries={view.recent ?? []} onOpen={onOpen} />

      <footer className="dash-foot">
        <span className="dim">
          {rows.length} 个实例 · {t.running} 运行中 · {t.instances - t.running} 已停止
        </span>
        <span className="dim">
          采样 {view.sampling.sampled} · 复用缓存 {view.sampling.cached} · 失败{' '}
          {view.sampling.failed}
        </span>
        <div className="flex-1" />
        <RefreshStamp atMs={view.generated_at_ms} />
      </footer>
    </main>
  );
}
