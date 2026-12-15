import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';

import { api, asIpcError, checkForUpdate, errorCode, errorText, getBridge, updaterEnabled } from './api';
import { InstanceList } from './components/InstanceList';
import { InstanceDialog } from './components/InstanceDialog';
import { KernelCenterView } from './views/KernelCenterView';
import { AclView } from './views/AclView';
import { MembersView } from './views/MembersView';
import { ServicesView } from './views/ServicesView';
import { SettingsView } from './views/SettingsView';
import { ServerDialog } from './components/ServerDialog';
import { ShareDialog } from './components/ShareDialog';
import { FaultHumanCard } from './components/FaultHumanCard';
import { DetailPanel } from './components/DetailPanel';
import { Topology } from './components/Topology';
import { TrafficChart } from './components/TrafficChart';
import { PeerList } from './components/PeerList';
import { DashboardView } from './views/DashboardView';
import { useDashboard } from './hooks/useDashboard';
import { useTheme } from './theme';
import type { ThemePref } from './theme';
import appIcon from './assets/app-icon.png';
import { applyDiff } from './topology';
import { memo } from 'react';
import type {
  AppEvent,
  InstanceView,
  IpcError,
  LogTail,
  MetricsTick,
  NodeInfo,
  PeerSnapshot,
  RouteInfo,
  SystemView,
  TrafficSource,
} from './types';

const CAPACITY = 300;

/** 左侧导航图标：Fluent 线性图标，1.5px 描边，随 currentColor 着色。 */
const NAV_ICONS: Record<string, ReactElement> = {
  field: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="10" cy="10" rx="7.4" ry="4.1" transform="rotate(-24 10 10)" />
      <circle cx="10" cy="10" r="2.1" />
      <circle cx="15.2" cy="5.8" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  ),
  dashboard: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <rect x="2.75" y="2.75" width="6" height="6" rx="1.4" />
      <rect x="11.25" y="2.75" width="6" height="6" rx="1.4" />
      <rect x="2.75" y="11.25" width="6" height="6" rx="1.4" />
      <rect x="11.25" y="11.25" width="6" height="6" rx="1.4" />
    </svg>
  ),
  detail: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 3.5h12v13H4z" />
      <path d="M7 7h6M7 10h6M7 13h3.5" />
    </svg>
  ),
  kernels: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 2.6l6.4 3.7v7.4L10 17.4 3.6 13.7V6.3z" />
      <path d="M3.6 6.3L10 10l6.4-3.7M10 10v7.4" />
    </svg>
  ),
  services: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10" cy="10" r="7.2" />
      <path d="M2.9 10h14.2M10 2.8c2.1 2 3.2 4.5 3.2 7.2S12.1 15.2 10 17.2C7.9 15.2 6.8 12.7 6.8 10S7.9 4.8 10 2.8z" />
    </svg>
  ),
  acl: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 2.6l6.2 2.5v5c0 3.6-2.5 6.5-6.2 7.5-3.7-1-6.2-3.9-6.2-7.5v-5z" />
      <path d="M7.4 9.9l1.9 1.9 3.4-3.6" />
    </svg>
  ),
  members: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="7.6" cy="7" r="3.1" />
      <path d="M2.4 16.4c0-2.9 2.3-4.6 5.2-4.6s5.2 1.7 5.2 4.6" />
      <path d="M13.6 4.5a3 3 0 010 5.4M14.8 12.2c1.8.5 3 1.9 3 4.2" />
    </svg>
  ),
  servers: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.9" y="3.4" width="14.2" height="5.2" rx="1.5" />
      <rect x="2.9" y="11.4" width="14.2" height="5.2" rx="1.5" />
      <path d="M5.9 6h.01M5.9 14h.01" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10" cy="10" r="2.6" />
      <path d="M10 2.6v1.8M10 15.6v1.8M3.8 3.8l1.3 1.3M14.9 14.9l1.3 1.3M2.6 10h1.8M15.6 10h1.8M3.8 16.2l1.3-1.3M14.9 5.1l1.3-1.3" />
    </svg>
  ),
};

/** 主题切换图标：跟随系统是一半填色的圆，浅色是太阳，深色是月亮。 */
const THEME_ICONS: Record<ThemePref, ReactElement> = {
  system: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="10" cy="10" r="7" />
      <path d="M10 3a7 7 0 010 14z" fill="currentColor" stroke="none" />
    </svg>
  ),
  light: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="10" cy="10" r="3.6" />
      <path d="M10 2.1v1.8M10 16.1v1.8M2.1 10h1.8M16.1 10h1.8M4.4 4.4l1.3 1.3M14.3 14.3l1.3 1.3M4.4 15.6l1.3-1.3M14.3 5.7l1.3-1.3" />
    </svg>
  ),
  dark: (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M16.2 12.6A6.8 6.8 0 017.4 3.8a6.8 6.8 0 108.8 8.8z" />
    </svg>
  ),
};

