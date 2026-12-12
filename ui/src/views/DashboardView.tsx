import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { api, errorText } from '../api';
import { formatBps, formatClock, formatMs } from '../format';
import { FAULT_LABELS } from '../types';
import type { DashboardInstance, DashboardTotals, NetworkView, SystemView } from '../types';
import { useDashboard } from '../hooks/useDashboard';
import { AlertStrip } from '../components/dash/AlertStrip';
import type { DashAlert } from '../components/dash/AlertStrip';
import { DashEmpty } from '../components/dash/DashEmpty';
import { EventFeed } from '../components/dash/EventFeed';
import { InstanceCard } from '../components/dash/InstanceCard';
import { KpiStrip } from '../components/dash/KpiStrip';
import { Sparkline } from '../components/dash/Sparkline';
import { NetworkDialog } from '../components/NetworkDialog';

const STALE_MS = 5_000;
/** 超过这个时间没有新数据就当作「停滞」，而不是继续显示一个好看的相对时间。 */
const STALL_MS = 6_000;

/**
 * 「刷新于」。
 *
 * 不显示绝对时钟：总览本来就是 2 秒一拍，绝对时间永远比任务栏慢 0~2 秒，
 * 而且只会在偶数秒跳，盯着看就像坏了。相对时间才是它真正表达的东西。
 * 真停滞（轮询卡住 / 窗口被系统节流）时如实说出来，别假装还在刷新。
 */
function RefreshStamp({
  atMs,
  extra,
  className = 'dim mono small',
}: {
  atMs: number;
  /** 挂在 tooltip 上的诊断信息（采样命中数等），不占版面。 */
  extra?: string;
  className?: string;
}) {
  const age = Math.max(0, Date.now() - atMs);
  const sec = Math.round(age / 1000);
  const stalled = age > STALL_MS;
  return (
    <span
      className={stalled ? `${className} warn-text` : className}
      title={`数据生成于 ${formatClock(atMs)}（本机时间）${extra ? `\n${extra}` : ''}`}
    >
      {stalled ? `已 ${sec} 秒未更新` : sec < 3 ? '刚刚刷新' : `${sec} 秒前刷新`}
    </span>
  );
}

type Filter = 'all' | 'running' | 'alert';

interface Props {
  /** 数据由 `App` 持有：切到详情页时停止轮询，但 2 分钟窗口不丢。 */
  data: ReturnType<typeof useDashboard>;
  system: SystemView | null;
  busyId: string | null;
  /** 筛选受控：顶栏健康灯要点名「需处理」，所以归 App 管。 */
  filter: Filter;
  onFilterChange: (f: Filter) => void;
  onOpen: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onRestart: (id: string) => void;
  onShare: (id: string) => void;
  onCreate: () => void;
  onOpenKernel: () => void;
}

/** 异常置顶 → 运行中 → 已停止；同组按名称。 */
function sortWeight(r: DashboardInstance): number {
  if (r.fault || r.health === 'degraded' || r.conflict_count > 0) return 0;
  return r.state === 'running' ? 1 : 2;
}

/**
 * 只看某个网络时的合计。
 *
 * 「全部」一律用后端 `totals`（唯一权威口径）；只有选中单个网络时才在这里
 * 就地算——否则为了一个筛选态再发一次 IPC 不值得。算法与后端 `totals_of`
 * 保持一致：延迟按在线节点数加权，无权重时退化成算术平均。
 * 改后端口径时记得同步这里，`estimated` / `conflicts` 的定义也别走偏。
 */
function localTotals(rows: DashboardInstance[]): DashboardTotals {
  const t: DashboardTotals = {
    instances: rows.length,
    running: 0,
    idle: 0,
    faulted: 0,
    degraded: 0,
    online: 0,
    p2p: 0,
    relay: 0,
    unknown: 0,
    tx_bps: 0,
    rx_bps: 0,
    avg_latency_ms: undefined,
    estimated: 0,
    conflicts: 0,
  };
  let wSum = 0;
  let wN = 0;
  let sSum = 0;
  let sN = 0;
  for (const r of rows) {
    if (r.state === 'running') {
      t.running += 1;
      t.online += r.online;
      t.p2p += r.p2p;
      t.relay += r.relay;
      t.unknown += r.unknown;
      t.tx_bps += r.rate.tx_bps;
      t.rx_bps += r.rate.rx_bps;
      if (r.avg_latency_ms != null) {
        wSum += r.avg_latency_ms * r.online;
        wN += r.online;
        sSum += r.avg_latency_ms;
        sN += 1;
      }
      if (r.traffic_source !== 'stats') t.estimated += 1;
    } else {
      t.idle += 1;
    }
    if (r.fault) t.faulted += 1;
    if (r.health === 'degraded') t.degraded += 1;
    if (r.conflict_count > 0) t.conflicts += 1;
  }
  if (wN > 0) t.avg_latency_ms = wSum / wN;
  else if (sN > 0) t.avg_latency_ms = sSum / sN;
  return t;
}

