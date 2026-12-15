import { describe, expect, it } from 'vitest';

import type {
  DashboardInstance,
  InstanceDetailView,
  NetworkView,
  PeerSnapshot,
} from '../types';
import {
  buildDevices,
  buildHub,
  costLabel,
  deviceFromInstance,
  deviceFromPeer,
  layoutFor,
  placeDevices,
  pickDefaultNetwork,
  sparklinePoints,
  statusForInstance,
  statusForPeer,
  typeForName,
} from './model';

function instance(overrides: Partial<DashboardInstance> = {}): DashboardInstance {
  return {
    id: 'instance-1',
    name: 'home-lan',
    kind: 'tun',
    state: 'running',
    state_label: '运行中',
    health: 'healthy',
    health_label: '正常',
    network_name: 'home-lan',
    ipv4: '10.144.144.2',
    online: 1,
    p2p: 1,
    relay: 0,
    unknown: 0,
    rate: { tx_bps: 2048, rx_bps: 1024 },
    avg_latency_ms: 24,
    traffic_source: 'stats',
    since: '2026-12-15T00:00:00Z',
    restart_count: 0,
    conflict_count: 0,
    stale_ms: 0,
    has_data: true,
    ...overrides,
  };
}

function peer(overrides: Partial<PeerSnapshot> = {}): PeerSnapshot {
  return {
    key: 'id:peer-a',
    hostname: 'laptop-a',
    ipv4: '10.144.144.3',
    cost: 'p2p',
    latency_ms: 18,
    tunnel_proto: 'udp',
    role: 'user',
    ...overrides,
  };
}

function network(overrides: Partial<NetworkView> = {}): NetworkView {
  return {
    key: 'home-lan',
    name: 'home-lan',
    instance_ids: ['instance-1'],
    total: 1,
    running: 1,
    note: '',
    cidr: '10.144.144.0/24',
    ...overrides,
  };
}

describe('设备映射', () => {
  it('优先按名称识别设备类型，否则按模式兜底', () => {
    expect(typeForName('Living Room TV')).toBe('tv');
    expect(typeForName('Library NAS')).toBe('server');
    expect(typeForName('unknown', 'proxy')).toBe('server');
    expect(typeForName('unknown', 'relay')).toBe('router');
    expect(typeForName('unknown')).toBe('desktop');
  });

  it('把未知路径和高延迟标记为注意，其余在线', () => {
    expect(statusForPeer(peer({ cost: { unknown: 'weird' } }))).toBe('warning');
    expect(statusForPeer(peer({ cost: 'p2p', latency_ms: 81 }))).toBe('warning');
    expect(statusForPeer(peer({ cost: 'p2p', latency_ms: 80 }))).toBe('online');
    expect(statusForPeer(peer({ cost: 'relay', latency_ms: undefined }))).toBe('online');
  });

  it('将实例状态映射为现场状态', () => {
    expect(statusForInstance(instance({ state: 'running' }))).toBe('online');
    expect(statusForInstance(instance({ state: 'starting' }))).toBe('warning');
    expect(statusForInstance(instance({ state: 'stopping' }))).toBe('warning');
    expect(statusForInstance(instance({ state: 'faulted' }))).toBe('fault');
    expect(statusForInstance(instance({ state: 'created' }))).toBe('offline');
    expect(statusForInstance(instance({ state: 'stopped' }))).toBe('offline');
  });

  it('对端名称依次回退到 hostname、IPv4 和去掉 id: 的 key', () => {
    expect(deviceFromPeer(peer({ hostname: '  laptop  ' })).name).toBe('laptop');
    expect(deviceFromPeer(peer({ hostname: '  ', ipv4: '10.0.0.8' })).name).toBe('10.0.0.8');
    expect(deviceFromPeer(peer({ hostname: undefined, ipv4: undefined })).name).toBe('peer-a');
  });

  it('对端展示路径与标签跟随 RouteCost', () => {
    expect(deviceFromPeer(peer({ cost: 'p2p' }))).toMatchObject({
      path: '直连',
      statusLabel: '在线',
    });
    expect(deviceFromPeer(peer({ cost: 'relay', latency_ms: 120 }))).toMatchObject({
      path: '中转',
      statusLabel: '高延迟',
    });
    expect(deviceFromPeer(peer({ cost: { unknown: 'tap' } }))).toMatchObject({
      path: '路径未知',
      statusLabel: '路径未知',
    });
    expect(costLabel(undefined)).toBe('—');
    expect(costLabel(peer({ cost: 'local' }))).toBe('本机');
  });

  it('本机实例保留实例 id，并按模式显示链路协议', () => {
    expect(deviceFromInstance(instance())).toMatchObject({
      id: 'local:instance-1',
      kind: 'local',
      statusLabel: '本机在线',
      proto: '本机',
      instanceId: 'instance-1',
    });
    expect(deviceFromInstance(instance({ kind: 'proxy', state: 'stopped', state_label: '已停止', avg_latency_ms: undefined }))).toMatchObject({
      status: 'offline',
      statusLabel: '已停止',
      proto: 'SOCKS5',
    });
  });
});