const THEME_LABEL: Record<ThemePref, string> = {
  system: '跟随系统',
  light: '浅色',
  dark: '深色',
};

const PAGE_TITLES: Record<string, string> = {
  dashboard: '总览',
  detail: '实例详情',
  kernels: '内核中心',
  services: '服务',
  acl: '安全',
  members: '成员',
  settings: '设置',
};

interface Banner {
  /** `update`：发现新版本，横幅用高对比底色，是唯一会主动抢视线的一种。 */
  kind: 'error' | 'info' | 'update';
  text: string;
  /** 结构化错误：有它就把 banner 渲染成人话卡，而不是一行码 + 日志。 */
  error?: IpcError;
  /** 可选的补救动作（如 E5001 的「以管理员重启」）。 */
  action?: { label: string; run: () => void };
}

/** 两份 peer 表内容一致时返回 true：避免每次轮询都触发整棵拓扑重排。 */
function samePeers(a: PeerSnapshot[], b: PeerSnapshot[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.key !== y.key ||
      x.ipv4 !== y.ipv4 ||
      x.hostname !== y.hostname ||
      x.tunnel_proto !== y.tunnel_proto ||
      x.cost !== y.cost ||
      x.latency_ms !== y.latency_ms ||
      x.role !== y.role
    ) {
      return false;
    }
  }
  return true;
}

// 拓扑与图表是页面上最重的两块：peer 表没变时让它们整块跳过重渲染。
const TopologyMemo = memo(Topology);
const TrafficChartMemo = memo(TrafficChart);

