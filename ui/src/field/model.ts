import { costKind, type DashboardInstance, type InstanceDetailView, type NetworkView, type PeerSnapshot } from '../types';
import { formatBps, formatMs } from '../format';

export type FieldStatus = 'online' | 'warning' | 'offline' | 'fault';
export type FieldKind = 'peer' | 'local';
export type FieldDeviceType =
  | 'router'
  | 'server'
  | 'laptop'
  | 'desktop'
  | 'phone'
  | 'tablet'
  | 'tv'
  | 'printer';

export interface FieldDevice {
  id: string;
  kind: FieldKind;
  name: string;
  type: FieldDeviceType;
  status: FieldStatus;
  statusLabel: string;
  ip?: string;
  latencyMs?: number;
  path: string;
  proto?: string;
  role?: string;
  peerKey?: string;
  instanceId?: string;
  x: number;
  y: number;
}

export interface FieldHub {
  name: string;
  status: string;
  connected: boolean;
  ip: string;
  latency: string;
  proto: string;
  onlineCount: number;
  deviceCount: number;
  down: string;
  downUnit: string;
  up: string;
  upUnit: string;
  instanceCount: number;
  runningCount: number;
  actionLabel: string;
}

export const TYPE_META: Record<FieldDeviceType, { tint: string; color: string }> = {
  router: { tint: 'var(--f3-tint-teal)', color: 'var(--f3-teal)' },
  server: { tint: 'var(--f3-tint-teal)', color: 'var(--f3-teal)' },
  laptop: { tint: 'var(--f3-tint-blue)', color: 'var(--f3-info)' },
  desktop: { tint: 'var(--f3-tint-blue)', color: 'var(--f3-info)' },
  phone: { tint: 'var(--f3-tint-coral)', color: 'var(--f3-accent-text)' },
  tablet: { tint: 'var(--f3-tint-coral)', color: 'var(--f3-accent-text)' },
  tv: { tint: 'var(--f3-tint-amber)', color: 'var(--f3-warning)' },
  printer: { tint: 'var(--f3-tint-amber)', color: 'var(--f3-warning)' },
};

export const STATUS_META: Record<FieldStatus, { label: string; color: string }> = {
  online: { label: '在线', color: 'var(--f3-teal)' },
  warning: { label: '注意', color: 'var(--f3-warning-fill)' },
  offline: { label: '离线', color: 'var(--f3-text-3)' },
  fault: { label: '故障', color: 'var(--f3-danger)' },
};

const TYPE_HINTS: [RegExp, FieldDeviceType][] = [
  [/router|gateway|网关|路由/i, 'router'],
  [/nas|server|relay|aws|cloud|云|中继/i, 'server'],
  [/macbook|laptop|book|笔记本/i, 'laptop'],
  [/phone|iphone|android|mobile|手机/i, 'phone'],
  [/ipad|tablet|pad|平板/i, 'tablet'],
  [/tv|television|电视/i, 'tv'],
  [/print|打印/i, 'printer'],
  [/desktop|pc|work|工作/i, 'desktop'],
];

export function typeForName(name: string, kind?: string): FieldDeviceType {
  const hit = TYPE_HINTS.find(([pattern]) => pattern.test(name));
  if (hit) return hit[1];
  if (kind === 'proxy') return 'server';
  if (kind === 'relay') return 'router';
  return 'desktop';
}

export function statusForPeer(peer: PeerSnapshot): FieldStatus {
  const cost = costKind(peer.cost);
  if (cost === 'unknown') return 'warning';
  if (peer.latency_ms != null && peer.latency_ms > 80) return 'warning';
  return 'online';
}

export function statusForInstance(instance: DashboardInstance): FieldStatus {
  if (instance.state === 'running') return 'online';
  if (instance.state === 'starting' || instance.state === 'stopping') return 'warning';
  if (instance.state === 'faulted') return 'fault';
  return 'offline';
}

function peerPath(peer: PeerSnapshot): string {
  const cost = costKind(peer.cost);
  if (cost === 'p2p') return '直连';
  if (cost === 'relay') return '中转';
  if (cost === 'local') return '本机';
  return '路径未知';
}

function peerStatusLabel(peer: PeerSnapshot): string {
  const cost = costKind(peer.cost);
  if (cost === 'unknown') return '路径未知';
  if (peer.latency_ms != null && peer.latency_ms > 80) return '高延迟';
  return '在线';
}

export function deviceFromPeer(peer: PeerSnapshot): FieldDevice {
  const name = peer.hostname?.trim() || peer.ipv4 || peer.key.replace(/^id:/, '');
  const status = statusForPeer(peer);
  return {
    id: `peer:${peer.key}`,
    kind: 'peer',
    name,
    type: typeForName(name, peer.role),
    status,
    statusLabel: peerStatusLabel(peer),
    ip: peer.ipv4,
    latencyMs: peer.latency_ms,
    path: peerPath(peer),
    proto: peer.tunnel_proto,
    role: peer.role,
    peerKey: peer.key,
    x: 50,
    y: 12,
  };
}

export function deviceFromInstance(instance: DashboardInstance): FieldDevice {
  const status = statusForInstance(instance);
  return {
    id: `local:${instance.id}`,
    kind: 'local',
    name: instance.name,
    type: typeForName(instance.name, instance.kind),
    status,
    statusLabel: instance.state === 'running' ? '本机在线' : instance.state_label,
    ip: instance.ipv4,
    latencyMs: instance.avg_latency_ms,
    path: '本机',
    proto: instance.kind === 'proxy' ? 'SOCKS5' : '本机',
    instanceId: instance.id,
    x: 50,
    y: 12,
  };
}