describe('设备布局', () => {
  it('为 0 到 7 台设备生成对应数量且不越界的坐标', () => {
    expect(layoutFor(0)).toEqual([]);
    for (let count = 1; count <= 7; count += 1) {
      const points = layoutFor(count);
      expect(points).toHaveLength(count);
      for (const point of points) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(100);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeLessThanOrEqual(100);
      }
    }
  });

  it('placeDevices 截断到上限且不修改原对象', () => {
    const source = [0, 1, 2].map((index) => deviceFromInstance(instance({ id: `i-${index}` })));
    const placed = placeDevices(source, 2);

    expect(placed.map((item) => item.id)).toEqual(['local:i-0', 'local:i-1']);
    expect(placed[0]).not.toBe(source[0]);
    expect(source[0].x).toBe(50);
  });
});

describe('设备聚合', () => {
  it('合并对端与本机实例，排除主实例，并按故障优先级排序', () => {
    const detail = {
      topology: {
        peers: [
          peer({ key: 'id:w', hostname: 'Zulu', cost: { unknown: 'weird' } }),
          peer({ key: 'id:a', hostname: 'Alpha', cost: 'p2p' }),
        ],
      },
    } as InstanceDetailView;
    const instances = [
      instance({ id: 'primary', name: 'Primary' }),
      instance({ id: 'fault', name: 'Beta', state: 'faulted' }),
      instance({ id: 'stopped', name: 'Gamma', state: 'stopped' }),
    ];

    const devices = buildDevices(detail, instances, 'primary');

    expect(devices.map((item) => item.id)).toEqual([
      'peer:id:w',
      'local:fault',
      'peer:id:a',
      'local:stopped',
    ]);
  });

  it('无网络时返回 null，否则优先运行数、实例数和名称', () => {
    expect(pickDefaultNetwork([])).toBeNull();
    expect(
      pickDefaultNetwork([
        network({ key: 'a', name: 'A', running: 0, total: 3 }),
        network({ key: 'b', name: 'B', running: 1, total: 1 }),
        network({ key: 'c', name: 'C', running: 1, total: 2 }),
      ]),
    ).toBe('c');
  });
});

describe('hub 与曲线', () => {
  it('汇总运行状态、流量与延迟，详情延迟优先', () => {
    const instances = [
      instance({ id: 'a', rate: { tx_bps: 2048, rx_bps: 1024 }, avg_latency_ms: 20 }),
      instance({ id: 'b', rate: { tx_bps: 1024, rx_bps: 2048 }, avg_latency_ms: 40 }),
      instance({ id: 'c', state: 'stopped', rate: { tx_bps: 0, rx_bps: 0 } }),
    ];
    const devices = buildDevices(
      {
        topology: {
          peers: [peer({ key: 'id:a', cost: 'p2p' }), peer({ key: 'id:b', cost: 'relay' })],
        },
      } as InstanceDetailView,
      [instances[0]],
      null,
    );
    const detail = {
      metrics: { avg_latency_ms: 12, samples: [] },
      topology: { peers: [] },
      node: { listeners: ['tcp://0.0.0.0:11010', 'udp://0.0.0.0:11010'] },
    } as unknown as InstanceDetailView;

    expect(buildHub(network(), instances, devices, detail, instances[0])).toMatchObject({
      status: '已连接 · 3 台设备在线',
      connected: true,
      latency: '12.0 ms',
      proto: 'UDP',
      onlineCount: 3,
      deviceCount: 3,
      down: '3.0',
      downUnit: 'kB/s',
      up: '3.0',
      upUnit: 'kB/s',
      instanceCount: 3,
      runningCount: 2,
      actionLabel: '添加设备',
    });
  });

  it('没有网络和主实例时给出空态', () => {
    expect(buildHub(null, [], [], null, null)).toMatchObject({
      name: '选择网络',
      status: '还没有网络',
      connected: false,
      actionLabel: '去旧版创建',
    });
  });

  it('样本不足时不画线，稳定值居中，变化值归一化到绘图区', () => {
    const detail = (samples: number[]) =>
      ({
        metrics: {
          samples: samples.map((value, index) => ({ tx_bytes: value, rx_bytes: value, at_ms: index })),
        },
      }) as unknown as InstanceDetailView;

    expect(sparklinePoints(null, 'tx')).toBe('');
    expect(sparklinePoints(detail([10]), 'tx')).toBe('');
    expect(sparklinePoints(detail([8, 8, 8]), 'tx', 100, 50)).toBe(
      'M0.0 46.0 L50.0 46.0 L100.0 46.0',
    );
    expect(sparklinePoints(detail([0, 10, 5]), 'tx', 100, 50)).toBe(
      'M0.0 46.0 L50.0 4.0 L100.0 25.0',
    );
  });
});