export default function App() {
  const [system, setSystem] = useState<SystemView | null>(null);
  const [instances, setInstances] = useState<InstanceView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** 两级视图：总览（默认）↔ 详情（三栏，沿用原布局）。 */
  const [view, setView] = useState<
    'dashboard' | 'detail' | 'kernels' | 'services' | 'acl' | 'members' | 'settings'
  >(
    'dashboard',
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  /** 明暗主题：存 localStorage，跨窗口重启保留。 */
  const theme = useTheme();
  /** 启动时查到的新版本：点横幅进设置页时直接拿它渲染卡片，不用再查一次网。 */
  const [knownUpdate, setKnownUpdate] = useState<{ version: string; notes: string; at: string } | null>(null);

  const [ticks, setTicks] = useState<MetricsTick[]>([]);
  const [rate, setRate] = useState({ tx_bps: 0, rx_bps: 0 });
  const [trafficSource, setTrafficSource] = useState<TrafficSource>('none');
  const [latency, setLatency] = useState<number | undefined>(undefined);

  const [node, setNode] = useState<NodeInfo | null>(null);
  const [routes, setRoutes] = useState<RouteInfo[]>([]);
  const [peers, setPeers] = useState<import('./types').PeerSnapshot[]>([]);
  const [counts, setCounts] = useState({ online: 0, p2p: 0, relay: 0, unknown: 0 });
  const [topoUpdatedAt, setTopoUpdatedAt] = useState<number | null>(null);
  const [log, setLog] = useState<LogTail | null>(null);
  const [logBusy, setLogBusy] = useState(false);
  const [demo, setDemo] = useState(false);

  // 对话框：`null` = 关闭；`'new'` = 新建；实例对象 = 编辑。
  const [editTarget, setEditTarget] = useState<InstanceView | 'new' | null>(null);
  /** 服务器节点管理（对端地址簿）。 */
  const [serverOpen, setServerOpen] = useState(false);
  /** 分享弹窗的目标实例 id；`null` = 关闭。 */
  const [shareTarget, setShareTarget] = useState<string | null>(null);
  /** 点 X 后的关窗询问框：最小化到托盘 or 退出并关闭所有实例。 */
  const [closeAsk, setCloseAsk] = useState(false);
  /** 点「启动」时才发现没提权：只在真的要起 TUN 实例时弹，不在首页常驻提醒。 */
  const [elevateAsk, setElevateAsk] = useState<{ id: string; name: string } | null>(null);

  // 事件回调里需要「当前选中的实例」，但不能把 selectedId 塞进 effect 依赖，
  // 否则每次切换实例都会重新订阅一次监听。
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;

  const selected = instances.find((i) => i.id === selectedId) ?? null;

  // 内核版本不在首屏提醒：要不要换版本由用户在内核中心自己决定，
  // 启动时联网查版本反而变成打扰（也会让离线启动多一次失败请求）。
  // 启动时查一次应用更新：只拉清单不下载，发现新版本就在顶部亮一条。
  // 手动检查仍是设置页那一次；这里只是让用户不必先想起来去点。
  useEffect(() => {
    if (!system) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void updaterEnabled()
        .then((on) => (on ? checkForUpdate() : null))
        .then((found) => {
          if (!found || cancelled) return;
          const at = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
          setKnownUpdate({ version: found.version, notes: found.notes, at });
          setBanner((prev) =>
            prev?.kind === 'error'
              ? prev
              : {
                  kind: 'update',
                  text: `有新版本 v${found.version}，当前 v${found.currentVersion}`,
                  action: { label: '去安装', run: () => setView('settings') },
                },
          );
        })
        .catch(() => {
          /* 检查更新失败不打扰：用户手动点的时候会看到具体原因 */
        });
    }, 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [system]);

  const restartElevated = useCallback(async () => {
    try {
      await api.restartElevated();
      // 成功后后端会自行退出并拉起提升实例，这里只是不再挡着用户。
      setBanner({ kind: 'info', text: '正在请求管理员权限…' });
    } catch (e) {
      setBanner({ kind: 'error', text: `提权失败：${errorText(e)}` });
    }
  }, []);

  const showError = useCallback(
    (e: unknown) => {
      const code = errorCode(e);
      const error = asIpcError(e);
      if (code === 'E5001') {
        setBanner({
          kind: 'error',
          text: errorText(e),
          error,
          action: { label: '以管理员重启', run: () => void restartElevated() },
        });
        return;
      }
      setBanner({ kind: 'error', text: errorText(e), error });
    },
    [restartElevated],
  );

  // -- 关窗询问框的两个出口 ---------------------------------------------------
  const minimizeToTray = useCallback(async () => {
    setCloseAsk(false);
    try {
      await api.hideMainWindow();
    } catch (e) {
      showError(e);
    }
  }, [showError]);

  const quitAndStopAll = useCallback(async () => {
    setCloseAsk(false);
    try {
      // 后端会先逐个优雅停止实例再退出；成功即进程消亡，无需后续处理。
      await api.quitAndStopAll();
    } catch (e) {
      showError(e);
    }
  }, [showError]);

  // -- 初次加载 -------------------------------------------------------------
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const bridge = await getBridge();
        if (!alive) return;
        setDemo(bridge.demo);

        const [sys, list] = await Promise.all([api.systemInfo(), api.listInstances()]);
        if (!alive) return;
        setSystem(sys);
        setInstances(list);
        if (list.length > 0) setSelectedId((cur) => cur ?? list[0].id);
      } catch (e) {
        showError(e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [showError]);

  // -- 事件订阅（单通道，靠 kind 分发）-------------------------------------
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;

    (async () => {
      const bridge = await getBridge();
      if (!alive) return;
      un = await bridge.listen((ev: AppEvent) => {
        switch (ev.kind) {
          case 'instance': {
            setInstances((prev) => {
              const i = prev.findIndex((x) => x.id === ev.view.id);
              if (i < 0) return [...prev, ev.view];
              const next = prev.slice();
              next[i] = ev.view;
              return next;
            });
            break;
          }
          case 'metrics': {
            if (ev.sample.id !== selectedRef.current) break;
            setTicks((prev) => {
              const next = prev.concat(ev.sample.tick);
              return next.length > CAPACITY ? next.slice(next.length - CAPACITY) : next;
            });
            setRate(ev.sample.rate);
            setLatency(ev.sample.avg_latency_ms);
            setTrafficSource(ev.sample.traffic_source);
            setTopoUpdatedAt(Date.now());
            break;
          }
          case 'topology': {
            if (ev.id !== selectedRef.current) break;
            // 没有新增/下线时保持原引用：拓扑与列表据此跳过重渲染
            setPeers((prev) =>
              ev.diff.upserts.length === 0 && ev.diff.removed.length === 0 ? prev : applyDiff(prev, ev.diff),
            );
            setCounts({
              online: ev.diff.online,
              p2p: ev.diff.p2p,
              relay: ev.diff.relay,
              unknown: ev.diff.unknown,
            });
            setTopoUpdatedAt(Date.now());
            break;
          }
          case 'fault': {
            if (ev.id !== selectedRef.current) break;
            setBanner({
              kind: 'error',
              text: `${ev.error.code} ${ev.error.message}`,
              error: ev.error,
            });
            break;
          }
        }
      });
    })();

    return () => {
      alive = false;
      un?.();
    };
  }, []);

  // -- 关窗询问：桌面壳拦下点 X 后发事件过来，这里弹三选框 -------------------
  // 双通道：listen 走常规事件；window.__bintierOnCloseAsk 由桌面壳 eval 直调兜底
  // （listen 若因权限/时机失败，弹窗依然会出）。Enter = 最小化，Esc = 取消。
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;

    const fire = () => setCloseAsk(true);
    (window as unknown as Record<string, unknown>).__bintierOnCloseAsk = fire;

    (async () => {
      const bridge = await getBridge();
      if (!alive) return;
      un = await bridge.onCloseAsk(fire);
    })().catch(() => {
      // listen 通道失败不打扰用户：eval 兜底已经能叫起弹窗。
    });

    return () => {
      alive = false;
      un?.();
      delete (window as unknown as Record<string, unknown>).__bintierOnCloseAsk;
    };
  }, []);

  useEffect(() => {
    if (!closeAsk) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCloseAsk(false);
      if (e.key === 'Enter') void minimizeToTray();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeAsk, minimizeToTray]);

  // -- 非运行态：立刻清掉连接期遥测，避免停止后还显示旧吞吐/旧拓扑 ----------
  // 后端 stop 已 remove metrics ring，这里同步 UI；否则截图里会出现
  // 「已停止」却仍有 RTT / 1 在线 / 历史流量曲线的假象。
  useEffect(() => {
    const state = selected?.status.state;
    if (!selectedId || state === 'running') return;
    setPeers([]);
    setCounts({ online: 0, p2p: 0, relay: 0, unknown: 0 });
    setRate({ tx_bps: 0, rx_bps: 0 });
    setLatency(undefined);
    setTrafficSource('none');
    setNode(null);
    setRoutes([]);
    setTicks([]);
    setTopoUpdatedAt(null);
  }, [selected?.status.state, selectedId]);

  // -- 切换实例：拉一次全量（曲线历史 / 拓扑 / 本机 / 路由 / 日志）----------
  // 运行态用布尔值进依赖：只在「启动/停止」翻转时重拉，不在每次 status 刷新时打爆后端。
  const isRunning = selected?.status.state === 'running';

  // -- 运行中：1.5s 全量拉流量 + 拓扑 + 本机节点 -----------------------------
  // 事件通道负责 1Hz 平滑；这里保证 DHCP 拿到 IP、新 peer 入网、曲线都在动。
  // 只靠事件会「冻住」（自节点 IP / 空指标环）。
  useEffect(() => {
    if (!selectedId || !isRunning) return;
    let alive = true;
    const pull = async () => {
      // 窗口不可见（最小化到托盘 / 切到别的应用）时跳过这一拍，
      // 切回可见时由 visibilitychange 立即补一次。
      if (document.visibilityState === 'hidden') return;
      try {
        // 一次 IPC、后端一把锁内只采一次样：metrics 与 topology 出自同一拍，
        // peer 计数不会和吞吐曲线互相打架。
        const detail = await api.detail(selectedId);
        if (!alive) return;
        setTicks(detail.metrics.samples.slice(-CAPACITY));
        setRate(detail.metrics.rate);
        setLatency(detail.metrics.avg_latency_ms);
        if (detail.metrics.traffic_source) setTrafficSource(detail.metrics.traffic_source);
        setPeers((prev) => (samePeers(prev, detail.topology.peers) ? prev : detail.topology.peers));
        setCounts({
          online: detail.topology.diff.online,
          p2p: detail.topology.diff.p2p,
          relay: detail.topology.diff.relay,
          unknown: detail.topology.diff.unknown,
        });
        setNode(detail.node);
        setTopoUpdatedAt(Date.now());
      } catch {
        // 采样失败由事件或下一轮兜底
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void pull();
    };
    // 首次拉取交给下面的「切换实例」effect：两个 effect 同拍触发时各采一次样，
    // 会让后端白跑一趟。
    const t = setInterval(() => void pull(), 1500);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [selectedId, isRunning]);

  useEffect(() => {
    if (!selectedId) return;
    let alive = true;
    setTicks([]);
    setPeers([]);
    setNode(null);
    setRoutes([]);
    setLog(null);
    setTrafficSource('none');

    (async () => {
      const running = isRunning;
      try {
        const detail = await api.detail(selectedId);
        if (!alive) return;
        setTicks(detail.metrics.samples.slice(-CAPACITY));
        setRate(detail.metrics.rate);
        setLatency(detail.metrics.avg_latency_ms);
        if (detail.metrics.traffic_source) setTrafficSource(detail.metrics.traffic_source);
        setPeers((prev) => (samePeers(prev, detail.topology.peers) ? prev : detail.topology.peers));
        setCounts({
          online: detail.topology.diff.online,
          p2p: detail.topology.diff.p2p,
          relay: detail.topology.diff.relay,
          unknown: detail.topology.diff.unknown,
        });
        setNode(detail.node);
        setTopoUpdatedAt(detail.node ? Date.now() : null);
      } catch {
        // 未运行时读不到曲线是正常状态，不弹错。
      }

      if (!running) return;

      try {
        const rt = await api.routes(selectedId);
        if (!alive) return;
        setRoutes(rt);
      } catch (e) {
        if (alive) showError(e);
      }

      // 日志单独 try：读不到日志不该影响拓扑与本机信息已经拿到的部分。
      try {
        const l = await api.log(selectedId, 200);
        if (alive) setLog(l);
      } catch {
        /* 日志文件还没落盘是正常现象 */
      }
    })();

    return () => {
      alive = false;
    };
  }, [selectedId, isRunning, showError]);

  const refreshLog = useCallback(async () => {
    if (!selectedId) return;
    setLogBusy(true);
    try {
      setLog(await api.log(selectedId, 200));
    } catch (e) {
      showError(e);
    } finally {
      setLogBusy(false);
    }
  }, [selectedId, showError]);

  const withBusy = useCallback(
    async (id: string, fn: () => Promise<InstanceView>) => {
      setBusyId(id);
      setBanner(null);
      try {
        const view = await fn();
        setInstances((prev) => {
          const i = prev.findIndex((x) => x.id === view.id);
          if (i < 0) return prev;
          const next = prev.slice();
          next[i] = view;
          return next;
        });
      } catch (e) {
        // 前置拒绝（缺内核 / 缺密钥 / 虚拟 IP 重复）走这里：状态机不变，
        // 用户补好条件后可以直接再点一次。
        showError(e);
      } finally {
        setBusyId(null);
      }
    },
    [showError],
  );

  /** TUN 虚拟网卡要管理员权限；relay / proxy 不需要，别误伤。 */
  const needsElevation = useCallback(
    (inst: Pick<InstanceView, 'kind'> | null | undefined): boolean =>
      !!inst && inst.kind === 'tun' && system != null && !system.elevated,
    [system],
  );

  const onStart = useCallback(
    (id: string) => {
      const inst = instances.find((i) => i.id === id);
      if (inst && needsElevation(inst)) {
        setElevateAsk({ id: inst.id, name: inst.name });
        return;
      }
      void withBusy(id, () => api.start(id));
    },
    [instances, needsElevation, withBusy],
  );
  const onStop = useCallback((id: string) => withBusy(id, () => api.stop(id)), [withBusy]);
  const onRestart = useCallback(
    (id: string) => withBusy(id, () => api.restart(id)),
    [withBusy],
  );

  const onRemove = useCallback(
    (id: string) => {
      const view = instances.find((i) => i.id === id);
      const label = view?.name ?? id;
      if (!window.confirm(`删除实例「${label}」？配置与日志会一并移除，运行中的内核会被停止。`)) {
        return;
      }
      void (async () => {
        try {
          await api.remove(id);
          setInstances((prev) => prev.filter((x) => x.id !== id));
          setSelectedId((cur) => (cur === id ? null : cur));
          setBanner({ kind: 'info', text: `已删除 ${label}` });
        } catch (e) {
          showError(e);
        }
      })();
    },
    [instances, showError],
  );

  const onSaved = useCallback(
    (saved: InstanceView, opts?: { start?: boolean }) => {
      setEditTarget(null);
      setInstances((prev) => {
        const i = prev.findIndex((x) => x.id === saved.id);
        if (i < 0) return [...prev, saved];
        const next = prev.slice();
        next[i] = saved;
        return next;
      });
      setSelectedId(saved.id);
      setView('detail');

      if (!opts?.start) {
        setBanner({ kind: 'info', text: `已保存 ${saved.name}` });
        return;
      }
      // 向导勾了「创建后立即启动」也一样：先提醒提权，别让用户看到 E5001 才知道。
      if (needsElevation(saved)) {
        setBanner({ kind: 'info', text: `已创建 ${saved.name}，启动前需要管理员权限` });
        setElevateAsk({ id: saved.id, name: saved.name });
        return;
      }
      // 向导第 4 步勾了「创建后立即启动」：创建与启动是两个 IPC，
      // 启动失败（缺内核 / 端口冲突 / 虚拟 IP 重复）不能让前面的创建白做，
      // 所以这里各自报错，并且失败时仍停在详情页让用户补条件。
      void (async () => {
        try {
          const started = await api.start(saved.id);
          setInstances((prev) => prev.map((x) => (x.id === started.id ? started : x)));
          setBanner({ kind: 'info', text: `已创建并启动 ${started.name}` });
        } catch (e) {
          setBanner({
            kind: 'error',
            text: `${saved.name} 已创建，但启动失败：${errorText(e)}`,
          });
        }
      })();
    },
    [needsElevation, showError],
  );

  const onShare = useCallback(
    (id: string) => {
      if (!instances.some((i) => i.id === id)) return;
      setShareTarget(id);
    },
    [instances],
  );

  const runningCount = instances.filter((i) => i.status.state === 'running').length;
  // 全局异常感知：详情页里看不到总览的告警条，顶栏必须自己会亮。
  // 口径与总览「需处理」筛选一致：有故障 / 控制面失联 / 网段冲突。
  // 不要用 `health !== healthy`：用户主动停止的实例 health 也是 down，
  // 那样顶栏会常亮「异常」，点进去「需处理」却是空的。
  const alertCount = instances.filter(
    (i) => i.status.fault || i.health === 'degraded' || (i.subnet_conflicts_with?.length ?? 0) > 0,
  ).length;
  const hasSevere = instances.some((i) => i.status.fault);
  /** 总览的筛选受控于顶栏：健康灯点一下 → 切到总览并直接亮出「需处理」。 */
  const [dashFilter, setDashFilter] = useState<'all' | 'running' | 'alert'>('all');
  const jumpToAlerts = useCallback(() => {
    setView('dashboard');
    setDashFilter('alert');
  }, []);

  // 总览数据挂在 App 上：切到详情页时停止轮询（`enabled=false`），
  // 但 2 分钟窗口与各实例迷你曲线不会因为来回切而清空。
  const dashboard = useDashboard(view === 'dashboard');

  const openDetail = useCallback((id: string) => {
    setSelectedId(id);
    setView('detail');
  }, []);

  /**
   * 详情页故障卡的主操作。只给「点一下就能推进」的故障配按钮：
   * 缺内核去内核页、配置/端口问题直接打开编辑、提权问题直接重启。
   * 其余故障（如崩溃循环）保留卡片说明，避免给出没有把握的动作。
   */
  const faultAction = (inst: InstanceView) => {
    switch (inst.status.fault) {
      case 'permission_required':
        return { label: '以管理员重启', run: () => void restartElevated() };
      case 'kernel_missing':
      case 'kernel_not_executable':
      case 'kernel_probe_failed':
      case 'kernel_checksum_mismatch':
      case 'kernel_unsupported':
      case 'kernel_download_failed':
        return { label: '打开内核中心', run: () => setView('kernels') };
      case 'port_conflict':
      case 'config_invalid':
      case 'secret_unavailable':
      case 'subnet_conflict':
      case 'tun_name_in_use':
        return { label: '编辑实例', run: () => setEditTarget(inst) };
      default:
        return undefined;
    }
  };

  return (
    <div className="app">
      <nav className="appnav" aria-label="主导航">
        <div className="appnav-head">
          <img className="logo" src={appIcon} alt="" aria-hidden draggable={false} />
          <div>
            <div className="brand-name">BinTier</div>
            <div className="brand-sub">内核 {system?.default_kernel_version ?? '—'}</div>
          </div>
        </div>

        <button
          className={`nav-item${view === 'dashboard' ? ' is-on' : ''}`}
          onClick={() => setView('dashboard')}
          title="总览：所有实例的聚合状态"
        >
          {NAV_ICONS.dashboard}
          总览
        </button>
        <button
          className="nav-item"
          onClick={() => {
            window.location.hash = '#/';
          }}
          title="网络现场：默认空间视图"
        >
          {NAV_ICONS.field}
          网络现场
        </button>
        <button
          className={`nav-item${view === 'detail' ? ' is-on' : ''}`}
          onClick={() => setView('detail')}
          disabled={!selected}
          title={selected ? `查看 ${selected.name}` : '先选择一个实例'}
        >
          {NAV_ICONS.detail}
          实例详情
        </button>
        <button
          className={`nav-item${view === 'kernels' ? ' is-on' : ''}`}
          onClick={() => setView('kernels')}
          title="内核中心：多版本安装、默认内核与卸载"
        >
          {NAV_ICONS.kernels}
          内核中心
        </button>
        <button
          className={`nav-item${view === 'services' ? ' is-on' : ''}`}
          onClick={() => setView('services')}
          title="服务：进网后可访问的网页、远程桌面与 SSH"
        >
          {NAV_ICONS.services}
          服务
        </button>
        <button
          className={`nav-item${view === 'acl' ? ' is-on' : ''}`}
          onClick={() => setView('acl')}
          title="安全：用本机 Windows 防火墙限制谁能访问这台电脑"
        >
          {NAV_ICONS.acl}
          安全
        </button>
        <button
          className={`nav-item${view === 'members' ? ' is-on' : ''}`}
          onClick={() => setView('members')}
          title="成员：本地成员簿、角色与邀请链接"
        >
          {NAV_ICONS.members}
          成员
        </button>

        <div className="nav-sep" />

        <button className="nav-item" onClick={() => setServerOpen(true)} title="维护常用的对端地址，实例创建/编辑时直接选用">
          {NAV_ICONS.servers}
          服务器
        </button>

        <div className="nav-grow" />

        <button
          className={`nav-item${view === 'settings' ? ' is-on' : ''}`}
          onClick={() => setView('settings')}
          title="设置：开机自启、启动恢复、日志保留与环境信息"
        >
          {NAV_ICONS.settings}
          设置
        </button>
      </nav>

      <div className="appmain" data-view={view}>
      <header className="topbar">
        <h1 className="topbar-title">{PAGE_TITLES[view]}</h1>
        <div className="topbar-right">
          {demo && <span className="badge badge-demo">DEMO 数据</span>}
          <button
            type="button"
            className={`health-lamp${hasSevere ? ' is-severe' : alertCount > 0 ? ' is-warn' : ''}`}
            onClick={jumpToAlerts}
            title={
              alertCount > 0
                ? `${alertCount} 个实例异常，点击查看需处理列表`
                : '全部正常 · 点击打开总览'
            }
          >
            <span className="lamp-dot" />
            {runningCount}/{instances.length} 运行
            {alertCount > 0 && <em className="lamp-alert">· {alertCount} 异常</em>}
          </button>
          <button
            className="theme-toggle"
            title={`外观：${THEME_LABEL[theme.pref]}（点击切换 跟随系统 → 浅色 → 深色）`}
            aria-label={`外观：${THEME_LABEL[theme.pref]}，点击切换`}
            onClick={() => {
              const order: ThemePref[] = ['system', 'light', 'dark'];
              const i = order.indexOf(theme.pref);
              theme.setPref(order[(i + 1) % order.length]);
            }}
          >
            {THEME_ICONS[theme.pref]}
          </button>
          {/* 退出兜底：托盘菜单在 Windows 折叠区里可能弹不出来，不能把退出只挂在托盘上 */}
          <button
            className="power"
            title="退出 BinTier（正在运行的实例会被逐一优雅停止，然后退出程序）"
            onClick={() => {
              if (
                window.confirm(
                  '退出 BinTier？\n\n正在运行的实例会被逐一停止（内核正常收尾），然后退出程序。\n也可选择只最小化到托盘：点窗口右上角 X 即可。',
                )
              ) {
                void api.quitApp();
              }
            }}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M8 1.8v6.4" />
              <path d="M4.1 4.3a5.6 5.6 0 1 0 7.8 0" />
            </svg>
          </button>
          <button className="primary" onClick={() => setEditTarget('new')}>
            新建实例
          </button>
        </div>
      </header>

      {banner && (
        <div className={`banner banner-${banner.kind}${banner.error ? ' banner-fault' : ''}`}>
          {banner.error ? (
            <>
              <FaultHumanCard
                error={banner.error}
                compact
                action={
                  banner.action
                    ? {
                        label: banner.action.label,
                        run: () => {
                          banner.action?.run();
                          setBanner(null);
                        },
                      }
                    : undefined
                }
              />
              <button className="ghost small banner-close" onClick={() => setBanner(null)}>
                关闭
              </button>
            </>
          ) : (
            <>
              <span className="banner-main">
                {banner.kind === 'update' && (
                  <span className="banner-icon" aria-hidden="true">
                    ↑
                  </span>
                )}
                <span>{banner.text}</span>
              </span>
              <span className="banner-actions">
                {banner.action && (
                  <button
                    className={banner.kind === 'update' ? 'banner-cta' : 'small'}
                    onClick={() => {
                      banner.action?.run();
                      setBanner(null);
                    }}
                  >
                    {banner.action.label}
                  </button>
                )}
                <button
                  className={banner.kind === 'update' ? 'banner-close-x' : 'ghost small'}
                  onClick={() => setBanner(null)}
                >
                  关闭
                </button>
              </span>
            </>
          )}
        </div>
      )}

      {view === 'settings' ? (
        <SettingsView
          system={system}
          knownUpdate={knownUpdate}
          themePref={theme.pref}
          onThemeChange={theme.setPref}
        />
      ) : view === 'kernels' ? (
        <KernelCenterView />
      ) : view === 'services' ? (
        <ServicesView instances={instances} />
      ) : view === 'acl' ? (
        <AclView system={system} onRestartElevated={() => void restartElevated()} />
      ) : view === 'members' ? (
        <MembersView
          instances={instances}
          onImportInvite={() => {
            setEditTarget('new');
            setView('detail');
          }}
        />
      ) : view === 'dashboard' ? (
        <DashboardView
          data={dashboard}
          system={system}
          busyId={busyId}
          filter={dashFilter}
          onFilterChange={setDashFilter}
          onOpen={openDetail}
          onStart={onStart}
          onStop={onStop}
          onRestart={onRestart}
          onShare={onShare}
          onCreate={() => setEditTarget('new')}
          onOpenKernel={() => setView('kernels')}
        />
      ) : (
        <div className="layout">
          <InstanceList
            instances={instances}
            selectedId={selectedId}
            busyId={busyId}
            onSelect={setSelectedId}
            onStart={onStart}
            onStop={onStop}
            onRestart={onRestart}
            onEdit={(id) => {
              const v = instances.find((i) => i.id === id);
              if (v) setEditTarget(v);
            }}
            onRemove={onRemove}
            onCreate={() => setEditTarget('new')}
            onShare={onShare}
          />

          <main className="main-col">
            {selected ? (
              <>
                <section className="panel status-panel">
                  <div className="status-left">
                    <h1>{selected.name}</h1>
                    <div className="status-meta">
                      <span className={`state state-${selected.status.state}`}>
                        {selected.state_label}
                      </span>
                      <span className={`state health-${selected.health}`}>
                        {selected.health_label}
                      </span>
                      <span className="mono dim">{selected.network_name}</span>
                      <span className="mono dim">{selected.ipv4 ?? '仅中转'}</span>
                      <span className="mono dim">
                        监听 {selected.listeners.tcp}/tcp · {selected.listeners.udp}/udp
                      </span>
                    </div>
                  </div>
                  <div className="status-right mono dim">
                    {selected.running?.log_path ?? selected.dir}
                  </div>
                </section>

                {selected.status.fault && (
                  <FaultHumanCard
                    fault={selected.status.fault}
                    title={`${selected.name} 需要处理`}
                    action={faultAction(selected)}
                  />
                )}

                <TrafficChartMemo
                  samples={ticks}
                  rate={rate}
                  latencyMs={latency}
                  source={trafficSource}
                  capacity={CAPACITY}
                />

                <PeerList
                  peers={peers}
                  selfName={selected.hostname}
                  selfIp={node?.ipv4_cidr ?? node?.ipv4 ?? selected.ipv4 ?? undefined}
                />

                <TopologyMemo
                  node={node}
                  peers={peers}
                  online={counts.online}
                  p2p={counts.p2p}
                  relay={counts.relay}
                  unknown={counts.unknown}
                  hostname={selected.hostname}
                  configuredServers={selected.peers.map((p) => p.uri)}
                  instanceRunning={selected.status.state === 'running'}
                  updatedAtMs={topoUpdatedAt}
                />
              </>
            ) : (
              <section className="panel empty">
                <p>左侧选择一个实例</p>
              </section>
            )}
          </main>

          <DetailPanel
            view={selected}
            node={node}
            routes={routes}
            log={log}
            onRefreshLog={refreshLog}
            logBusy={logBusy}
          />
        </div>
      )}
      </div>

      {editTarget && (
        <InstanceDialog
          instance={editTarget === 'new' ? null : editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={onSaved}
        />
      )}
      {shareTarget &&
        (() => {
          const target = instances.find((i) => i.id === shareTarget);
          return target ? (
            <ShareDialog instance={target} onClose={() => setShareTarget(null)} />
          ) : null;
        })()}
      {serverOpen && <ServerDialog onClose={() => setServerOpen(false)} />}
      {elevateAsk && (
        <div className="modal-backdrop" onClick={() => setElevateAsk(null)}>
          <div className="modal close-ask" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>需要管理员权限</h2>
            </div>
            <div className="modal-body">
              <p className="modal-sub">
                「{elevateAsk.name}」使用 TUN 虚拟网卡组网，需要管理员权限才能启动。
                中继和代理实例不受影响。
              </p>
              <p className="modal-sub dim">
                以管理员身份重启后，回到这里点一次「启动」即可。
              </p>
            </div>
            <div className="modal-foot close-ask-foot">
              <button onClick={() => setElevateAsk(null)}>取消</button>
              <button
                className="primary"
                onClick={() => {
                  setElevateAsk(null);
                  void restartElevated();
                }}
              >
                以管理员重启
              </button>
            </div>
          </div>
        </div>
      )}
      {closeAsk && (
        <div className="modal-backdrop" onClick={() => setCloseAsk(false)}>
          <div className="modal close-ask" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>关闭 BinTier</h2>
            </div>
            <div className="modal-body">
              <p className="modal-sub">
                实例在窗口关闭后仍会在后台运行，托盘图标保持常驻。
              </p>
            </div>
            <div className="modal-foot close-ask-foot">
              <button onClick={() => setCloseAsk(false)}>取消</button>
              <button className="danger" onClick={() => void quitAndStopAll()}>
                退出并关闭所有实例
              </button>
              <button className="primary" onClick={() => void minimizeToTray()}>
                最小化到托盘
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