function buildAlerts(
  rows: DashboardInstance[],
  onOpen: (id: string) => void,
  onRestart: (id: string) => void,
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
  // 错误优先：用户从上往下读，第一条应该是「现在就坏了的」。
  return alerts.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
}

/**
 * 总览页。
 *
 * 一屏只留三段：**状态带 → 实例**，底部一条事件 ticker。
 *
 * 这里做过一次减法：原来有「5 张 KPI 卡 + 全局吞吐面板 + 实例网格 + 常驻事件面板
 * + 底部统计栏」，光横向分带就有六层，而且「总吞吐」在 KPI 卡和吞吐面板里各说了一遍。
 * 现在聚合数字压成一条带（曲线挪到带的右端），吞吐面板整块删掉，事件流默认收成一行。
 * 一件事只在一处说：状态带说聚合、卡片说单实例、告警条只说「需要你动手的事」。
 */
export function DashboardView({
  data,
  system,
  busyId,
  filter,
  onFilterChange,
  onOpen,
  onStart,
  onStop,
  onRestart,
  onShare,
  onCreate,
  onOpenKernel,
}: Props) {
  const { view, history, series, error } = data;
  const setFilter = onFilterChange;
  const [eventsOpen, setEventsOpen] = useState(false);
  /** 网络筛选：`all` 或 NetworkView.key。 */
  const [scope, setScope] = useState('all');
  const [nets, setNets] = useState<NetworkView[]>([]);
  /** 正在编辑档案的网络；`null` = 没开弹窗。 */
  const [editing, setEditing] = useState<NetworkView | null>(null);

  const rows = view?.instances ?? [];
  const totals = view?.totals;

  // 网络栏跟着总览的节拍刷新：启停会改变 running 计数，只在挂载时取一次
  // 会一直显示挂载那一刻的数字。一次 list_networks 只读配置，不碰内核。
  const tick = view?.generated_at_ms;
  useEffect(() => {
    if (!tick) return;
    let alive = true;
    void api
      .networks()
      .then((list) => {
        if (alive) setNets(list);
      })
      .catch(() => {
        /* 网络栏是辅助信息，取不到就不显示，不要顶掉总览 */
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  // 选中的网络被删空后得退回「全部」，否则会卡在一个永远空着的筛选里。
  useEffect(() => {
    if (scope !== 'all' && !nets.some((n) => n.key === scope)) setScope('all');
  }, [nets, scope]);

  const scopeIds = useMemo(
    () => (scope === 'all' ? null : new Set(nets.find((n) => n.key === scope)?.instance_ids ?? [])),
    [nets, scope],
  );
  /** 当前网络：显式选中优先。单网络时侧栏只剩一行，但档案入口必须可见，
      否则「加备注/编辑」永远点不到 —— 所以 fallback 到唯一的网络。 */
  const cur = useMemo(() => {
    if (scope !== 'all') return nets.find((n) => n.key === scope) ?? null;
    return nets.length === 1 ? nets[0] : null;
  }, [nets, scope]);
  const visible = useMemo(
    () => (scopeIds ? rows.filter((r) => scopeIds.has(r.id)) : rows),
    [rows, scopeIds],
  );

  const sorted = useMemo(() => {
    const list = visible.slice().sort((a, b) => sortWeight(a) - sortWeight(b) || a.name.localeCompare(b.name));
    if (filter === 'running') return list.filter((r) => r.state === 'running');
    if (filter === 'alert') {
      return list.filter((r) => r.fault || r.health === 'degraded' || r.conflict_count > 0);
    }
    return list;
  }, [visible, filter]);

  const alerts = useMemo(
    () => buildAlerts(visible, onOpen, onRestart),
    [visible, onOpen, onRestart],
  );

  const onPurged = useCallback(() => data.refresh(), [data]);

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

  // 「全部」用后端 totals（唯一口径）；选中单个网络时就地聚合，见 localTotals 的注释。
  const t = scope === 'all' ? totals! : localTotals(visible);
  const totalRate = t.tx_bps + t.rx_bps;
  // 有采样点不等于有流量：全程 0 时画出来是一条贴底的线，看着像坏图。
  const hasTraffic = history.some((p) => p.tx > 0 || p.rx > 0);
  const directRate = t.online > 0 ? Math.round((t.p2p / Math.max(t.online, 1)) * 100) : null;

  return (
    <main className="dash">
      {error ? <div className="banner banner-error">刷新失败：{errorText(error)}</div> : null}

      {/* 滚动区只包上面两段：实例再多也让事件 ticker 钉在底部。 */}
      <div className="dash-cols">
        {nets.length > 0 && (
          <aside className="net-rail" aria-label="网络筛选">
            <div className="net-rail-head">网络</div>
            <button
              type="button"
              className={`net-item ${scope === 'all' ? 'is-on' : ''}`}
              onClick={() => setScope('all')}
              title="不筛选，显示全部实例"
            >
              <span className={`net-dot ${t.running > 0 ? 'is-on' : ''}`} />
              <span className="net-name">全部</span>
              <span className="net-count mono">
                {t.running}/{t.instances}
              </span>
            </button>
            {nets.map((n) => (
              <button
                key={n.key}
                type="button"
                className={`net-item ${scope === n.key ? 'is-on' : ''}`}
                onClick={() => setScope(scope === n.key ? 'all' : n.key)}
                title={`${n.name}：${n.total} 个实例，${n.running} 个运行中`}
              >
                <span className={`net-dot ${n.running > 0 ? 'is-on' : ''}`} />
                <span className="net-name">{n.name}</span>
                <span className="net-count mono">
                  {n.running}/{n.total}
                </span>
              </button>
            ))}
          </aside>
        )}
        <div className="dash-scroll">
          <KpiStrip
            cells={[
              {
                key: 'running',
                label: '运行中',
                value: String(t.running),
                suffix: `/ ${t.instances}`,
                tone: t.running > 0 ? 'ok' : 'default',
                foot: t.running === t.instances ? '全部在运行' : `${t.instances - t.running} 个未运行`,
                hint: '点击只看运行中的实例',
                active: filter === 'running',
                onClick: () => setFilter(filter === 'running' ? 'all' : 'running'),
              },
              {
                key: 'online',
                label: '在线节点',
                value: String(t.online),
                suffix: t.unknown > 0 ? `· ${t.unknown} 未知` : undefined,
                tone: t.online > 0 ? 'accent' : 'default',
                foot:
                  t.online > 0 ? (
                    <span>
                      {t.p2p} 直连 · {t.relay} 中转
                      {directRate != null ? ` · ${directRate}% 直连率` : ''}
                    </span>
                  ) : (
                    '暂无远端节点'
                  ),
                hint: '所有运行实例的远端节点之和（不含本机）；中转越多延迟通常越高',
              },
              {
                key: 'rate',
                label: '总吞吐',
                value: totalRate > 0 ? `≈ ${formatBps(totalRate)}` : '≈ 0 B/s',
                tone: totalRate > 0 ? 'accent' : 'default',
                foot: (
                  <span className="mono">
                    <span className="tx">↑{formatBps(t.tx_bps)}</span>
                    <span className="rx">↓{formatBps(t.rx_bps)}</span>
                  </span>
                ),
                hint: '各实例瞬时速率之和。采样时刻不同，只能算近似值',
              },
              {
                key: 'latency',
                label: '平均延迟',
                value: formatMs(t.avg_latency_ms),
                suffix: t.online > 0 ? `· ${t.online} 加权` : undefined,
                tone: t.avg_latency_ms == null ? 'default' : t.avg_latency_ms < 80 ? 'ok' : 'relay',
                foot:
                  t.avg_latency_ms == null
                    ? '无可用样本'
                    : t.avg_latency_ms < 80
                      ? '链路良好'
                      : t.avg_latency_ms < 150
                        ? '一般，可接受'
                        : '偏高，注意中转占比',
                hint: '按各实例在线节点数加权，不是简单平均',
              },
            ]}
            spark={
              hasTraffic ? (
                <Sparkline points={history} height={34} emptyText="" />
              ) : (
                <span className="kpi-spark-empty">
                  {t.running === 0 ? '无运行实例' : history.length < 2 ? '正在积累采样' : '近 2 分钟无流量'}
                </span>
              )
            }
          />

          <AlertStrip alerts={alerts} />

          <header className="dash-head">
            <h2>{cur?.name ?? '实例'}</h2>
            <span className="dim small">
              {sorted.length}/{visible.length}
            </span>
            {/* 选中网络时把档案摊开：备注和规划网段属于「这个网络是什么」，
                只在看这个网络的时候才有意义，所以不常驻在侧栏里。 */}
            {cur && (
              <>
                {cur.cidr && (
                  <span className="net-cidr mono" title="网络档案里记录的规划网段（只在本机记录）">
                    {cur.cidr}
                  </span>
                )}
                {cur.note && (
                  <span className="net-note" title={cur.note}>
                    {cur.note}
                  </span>
                )}
                <button
                  className="ghost small net-edit"
                  onClick={() => setEditing(cur)}
                  title="编辑这个网络的备注与规划网段"
                >
                  {cur.note || cur.cidr ? '编辑' : '加备注'}
                </button>
              </>
            )}
            <div className="seg">
              <button className={filter === 'all' ? 'is-on' : ''} onClick={() => setFilter('all')}>
                全部
              </button>
              <button className={filter === 'running' ? 'is-on' : ''} onClick={() => setFilter('running')}>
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
            <RefreshStamp
              atMs={view.generated_at_ms}
              extra={`采样 ${view.sampling.sampled} · 复用缓存 ${view.sampling.cached} · 失败 ${view.sampling.failed}`}
            />
          </header>

          {t.instances === 0 && (
            <FirstRunCard
              kernelVersion={system?.default_kernel_version}
              onCreate={onCreate}
              onOpenKernel={onOpenKernel}
            />
          )}

          <section className="icard-grid">
            {sorted.length === 0 && (
              <div className="panel pad dim">
                {scope === 'all'
                  ? '没有符合条件的实例，切回「全部」看看'
                  : `「${nets.find((n) => n.key === scope)?.name ?? scope}」下没有符合条件的实例`}
              </div>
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
      </div>

      <EventFeed
        entries={view.recent ?? []}
        orphans={view.orphan_events ?? 0}
        onOpen={onOpen}
        onPurged={onPurged}
        open={eventsOpen}
        onToggle={() => setEventsOpen((v) => !v)}
      />

      {editing && (
        <NetworkDialog
          network={editing}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            setNets(next);
            setEditing(null);
          }}
        />
      )}
    </main>
  );
}


/**
 * 首次使用引导。
 *
 * 桌面端第一次打开是一个空列表，用户不知道该先建网还是先下内核。
 * 这里按「先有内核 → 再建网络 → 最后分享」的顺序给三步，按钮直接落到现有入口，
 * 不额外造一套流程。
 */
const FirstRunCard = memo(function FirstRunCard({
  kernelVersion,
  onCreate,
  onOpenKernel,
}: {
  kernelVersion?: string;
  onCreate: () => void;
  onOpenKernel: () => void;
}) {
  const kernelReady = Boolean(kernelVersion);
  return (
    <section className="panel first-run">
      <header className="first-run-head">
        <h2>三步把它跑起来</h2>
        <span className="dim small">第一次用？照着下面走就行，都在这一个窗口里。</span>
      </header>
      <ol className="first-run-steps">
        <li className={kernelReady ? 'is-done' : ''}>
          <span className="first-run-idx">{kernelReady ? '✓' : '1'}</span>
          <div>
            <strong>准备内核</strong>
            <p className="dim small">
              {kernelReady
                ? `已经就绪：EasyTier ${kernelVersion}`
                : '便携包自带内核；安装版首次启动会自动下载。也可以手动选一个版本。'}
            </p>
          </div>
          {!kernelReady && (
            <button className="small" onClick={onOpenKernel}>
              打开内核中心
            </button>
          )}
        </li>
        <li>
          <span className="first-run-idx">2</span>
          <div>
            <strong>建一张网络</strong>
            <p className="dim small">起个网络名、设个密钥。已经有别人的邀请链接就选「加入已有网络」。</p>
          </div>
          <button className="small primary" onClick={onCreate}>
            新建实例
          </button>
        </li>
        <li>
          <span className="first-run-idx">3</span>
          <div>
            <strong>启动并分享</strong>
            <p className="dim small">点实例卡片上的「启动」；进网后点「分享」把二维码或链接发给对方。</p>
          </div>
        </li>
      </ol>
    </section>
  );
});