export function layoutFor(count: number): { x: number; y: number }[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 50, y: 12.5 }];
  if (count === 2) return [
    { x: 20, y: 34 },
    { x: 80, y: 34 },
  ];
  if (count === 3) return [
    { x: 50, y: 12.5 },
    { x: 20, y: 66 },
    { x: 80, y: 66 },
  ];
  if (count === 4) return [
    { x: 22, y: 26 },
    { x: 78, y: 26 },
    { x: 22, y: 68 },
    { x: 78, y: 68 },
  ];
  if (count === 5) return [
    { x: 50, y: 12.5 },
    { x: 18, y: 30 },
    { x: 82, y: 30 },
    { x: 22, y: 68 },
    { x: 78, y: 68 },
  ];
  if (count === 6) return [
    { x: 18, y: 28 },
    { x: 82, y: 28 },
    { x: 14, y: 60 },
    { x: 86, y: 60 },
    { x: 30, y: 82 },
    { x: 70, y: 82 },
  ];
  return [
    { x: 50, y: 12.5 },
    { x: 20, y: 29 },
    { x: 80, y: 29 },
    { x: 88, y: 47 },
    { x: 84, y: 64 },
    { x: 18, y: 67 },
    { x: 50, y: 79 },
  ];
}

export function placeDevices(devices: FieldDevice[], max: number): FieldDevice[] {
  const positions = layoutFor(Math.min(devices.length, max));
  return devices.slice(0, max).map((device, index) => ({
    ...device,
    x: positions[index]?.x ?? 50,
    y: positions[index]?.y ?? 50,
  }));
}

export function buildDevices(
  detail: InstanceDetailView | null,
  currentInstances: DashboardInstance[],
  primaryId: string | null,
): FieldDevice[] {
  const peers = (detail?.topology.peers ?? []).map(deviceFromPeer);
  const local = currentInstances
    .filter((instance) => instance.id !== primaryId)
    .map(deviceFromInstance);
  const priority: Record<FieldStatus, number> = {
    warning: 0,
    fault: 1,
    online: 2,
    offline: 3,
  };
  return [...peers, ...local].sort((a, b) => {
    const byStatus = priority[a.status] - priority[b.status];
    if (byStatus !== 0) return byStatus;
    return a.name.localeCompare(b.name);
  });
}

export function pickDefaultNetwork(networks: NetworkView[]): string | null {
  if (networks.length === 0) return null;
  const sorted = networks.slice().sort((a, b) => {
    if (b.running !== a.running) return b.running - a.running;
    if (b.total !== a.total) return b.total - a.total;
    return a.name.localeCompare(b.name);
  });
  return sorted[0]?.key ?? null;
}

function rateParts(bps: number): { value: string; unit: string } {
  const text = formatBps(bps);
  const [value, unit] = text.split(' ');
  return { value: value ?? '0', unit: unit ?? 'B/s' };
}

function protocolFromNode(detail: InstanceDetailView | null): string {
  const listeners = detail?.node?.listeners ?? [];
  if (listeners.some((item) => item.startsWith('udp://'))) return 'UDP';
  if (listeners.some((item) => item.startsWith('tcp://'))) return 'TCP';
  return '—';
}

export function buildHub(
  network: NetworkView | null,
  currentInstances: DashboardInstance[],
  devices: FieldDevice[],
  detail: InstanceDetailView | null,
  primary: DashboardInstance | null,
): FieldHub {
  const running = currentInstances.filter((instance) => instance.state === 'running');
  const onlineCount = devices.filter(
    (device) => device.status === 'online' || device.status === 'warning',
  ).length;
  const down = rateParts(currentInstances.reduce((sum, instance) => sum + instance.rate.rx_bps, 0));
  const up = rateParts(currentInstances.reduce((sum, instance) => sum + instance.rate.tx_bps, 0));
  const latencies = running
    .map((instance) => instance.avg_latency_ms)
    .filter((value): value is number => value !== undefined && Number.isFinite(value));
  const latencyValue =
    detail?.metrics.avg_latency_ms ??
    (latencies.length
      ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length
      : undefined);
  const connected = running.length > 0;
  const status = !network
    ? '还没有网络'
    : connected
      ? `已连接 · ${onlineCount} 台设备在线`
      : currentInstances.length > 0
        ? `未连接 · ${currentInstances.length} 个实例待启动`
        : '当前网络还没有实例';

  return {
    name: network?.name ?? '选择网络',
    status,
    connected,
    ip: detail?.node?.ipv4 ?? primary?.ipv4 ?? network?.cidr ?? '—',
    latency: formatMs(latencyValue),
    proto: protocolFromNode(detail),
    onlineCount,
    deviceCount: devices.length,
    down: down.value,
    downUnit: down.unit,
    up: up.value,
    upUnit: up.unit,
    instanceCount: currentInstances.length,
    runningCount: running.length,
    actionLabel: !primary ? '去旧版创建' : connected ? '添加设备' : '连接网络',
  };
}

export function sparklinePoints(
  detail: InstanceDetailView | null,
  key: 'tx' | 'rx',
  width = 300,
  height = 64,
): string {
  const samples = detail?.metrics.samples ?? [];
  if (samples.length < 2) return '';
  const values = samples.map((sample) => (key === 'tx' ? sample.tx_bytes : sample.rx_bytes));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 8) - 4;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export function costLabel(peer: PeerSnapshot | undefined): string {
  if (!peer) return '—';
  const cost = costKind(peer.cost);
  if (cost === 'p2p') return 'P2P 直连';
  if (cost === 'relay') return '中继';
  if (cost === 'local') return '本机';
  return '未知';
}