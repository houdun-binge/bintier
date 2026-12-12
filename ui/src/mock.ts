// 浏览器里跑界面用的假后端。
//
// 目的只有一个：在没有 Tauri（本机是 mingw 工具链，构建不了 Tauri）的情况下，
// 也能把布局、曲线、拓扑图调出来。**它不模拟任何内核行为**：没有子进程、
// 不创建网卡、不写配置。数据形状严格照抄 `bin-ipc` 的 DTO，字段名写错会立刻
// 在界面上表现为空白，因此它同时也是契约的冒烟测试。
//
// 真机上永远走 `api.ts` 的 Tauri 分支，这个文件不会被打进产物之外的路径
// （`import()` 会在 Tauri 分支里被摇掉）。

import type {
  AclRuleView,
  AppEvent,
  InstanceView,
  KernelProgress,
  KernelView,
  MemberView,
  NodeInfo,
  RouteInfo,
  ServerView,
  ServiceView,
  SettingsView,
  TopologyView,
} from './types';
import { encodeShare } from './share';

const BOOT = Date.now();

function isoAgo(ms: number): string {
  return new Date(BOOT - ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function instance(over: Partial<InstanceView> & Pick<InstanceView, 'id' | 'name'>): InstanceView {
  return {
    kind: 'tun',
    kernel_version: '2.6.4',
    network_name: over.name,
    ipv4: '10.126.126.10',
    dhcp: false,
    hostname: `bintier-${over.name}`,
    listeners: { tcp: 11010, udp: 11010, wg: 11011, ws: false },
    peers: [{ uri: 'tcp://public.easytier.cn:11010' }],
    proxy_networks: [],
    status: {
      id: over.id,
      kernel_version: '2.6.4',
      state: 'running',
      rpc_unreachable: false,
      pid: 4321,
      rpc_port: 15890,
      since: isoAgo(1000 * 60 * 12),
      restart_count: 0,
    },
    state_label: '运行中',
    health: 'healthy',
    health_label: '健康',
    has_secret: true,
    running: {
      pid: 4321,
      rpc_port: 15890,
      log_path: `~/.bintier/instances/${over.id}/logs/core.log`,
      job_attached: true,
    },
    dir: `~/.bintier/instances/${over.id}`,
    ...over,
  };
}

const instances: InstanceView[] = [
  instance({ id: 'inst-home', name: 'home-lan' }),
  instance({
    id: 'inst-game',
    name: 'game-relay',
    kind: 'relay',
    ipv4: undefined,
    hostname: 'bintier-relay',
    status: {
      id: 'inst-game',
      kernel_version: '2.6.4',
      state: 'faulted',
      rpc_unreachable: false,
      rpc_port: 0,
      since: isoAgo(1000 * 60 * 60 * 3),
      restart_count: 1,
      // DEMO 里留一个真实形状的故障，方便直接看到人话卡与「需处理」筛选。
      fault: 'port_conflict',
    },
    state_label: '启动失败',
    health: 'down',
    health_label: '未运行',
    running: undefined,
    peers: [{ uri: 'tcp://10.103.67.33:21010' }],
  }),
  // 多两个网络 / 一个停止的实例：单实例的 demo 截图看起来像空壳，
  // 而真实用法往往是「家里 + 公司」两套网并存。
  instance({
    id: 'inst-office',
    name: 'office-lan',
    network_name: 'office-lan',
    ipv4: '10.144.7.21',
    hostname: 'bintier-office',
    listeners: { tcp: 11020, udp: 11020, wg: 11021, ws: false },
    peers: [{ uri: 'tcp://public.easytier.cn:11010' }],
  }),
  instance({
    id: 'inst-nas',
    name: 'nas-bridge',
    network_name: 'home-lan',
    kind: 'proxy',
    ipv4: '10.126.126.30',
    hostname: 'bintier-nas',
    listeners: { tcp: 11030, udp: 11030, wg: 0, ws: true },
    peers: [{ uri: 'tcp://10.126.126.5:11010' }],
  }),
  instance({
    id: 'inst-lab',
    name: 'lab-test',
    network_name: 'lab-test',
    ipv4: '10.200.0.4',
    hostname: 'bintier-lab',
    status: {
      id: 'inst-lab',
      kernel_version: '2.6.4',
      state: 'stopped',
      rpc_unreachable: false,
      rpc_port: 0,
      since: isoAgo(1000 * 60 * 60 * 26),
      restart_count: 0,
    },
    state_label: '已停止',
    health: 'down',
    health_label: '未运行',
    running: undefined,
    peers: [],
  }),
];

// 计数器：单调递增，曲线才像真的（速率由界面按 delta 算）。
let tx = 1_204_318;
let rx = 8_912_004;
const ring: { at_ms: number; tx_bytes: number; rx_bytes: number }[] = [];

for (let i = 120; i > 0; i--) {
  const at = Date.now() - i * 1000;
  // 造一段「有起伏」的历史，避免打开就是一条直线
  const wave = 0.5 + 0.5 * Math.sin((i / 14) * Math.PI);
  tx += Math.round(1800 + wave * 42_000 + Math.random() * 6000);
  rx += Math.round(5200 + wave * 96_000 + Math.random() * 9000);
  ring.push({ at_ms: at, tx_bytes: tx, rx_bytes: rx });
}

const topology: TopologyView = {
  id: 'inst-home',
  diff: {
    upserts: [],
    removed: [],
    online: 3,
    p2p: 2,
    relay: 1,
    unknown: 0,
  },
  peers: [
    {
      key: 'id:1868564956',
      hostname: 'office-nas',
      ipv4: '10.126.126.2',
      cost: 'p2p',
      latency_ms: 3.4,
      tunnel_proto: 'udp',
    },
    {
      key: 'id:390879727',
      hostname: 'macbook',
      ipv4: '10.126.126.3',
      cost: 'p2p',
      latency_ms: 11.8,
      tunnel_proto: 'udp',
    },
    {
      key: 'id:771002311',
      hostname: 'aws-relay',
      ipv4: '10.126.126.9',
      cost: 'relay',
      latency_ms: 58.2,
      tunnel_proto: 'tcp',
    },
  ],
};

const node: NodeInfo = {
  hostname: 'bintier-home',
  ipv4: '10.126.126.10',
  ipv4_cidr: '10.126.126.10/24',
  peer_id: '1114963682',
  version: '2.6.4-8428a89d',
  nat_type: 'symmetric',
  public_ip: '223.160.115.181',
  inst_id: '280f1f51-e2d3-43c9-9a5a-5cf5ae0626f8',
  listeners: ['tcp://0.0.0.0:11010', 'udp://0.0.0.0:11010'],
  proxy_cidrs: [],
};

const routes: RouteInfo[] = [
  {
    ipv4: '10.126.126.10/24',
    hostname: 'bintier-home',
    proxy_cidrs: [],
    next_hop_ipv4: '-',
    next_hop_hostname: 'Local',
    cost: 'local',
    path_len: 0,
    path_latency_ms: 0,
  },
  {
    ipv4: '10.126.126.2/24',
    hostname: 'office-nas',
    proxy_cidrs: [],
    next_hop_ipv4: 'DIRECT',
    next_hop_hostname: 'DIRECT',
    cost: 'p2p',
    path_len: 1,
    path_latency_ms: 4,
  },
  {
    ipv4: '10.126.126.9/24',
    hostname: 'aws-relay',
    proxy_cidrs: [],
    next_hop_ipv4: '10.126.126.2',
    next_hop_hostname: 'office-nas',
    cost: 'relay',
    path_len: 2,
    path_latency_ms: 63,
  },
];

const kernels: KernelView[] = [
  {
    version: '2.6.4',
    channel: 'stable',
    origin: 'local',
    os: 'windows',
    arch: 'x86_64',
    installed_at: isoAgo(1000 * 60 * 60 * 26),
    is_stable: true,
    modified: false,
    capability_count: 78,
    capabilities: ['rpc-portal-whitelist', 'disable-env-parsing', 'config-dir'],
    limits: ['无 UDP FEC', '无 DHCPv6'],
    core_path: '~/.bintier/kernels/easytier-2.6.4/easytier-core.exe',
    cli_path: '~/.bintier/kernels/easytier-2.6.4/easytier-cli.exe',
    used_by: ['办公室'],
    is_default: true,
  },
];

const logs = [
  '[INFO] new listener added listener=tcp://0.0.0.0:11010',
  '[INFO] new listener added listener=udp://0.0.0.0:11010',
  '[WARN] Failed to add Easytier to firewall allowlist error=拒绝访问。(0x80070005)',
  '[INFO] connecting to peer dst="tcp://public.easytier.cn:11010"',
  '[INFO] peer connected peer_id=1868564956 cost=p2p',
  '[INFO] route table updated entries=3',
];

let seq = 0;

function tickOnce(): AppEvent[] {
  const now = Date.now();
  const wave = 0.5 + 0.5 * Math.sin((seq / 9) * Math.PI);
  tx += Math.round(2400 + wave * 52_000 + Math.random() * 7000);
  rx += Math.round(6800 + wave * 110_000 + Math.random() * 11_000);
  ring.push({ at_ms: now, tx_bytes: tx, rx_bytes: rx });
  if (ring.length > 300) ring.shift();

  const prev = ring[ring.length - 2] ?? { at_ms: now - 1000, tx_bytes: tx, rx_bytes: rx };
  const dt = Math.max(1, now - prev.at_ms) / 1000;

  seq += 1;
  const events: AppEvent[] = [
    {
      kind: 'metrics',
      sample: {
        id: 'inst-home',
        tick: { at_ms: now, tx_bytes: tx, rx_bytes: rx },
        rate: {
          tx_bps: Math.round((tx - prev.tx_bytes) / dt),
          rx_bps: Math.round((rx - prev.rx_bytes) / dt),
        },
        avg_latency_ms: 18.4 + Math.sin(seq / 5) * 6,
        traffic_source: 'stats',
      },
    },
  ];

  // 拓扑不再每秒发：真实后端也只在 diff 非空时发，这里模拟一次抖动。
  if (seq % 25 === 0) {
    events.push({
      kind: 'topology',
      id: 'inst-home',
      diff: {
        upserts: [
          {
            key: 'id:390879727',
            hostname: 'macbook',
            ipv4: '10.126.126.3',
            cost: 'p2p',
            latency_ms: 10 + Math.random() * 6,
            tunnel_proto: 'udp',
          },
        ],
        removed: [],
        online: 3,
        p2p: 2,
        relay: 1,
        unknown: 0,
      },
    });
  }
  return events;
}

export function createMockBridge() {
  const listeners = new Set<(e: AppEvent) => void>();
  let timer: number | undefined;
  /** 内核下载进度订阅者（同一时刻至多一个内核中心页面在听）。 */
  let progressHandler: ((p: KernelProgress) => void) | null = null;
  /** 模拟下载的计时器。 */
  let dlTimer: number | undefined;

  /** 网络档案只活在内存里：刷新页面等于换一台干净的机器。 */
  const mockNetworks = new Map<string, { note: string; cidr: string | null }>();
  /** 服务器节点地址簿（demo 数据：两条常见形态）。 */
  let mockServers: ServerView[] = [
    {
      id: 'srv-demo-1',
      name: '公共节点',
      addr: 'tcp://public.easytier.cn:11010',
      note: '官方公共服务器，免费可用',
      created_at: '2026-12-10T08:00:00Z',
      updated_at: '2026-12-10T08:00:00Z',
    },
    {
      id: 'srv-demo-2',
      name: '家里 NAS 中继',
      addr: 'tcp://nas.example.com:11010',
      note: '千兆宽带，家里场景首选',
      created_at: '2026-12-10T08:05:00Z',
      updated_at: '2026-12-10T08:05:00Z',
    },
  ];
  const sortServers = () =>
    mockServers.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  /** 服务书签（demo：三个最常见的形态）。 */
  let mockServices: ServiceView[] = [
    {
      id: 'svc-demo-1',
      name: '家里 NAS 管理页',
      kind: 'http',
      instance_id: 'inst-home',
      instance_name: 'home-lan',
      instance_running: true,
      host: '10.126.126.5',
      port: 5000,
      username: '',
      note: '群晖 DSM，进虚拟网后浏览器直接开',
      address: '10.126.126.5:5000',
      created_at: '2026-12-10T08:10:00Z',
      updated_at: '2026-12-10T08:10:00Z',
    },
    {
      id: 'svc-demo-2',
      name: '办公室 Windows',
      kind: 'rdp',
      instance_id: 'inst-home',
      instance_name: 'home-lan',
      instance_running: true,
      host: '10.126.126.20',
      port: 3389,
      username: 'ops',
      note: '远程桌面，走 mstsc',
      address: '10.126.126.20:3389',
      created_at: '2026-12-10T08:12:00Z',
      updated_at: '2026-12-10T08:12:00Z',
    },
    {
      id: 'svc-demo-3',
      name: '开发机 SSH',
      kind: 'ssh',
      instance_id: 'inst-game',
      instance_name: 'game-relay',
      instance_running: false,
      host: '10.126.126.31',
      port: 22,
      username: 'dev',
      note: '实例停了要先启动',
      address: '10.126.126.31:22',
      created_at: '2026-12-10T08:14:00Z',
      updated_at: '2026-12-10T08:14:00Z',
    },
  ];
  const sortServices = () =>
    mockServices.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const svcAddress = (host: string, port: number) => (port === 0 ? host : `${host}:${port}`);
  const svcCopyText = (s: ServiceView): string => {
    if (s.kind === 'http') return `http://${s.address}`;
    if (s.kind === 'https') return `https://${s.address}`;
    if (s.kind === 'smb') return `\\\\${s.host}`;
    if (s.kind === 'ssh')
      return `ssh -p ${s.port} ${s.username ? `${s.username}@${s.host}` : s.host}`;
    return s.address;
  };

  /** ACL 规则（demo：两条启用、一条停用）。 */
  let mockAcl: AclRuleView[] = [
    {
      id: 'acl-demo-1',
      name: '允许办公室访问 NAS',
      enabled: true,
      action: 'allow',
      direction: 'in',
      protocol: 'tcp',
      local_port: 5000,
      remote_cidr: '10.126.126.0/24',
      note: '只放行虚拟网内的管理页',
      port_label: 'tcp/5000',
      created_at: '2026-12-10T08:20:00Z',
      updated_at: '2026-12-10T08:20:00Z',
    },
    {
      id: 'acl-demo-2',
      name: '阻止访客访问远程桌面',
      enabled: true,
      action: 'block',
      direction: 'in',
      protocol: 'tcp',
      local_port: 3389,
      remote_cidr: '10.126.126.0/24',
      note: '只允许本机在局域网内用 RDP',
      port_label: 'tcp/3389',
      created_at: '2026-12-10T08:22:00Z',
      updated_at: '2026-12-10T08:22:00Z',
    },
    {
      id: 'acl-demo-3',
      name: '允许出站 SSH（未启用）',
      enabled: false,
      action: 'allow',
      direction: 'out',
      protocol: 'tcp',
      local_port: 22,
      remote_cidr: '10.126.126.0/24',
      note: '',
      port_label: 'tcp/22',
      created_at: '2026-12-10T08:24:00Z',
      updated_at: '2026-12-10T08:24:00Z',
    },
  ];
  const sortAcl = () =>
    mockAcl.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const aclScript = () =>
    mockAcl
      .filter((r) => r.enabled)
      .map(
        (r) =>
          `New-NetFirewallRule -DisplayName 'BinTier ACL ${r.id}' -Direction ${
            r.direction === 'in' ? 'Inbound' : 'Outbound'
          } -Action ${r.action === 'allow' ? 'Allow' : 'Block'} -Protocol ${
            r.protocol === 'any' ? 'Any' : r.protocol.toUpperCase()
          }${r.protocol !== 'any' && r.local_port ? ` -LocalPort ${r.local_port}` : ''} -RemoteAddress ${
            r.remote_cidr
          } -Profile Any -Enabled True`,
      )
      .join('\n');

  /** 本地成员簿（demo：三种角色）。 */
  let mockMembers: MemberView[] = [
    {
      id: 'mem-demo-1',
      name: '我（本机）',
      role: 'owner',
      instance_id: 'inst-home',
      instance_name: 'home-lan',
      note: '这台电脑的主人',
      last_invited_at: null,
      created_at: '2026-12-10T08:30:00Z',
      updated_at: '2026-12-10T08:30:00Z',
    },
    {
      id: 'mem-demo-2',
      name: '小李的笔记本',
      role: 'member',
      instance_id: 'inst-home',
      instance_name: 'home-lan',
      note: '常用成员',
      last_invited_at: '2026-12-10T09:00:00Z',
      created_at: '2026-12-10T08:32:00Z',
      updated_at: '2026-12-10T09:00:00Z',
    },
    {
      id: 'mem-demo-3',
      name: '临时访客',
      role: 'guest',
      instance_id: null,
      instance_name: '',
      note: '默认拒绝，按需放行',
      last_invited_at: null,
      created_at: '2026-12-10T08:34:00Z',
      updated_at: '2026-12-10T08:34:00Z',
    },
  ];
  const sortMembers = () =>
    mockMembers.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  /** 全局设置只活在内存里；DEMO 重启后回到默认值。 */
  let mockSettings: SettingsView = {
    auto_start: false,
    resume_on_launch: true,
    log_retain_days: 14,
    base_dir: '~/.bintier',
    app_version: '2.0.0',
    platform: 'windows',
    default_kernel_version: '2.6.4',
  };

  const ensureTimer = () => {
    if (timer !== undefined) return;
    timer = window.setInterval(() => {
      for (const ev of tickOnce()) {
        for (const fn of listeners) fn(ev);
      }
    }, 1000);
  };

  const call = async <T,>(name: string, args?: Record<string, unknown>): Promise<T> => {
    const id = (args?.instanceId as string | undefined) ?? 'inst-home';
    const found = instances.find((i) => i.id === id);

    switch (name) {
      case 'system_info':
        return {
          app_version: '0.1.0',
          platform: 'windows',
          base_dir: '~/.bintier',
          elevated: false,
          secret_strength: 'os_protected',
          default_kernel_version: '2.6.4',
          recommended_kernel_version: '2.7.1',
          kernel_download_enabled: false,
          instance_count: instances.length,
          running_count: instances.filter((i) => i.status.state === 'running').length,
        } as T;

      case 'listener_defaults':
        return { tcp: 11010, udp: 11010, wg: 0, ws: false } as T;

      case 'list_networks': {
        const groups = new Map<string, { ids: string[]; running: number }>();
        for (const i of instances) {
          const key = (i.network_name ?? '').trim();
          const g = groups.get(key) ?? { ids: [], running: 0 };
          g.ids.push(i.id);
          if (i.status.state === 'running') g.running += 1;
          groups.set(key, g);
        }
        return [...groups.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([key, g]) => {
            const p = mockNetworks.get(key);
            return {
              key,
              name: key || '未命名网络',
              instance_ids: g.ids,
              total: g.ids.length,
              running: g.running,
              note: p?.note ?? '',
              cidr: p?.cidr ?? null,
            };
          }) as unknown as T;
      }

      case 'upsert_network': {
        const input = (args?.input ?? {}) as { name?: string; note?: string; cidr?: string | null };
        const name = (input.name ?? '').trim();
        mockNetworks.set(name, {
          note: (input.note ?? '').trim(),
          cidr: (input.cidr ?? '').trim() || null,
        });
        return call('list_networks', args) as T;
      }

      case 'list_servers':
        return [...mockServers] as unknown as T;

      case 'add_server': {
        const input = (args?.input ?? {}) as { name?: string; addr?: string; note?: string };
        const name = (input.name ?? '').trim();
        const addr = (input.addr ?? '').trim();
        if (!name) throw new Error('B0001: 服务器名不能为空');
        if (!addr.includes('://')) throw new Error('B0001: 地址要写成 tcp://主机:端口');
        if (mockServers.some((s) => s.name === name))
          throw new Error('B0001: 同名服务器已存在');
        const now = new Date().toISOString();
        mockServers.push({
          id: `srv-${Math.random().toString(36).slice(2, 10)}`,
          name,
          addr,
          note: (input.note ?? '').trim(),
          created_at: now,
          updated_at: now,
        });
        sortServers();
        return [...mockServers] as unknown as T;
      }

      case 'update_server': {
        const id = (args?.serverId ?? '') as string;
        const input = (args?.input ?? {}) as { name?: string; addr?: string; note?: string };
        const found = mockServers.find((s) => s.id === id);
        if (!found) throw new Error('B0001: 服务器不存在');
        const name = (input.name ?? '').trim();
        if (mockServers.some((s) => s.id !== id && s.name === name))
          throw new Error('B0001: 同名服务器已存在');
        found.name = name;
        found.addr = (input.addr ?? '').trim();
        found.note = (input.note ?? '').trim();
        found.updated_at = new Date().toISOString();
        sortServers();
        return [...mockServers] as unknown as T;
      }

      case 'remove_server': {
        const id = (args?.serverId ?? '') as string;
        if (!mockServers.some((s) => s.id === id)) throw new Error('B0001: 服务器不存在');
        mockServers = mockServers.filter((s) => s.id !== id);
        return [...mockServers] as unknown as T;
      }

      case 'list_services':
        return [...mockServices] as unknown as T;

      case 'add_service': {
        const input = (args?.input ?? {}) as {
          name?: string;
          kind?: ServiceView['kind'];
          instanceId?: string;
          host?: string;
          port?: number;
          username?: string;
          note?: string;
        };
        const name = (input.name ?? '').trim();
        const host = (input.host ?? '').trim();
        if (!name) throw new Error('B0001: 服务名不能为空');
        if (!host) throw new Error('B0001: 主机不能为空');
        if (mockServices.some((s) => s.name === name)) throw new Error('B0001: 同名服务已存在');
        const now = new Date().toISOString();
        const port = Number(input.port ?? 0);
        const inst = instances.find((i) => i.id === input.instanceId);
        mockServices.push({
          id: `svc-${Math.random().toString(36).slice(2, 10)}`,
          name,
          kind: input.kind ?? 'http',
          instance_id: input.instanceId ?? '',
          instance_name: inst?.name ?? '',
          instance_running: inst?.status.state === 'running',
          host,
          port,
          username: (input.username ?? '').trim(),
          note: (input.note ?? '').trim(),
          address: svcAddress(host, port),
          created_at: now,
          updated_at: now,
        });
        sortServices();
        return [...mockServices] as unknown as T;
      }

      case 'update_service': {
        const id = (args?.serviceId ?? '') as string;
        const input = (args?.input ?? {}) as {
          name?: string;
          kind?: ServiceView['kind'];
          instanceId?: string;
          host?: string;
          port?: number;
          username?: string;
          note?: string;
        };
        const found = mockServices.find((s) => s.id === id);
        if (!found) throw new Error('B0001: 服务不存在');
        const name = (input.name ?? '').trim();
        if (mockServices.some((s) => s.id !== id && s.name === name))
          throw new Error('B0001: 同名服务已存在');
        const inst = instances.find((i) => i.id === input.instanceId);
        found.name = name;
        found.kind = input.kind ?? found.kind;
        found.instance_id = input.instanceId ?? found.instance_id;
        found.instance_name = inst?.name ?? '';
        found.instance_running = inst?.status.state === 'running';
        found.host = (input.host ?? '').trim();
        found.port = Number(input.port ?? 0);
        found.username = (input.username ?? '').trim();
        found.note = (input.note ?? '').trim();
        found.address = svcAddress(found.host, found.port);
        found.updated_at = new Date().toISOString();
        sortServices();
        return [...mockServices] as unknown as T;
      }

      case 'remove_service': {
        const id = (args?.serviceId ?? '') as string;
        if (!mockServices.some((s) => s.id === id)) throw new Error('B0001: 服务不存在');
        mockServices = mockServices.filter((s) => s.id !== id);
        return [...mockServices] as unknown as T;
      }

      case 'open_service': {
        const id = (args?.serviceId ?? '') as string;
        const s = mockServices.find((x) => x.id === id);
        if (!s) throw new Error('B0001: 服务不存在');
        return `DEMO：不会真的打开 ${s.address}` as unknown as T;
      }

      case 'service_copy_text': {
        const id = (args?.serviceId ?? '') as string;
        const s = mockServices.find((x) => x.id === id);
        if (!s) throw new Error('B0001: 服务不存在');
        return svcCopyText(s) as unknown as T;
      }

      case 'list_acl_rules':
        return [...mockAcl] as unknown as T;

      case 'upsert_acl_rule': {
        const id = (args?.ruleId ?? undefined) as string | undefined;
        const input = (args?.input ?? {}) as {
          name?: string;
          enabled?: boolean;
          action?: AclRuleView['action'];
          direction?: AclRuleView['direction'];
          protocol?: AclRuleView['protocol'];
          localPort?: number | null;
          remoteCidr?: string;
          note?: string;
        };
        const name = (input.name ?? '').trim();
        if (!name) throw new Error('B1005: 规则名不能为空');
        if (mockAcl.some((r) => r.id !== id && r.name === name))
          throw new Error('B1005: 同名规则已存在');
        const found = id ? mockAcl.find((r) => r.id === id) : undefined;
        if (id && !found) throw new Error('B1005: 规则不存在');
        const protocol = input.protocol ?? 'tcp';
        const localPort = protocol === 'any' ? null : (input.localPort ?? null);
        const portLabel =
          protocol === 'any' ? 'any' : `${protocol}/${localPort ?? '*'}`;
        const now = new Date().toISOString();
        if (found) {
          found.name = name;
          found.enabled = input.enabled ?? found.enabled;
          found.action = input.action ?? found.action;
          found.direction = input.direction ?? found.direction;
          found.protocol = protocol;
          found.local_port = localPort;
          found.remote_cidr = (input.remoteCidr ?? found.remote_cidr).trim();
          found.note = (input.note ?? '').trim();
          found.port_label = portLabel;
          found.updated_at = now;
        } else {
          mockAcl.push({
            id: `acl-${Math.random().toString(36).slice(2, 10)}`,
            name,
            enabled: input.enabled ?? true,
            action: input.action ?? 'allow',
            direction: input.direction ?? 'in',
            protocol,
            local_port: localPort,
            remote_cidr: (input.remoteCidr ?? '').trim(),
            note: (input.note ?? '').trim(),
            port_label: portLabel,
            created_at: now,
            updated_at: now,
          });
        }
        sortAcl();
        return [...mockAcl] as unknown as T;
      }

      case 'remove_acl_rule': {
        const id = (args?.ruleId ?? '') as string;
        if (!mockAcl.some((r) => r.id === id)) throw new Error('B1005: 规则不存在');
        mockAcl = mockAcl.filter((r) => r.id !== id);
        return [...mockAcl] as unknown as T;
      }

      case 'preview_acl':
        return aclScript() as unknown as T;

      case 'apply_acl':
        return {
          applied: mockAcl.filter((r) => r.enabled).length,
          script: aclScript(),
        } as unknown as T;

      case 'list_members':
        return [...mockMembers] as unknown as T;

      case 'upsert_member': {
        const id = (args?.memberId ?? undefined) as string | undefined;
        const input = (args?.input ?? {}) as {
          name?: string;
          role?: MemberView['role'];
          instanceId?: string | null;
          note?: string;
        };
        const name = (input.name ?? '').trim();
        if (!name) throw new Error('B1005: 成员名不能为空');
        if (mockMembers.some((m) => m.id !== id && m.name === name))
          throw new Error('B1005: 同名成员已存在');
        const found = id ? mockMembers.find((m) => m.id === id) : undefined;
        if (id && !found) throw new Error('B1005: 成员不存在');
        const inst = instances.find((i) => i.id === input.instanceId);
        const now = new Date().toISOString();
        if (found) {
          found.name = name;
          found.role = input.role ?? found.role;
          found.instance_id = input.instanceId ?? null;
          found.instance_name = inst?.name ?? '';
          found.note = (input.note ?? '').trim();
          found.updated_at = now;
        } else {
          mockMembers.push({
            id: `mem-${Math.random().toString(36).slice(2, 10)}`,
            name,
            role: input.role ?? 'member',
            instance_id: input.instanceId ?? null,
            instance_name: inst?.name ?? '',
            note: (input.note ?? '').trim(),
            last_invited_at: null,
            created_at: now,
            updated_at: now,
          });
        }
        sortMembers();
        return [...mockMembers] as unknown as T;
      }

      case 'remove_member': {
        const id = (args?.memberId ?? '') as string;
        if (!mockMembers.some((m) => m.id === id)) throw new Error('B1005: 成员不存在');
        mockMembers = mockMembers.filter((m) => m.id !== id);
        return [...mockMembers] as unknown as T;
      }

      case 'invite_member': {
        const id = (args?.memberId ?? '') as string;
        const instanceId = (args?.instanceId ?? '') as string;
        const includeSecret = Boolean(args?.includeSecret);
        const m = mockMembers.find((x) => x.id === id);
        if (!m) throw new Error('B1005: 成员不存在');
        m.instance_id = instanceId;
        m.instance_name = instances.find((i) => i.id === instanceId)?.name ?? '';
        m.last_invited_at = new Date().toISOString();
        return {
          link: `bin://demo-invite-${m.id}`,
          includes_secret: includeSecret,
          members: [...mockMembers],
        } as unknown as T;
      }

      case 'export_diagnostics':
        return {
          path: '~/.bintier/diagnostics/bintier-diag-demo.zip',
          files: 14,
          bytes: 48213,
        } as unknown as T;

      case 'open_diagnostics_dir':
        return null as unknown as T;

      case 'open_logs_dir':
        return null as unknown as T;

      case 'open_releases_page':
        return null as unknown as T;

      case 'purge_events':
        return { removed: 0, kept: 0 } as T;

      case 'get_settings':
        // 默认内核跟着内核列表走，避免设置页和内核页各说一套。
        return {
          ...mockSettings,
          default_kernel_version: kernels.find((k) => k.is_default)?.version ?? '2.6.4',
        } as T;

      case 'update_settings': {
        const input = (args?.input ?? {}) as {
          autoStart?: boolean;
          resumeOnLaunch?: boolean;
          logRetainDays?: number;
        };
        if (input.autoStart !== undefined) mockSettings.auto_start = input.autoStart;
        if (input.resumeOnLaunch !== undefined)
          mockSettings.resume_on_launch = input.resumeOnLaunch;
        if (input.logRetainDays !== undefined)
          mockSettings.log_retain_days = Math.max(1, input.logRetainDays);
        return call('get_settings', args) as T;
      }

      case 'share_instance': {
        if (!found) throw { code: 'B1004', message: '找不到该实例' };
        const includeSecret = Boolean(args?.includeSecret);
        return {
          link: encodeShare(found, includeSecret ? 'demo-network-secret' : undefined),
          includes_secret: includeSecret && found.has_secret,
        } as T;
      }

      case 'dashboard_summary': {
        const last = ring[ring.length - 1];
        const prev = ring[ring.length - 2] ?? last;
        const dt = Math.max(1, last.at_ms - prev.at_ms) / 1000;
        const rows = instances.map((i) => {
          const running = i.status.state === 'running';
          return {
            id: i.id,
            name: i.name,
            kind: i.kind,
            state: i.status.state,
            state_label: i.state_label,
            health: i.health,
            health_label: i.health_label,
            network_name: i.network_name,
            ipv4: i.ipv4,
            online: running ? topology.diff.online : 0,
            p2p: running ? topology.diff.p2p : 0,
            relay: running ? topology.diff.relay : 0,
            unknown: running ? topology.diff.unknown : 0,
            rate: running
              ? {
                  tx_bps: Math.round((last.tx_bytes - prev.tx_bytes) / dt),
                  rx_bps: Math.round((last.rx_bytes - prev.rx_bytes) / dt),
                }
              : { tx_bps: 0, rx_bps: 0 },
            avg_latency_ms: running ? 18.4 : undefined,
            traffic_source: running ? 'stats' : 'none',
            since: i.status.since,
            restart_count: i.status.restart_count,
            fault: i.status.fault,
            conflict_count: 0,
            stale_ms: 0,
            has_data: running,
          };
        });
        const sum = (pick: (r: (typeof rows)[number]) => number) =>
          rows.reduce((acc, r) => acc + pick(r), 0);
        return {
          generated_at_ms: Date.now(),
          instances: rows,
          totals: {
            instances: rows.length,
            running: rows.filter((r) => r.state === 'running').length,
            idle: rows.filter((r) => r.state !== 'running').length,
            faulted: rows.filter((r) => r.fault).length,
            degraded: rows.filter((r) => r.health === 'degraded').length,
            online: sum((r) => r.online),
            p2p: sum((r) => r.p2p),
            relay: sum((r) => r.relay),
            unknown: sum((r) => r.unknown),
            tx_bps: sum((r) => r.rate.tx_bps),
            rx_bps: sum((r) => r.rate.rx_bps),
            avg_latency_ms: 18.4,
            estimated: 0,
            conflicts: 0,
          },
          sampling: { sampled: 0, cached: rows.length, failed: 0, skipped: 0, fast: Boolean(args?.fast) },
          orphan_events: 0,
          recent: rows.slice(0, 6).map((r, i) => ({
            at_ms: Date.now() - i * 37_000,
            level: r.fault ? 'warn' : 'info',
            kind: 'lifecycle',
            instance_id: r.id,
            instance_name: r.name,
            text: r.fault
              ? `${r.state_label}：${r.fault === 'port_conflict' ? '监听端口被占用' : '需要处理'}`
              : r.state === 'running'
                ? `已启动 · ${r.ipv4 ?? '仅中转'}`
                : '已停止',
          })),
        } as unknown as T;
      }

      case 'list_instances':
        return instances.map((i) => ({ ...i })) as unknown as T;

      case 'get_instance':
        if (!found) throw { code: 'B1004', message: `实例 ${id} 不存在` };
        return { ...found } as unknown as T;

      case 'preflight_instance':
        return { id, ok: true, issues: [] } as unknown as T;

      case 'create_instance': {
        const input = (args?.input ?? {}) as Record<string, unknown>;
        const name = String(input.name ?? 'new-instance');
        const created = instance({
          id: `inst-${Date.now()}`,
          name,
          network_name: String(input.networkName ?? name),
          kind: (input.kind as 'tun' | 'relay' | 'proxy') ?? 'tun',
          ipv4: (input.ipv4 as string | undefined) ?? '10.126.126.20',
          dhcp: Boolean(input.dhcp),
          socks5_port: (input.socks5Port as number | undefined) ?? undefined,
          peers: ((input.peers as string[] | undefined) ?? []).map((uri) => ({ uri })),
          advanced: input.advanced as never,
          status: {
            id: `inst-${Date.now()}`,
            kernel_version: '2.6.4',
            state: 'created',
            rpc_unreachable: false,
            rpc_port: 0,
            since: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
            restart_count: 0,
          },
          state_label: '已创建',
          health: 'down',
          health_label: '未运行',
          running: undefined,
        });
        instances.push(created);
        return { ...created } as unknown as T;
      }

      case 'update_instance': {
        if (!found) throw { code: 'B1004', message: `实例 ${id} 不存在` };
        const patch = (args?.patch ?? {}) as Record<string, unknown>;
        if (typeof patch.name === 'string') found.name = patch.name;
        if (typeof patch.networkName === 'string') found.network_name = patch.networkName;
        if (patch.kind === 'tun' || patch.kind === 'relay' || patch.kind === 'proxy')
          found.kind = patch.kind;
        if (typeof patch.socks5Port === 'number')
          found.socks5_port = patch.socks5Port > 0 ? patch.socks5Port : undefined;
        if (typeof patch.ipv4 === 'string') found.ipv4 = patch.ipv4 || undefined;
        if (typeof patch.dhcp === 'boolean') found.dhcp = patch.dhcp;
        if (Array.isArray(patch.peers))
          found.peers = (patch.peers as string[]).map((uri) => ({ uri }));
        // advanced 整体替换，语义和后端 update_instance 一致
        if (patch.advanced) found.advanced = patch.advanced as never;
        return { ...found } as unknown as T;
      }

      case 'remove_instance': {
        const i = instances.findIndex((x) => x.id === id);
        if (i < 0) throw { code: 'B1004', message: `实例 ${id} 不存在` };
        instances.splice(i, 1);
        return null as T;
      }

      case 'start_instance':
      case 'stop_instance':
      case 'restart_instance': {
        if (!found) throw { code: 'B1004', message: `实例 ${id} 不存在` };
        const running = name !== 'stop_instance';
        found.status = { ...found.status, state: running ? 'running' : 'stopped' };
        found.state_label = running ? '运行中' : '已停止';
        found.health = running ? 'healthy' : 'down';
        found.health_label = running ? '健康' : '未运行';
        return { ...found } as unknown as T;
      }

      case 'instance_metrics': {
        const samples = ring.slice(-300);
        const last = samples[samples.length - 1];
        const prev = samples[samples.length - 2] ?? last;
        return {
          id,
          capacity: 300,
          samples,
          rate: {
            tx_bps: Math.max(0, last.tx_bytes - prev.tx_bytes),
            rx_bps: Math.max(0, last.rx_bytes - prev.rx_bytes),
          },
          avg_latency_ms: 18.4,
        } as unknown as T;
      }

      case 'instance_detail': {
        const running = found?.status.state === 'running';
        if (!running) {
          return {
            metrics: {
              id,
              capacity: 300,
              samples: [],
              rate: { tx_bps: 0, rx_bps: 0 },
              avg_latency_ms: undefined,
              traffic_source: 'none',
            },
            topology: {
              id,
              diff: { upserts: [], removed: [], online: 0, p2p: 0, relay: 0, unknown: 0 },
              peers: [],
            },
            node: null,
          } as unknown as T;
        }
        const samples = ring.slice(-300);
        const last = samples[samples.length - 1];
        const prev = samples[samples.length - 2] ?? last;
        return {
          metrics: {
            id,
            capacity: 300,
            samples,
            rate: {
              tx_bps: Math.max(0, last.tx_bytes - prev.tx_bytes),
              rx_bps: Math.max(0, last.rx_bytes - prev.rx_bytes),
            },
            avg_latency_ms: 18.4,
            traffic_source: 'stats',
          },
          topology: { ...topology, id },
          node: { ...node },
        } as unknown as T;
      }

      case 'instance_topology':
        return { ...topology, id } as unknown as T;

      case 'instance_node':
        return { ...node } as unknown as T;

      case 'instance_routes':
        return routes.map((r) => ({ ...r })) as unknown as T;

      case 'instance_log':
        return {
          path: `~/.bintier/instances/${id}/logs/core.log`,
          lines: logs,
          truncated: false,
        } as unknown as T;

      case 'list_kernels':
        return kernels.map((k) => ({ ...k })) as unknown as T;

      case 'import_kernel': {
        const input = (args?.input ?? {}) as Record<string, unknown>;
        const version = String(input.version ?? '0.0.0');
        const k = {
          version,
          channel: 'local',
          origin: 'local',
          os: 'windows',
          arch: 'x86_64',
          installed_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
          is_stable: false,
          modified: false,
          capability_count: 0,
          capabilities: [],
          limits: [],
          core_path: String(input.corePath ?? ''),
          cli_path: String(input.cliPath ?? ''),
        } as KernelView;
        const i = kernels.findIndex((x) => x.version === version);
        if (i >= 0) kernels[i] = k;
        else kernels.push(k);
        return { ...k } as unknown as T;
      }

      case 'verify_kernel': {
        const version = String(args?.version ?? '');
        return {
          version,
          ok: true,
          core_ok: true,
          cli_ok: true,
          expected_core: '',
          actual_core: '',
          expected_cli: '',
          actual_cli: '',
        } as unknown as T;
      }

      case 'probe_kernel': {
        const version = String(args?.version ?? '2.6.4');
        const foundK = kernels.find((k) => k.version === version) ?? kernels[0];
        if (!foundK) throw { code: 'B1004', message: `内核 ${version} 不存在` };
        return { ...foundK } as unknown as T;
      }

      case 'list_remote_kernels': {
        // 浏览器 DEMO：固定两条，installed 按本地列表实时算。
        const mk = (version: string, channel: string, size: number, days: number) => ({
          version,
          channel,
          tag: `v${version}`,
          published_at: isoAgo(1000 * 60 * 60 * 24 * days),
          asset_name: `easytier-windows-x86_64-v${version}.zip`,
          asset_size: size,
          download_url: `https://github.com/EasyTier/EasyTier/releases/download/v${version}/easytier-windows-x86_64-v${version}.zip`,
          html_url: `https://github.com/EasyTier/EasyTier/releases/tag/v${version}`,
          installed: kernels.some((k) => k.version === version),
        });
        return [
          mk('2.7.1', 'prerelease', 33_128_448, 24),
          mk('2.6.4', 'stable', 32_657_720, 212),
        ] as unknown as T;
      }

      case 'download_kernel': {
        const input = (args?.input ?? {}) as Record<string, unknown>;
        const version = String(input.version ?? '');
        const known = ['2.7.1', '2.6.4'];
        if (!known.includes(version)) {
          throw { code: 'E1001', message: `版本 ${version} 不在远端目录里` };
        }
        const k = {
          version,
          channel: version === '2.7.1' ? 'prerelease' : 'stable',
          origin: 'downloaded',
          os: 'windows',
          arch: 'x86_64',
          installed_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
          is_stable: version !== '2.7.1',
          modified: false,
          capability_count: 80,
          capabilities: ['rpc-portal-whitelist', 'disable-env-parsing'],
          limits: ['no-checksum-vs-upstream'],
          core_path: `~/.bintier/kernels/easytier-${version}/core.exe`,
          cli_path: `~/.bintier/kernels/easytier-${version}/cli.exe`,
          used_by: [],
          is_default: false,
        } as KernelView;
        const i = kernels.findIndex((x) => x.version === version);
        if (i >= 0) kernels[i] = k;
        else kernels.push(k);
        // DEMO：模拟 33MB 下载在 ~2.5 秒内跑完，进度条有东西可看。
        if (dlTimer !== undefined) window.clearInterval(dlTimer);
        const total = 33_128_448;
        let dl = 0;
        dlTimer = window.setInterval(() => {
          dl += total / 14;
          if (dl >= total) {
            window.clearInterval(dlTimer);
            dlTimer = undefined;
            progressHandler?.({ stage: '解压中…', downloaded: total, total, percent: 100 });
            window.setTimeout(
              () => progressHandler?.({ stage: '导入中…', downloaded: total, total, percent: 100 }),
              350,
            );
            return;
          }
          progressHandler?.({
            stage: '下载中…',
            downloaded: Math.floor(dl),
            total,
            percent: (dl / total) * 100,
          });
        }, 180);
        return { ...k } as unknown as T;
      }

      case 'set_default_kernel': {
        const version = String(args?.version ?? '');
        if (!kernels.some((x) => x.version === version)) {
          throw { code: 'E1001', message: `内核 ${version} 未安装` };
        }
        for (const k of kernels) k.is_default = k.version === version;
        return { default_kernel_version: version } as unknown as T;
      }

      case 'uninstall_kernel': {
        const version = String(args?.version ?? '');
        const k = kernels.find((x) => x.version === version);
        if (!k) throw { code: 'E1001', message: `内核 ${version} 未安装` };
        if (k.origin === 'bundled') {
          throw { code: 'E3001', message: '随包内核不可卸载' };
        }
        if (k.is_default) {
          throw { code: 'E3001', message: `内核 ${version} 是默认内核，先切换默认` };
        }
        if ((k.used_by?.length ?? 0) > 0) {
          throw { code: 'E3001', message: `被实例占用：${k.used_by!.join('、')}` };
        }
        kernels.splice(kernels.indexOf(k), 1);
        return [...kernels] as unknown as T;
      }

      case 'restart_elevated':
      // 浏览器 DEMO 无 UAC：假装成功并标记已提权。
      case 'hide_main_window':
      case 'quit_and_stop_all':
        // 浏览器没有托盘/关窗流程，这两个命令只会在误调用时到达，安全返回。
        return null as unknown as T;

      default:
        throw { code: 'B1006', message: `未知命令 ${name}` };
    }
  };

  return {
    demo: true,
    call,
    listen: async (handler: (e: AppEvent) => void) => {
      listeners.add(handler);
      ensureTimer();
      return () => {
        listeners.delete(handler);
        if (listeners.size === 0 && timer !== undefined) {
          window.clearInterval(timer);
          timer = undefined;
        }
      };
    },
    onCloseAsk: async () => () => {
      /* 浏览器没有关窗流程，事件永远不会发。 */
    },
    onKernelProgress: async (handler: (p: KernelProgress) => void) => {
      progressHandler = handler;
      return () => {
        if (progressHandler === handler) progressHandler = null;
      };
    },
  };
}
