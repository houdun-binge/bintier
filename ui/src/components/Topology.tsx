import { useEffect, useMemo } from 'react';
import {
  Background,
  Controls,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  Position,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import type { NodeInfo, PeerRole, PeerSnapshot } from '../types';
import { costKind } from '../types';
import { formatMs } from '../format';

/** 角色文案：自己 / 其他用户 / 服务器。 */
function roleMeta(p: PeerSnapshot): { label: string; cls: string } {
  const role: PeerRole = p.role ?? (p.ipv4 ? 'user' : 'server');
  switch (role) {
    case 'user':
      return { label: '其他用户', cls: 'user' };
    case 'server':
      return { label: '服务器', cls: 'server' };
    default:
      return { label: '其他用户', cls: 'user' };
  }
}

interface Props {
  node: NodeInfo | null;
  peers: PeerSnapshot[];
  online: number;
  p2p: number;
  relay: number;
  unknown: number;
  hostname: string;
  /** 实例配置里的服务器地址（用户填的），区别于已发现节点。 */
  configuredServers: string[];
  instanceRunning: boolean;
  /** 最近一次拓扑/采样刷新的毫秒时间戳；显示「更新于」证明图是活的。 */
  updatedAtMs: number | null;
}

const RADIUS = 200;
const NODE_W = 168;
const NODE_H = 58;

/**
 * 拓扑图。
 *
 * 一条硬规则：**链路性质必须如实呈现**。`cost === relay` 的边画成虚线 + 暖色，
 * 并且标签写「中转」；把中转画成直连是本产品最容易骗到用户的地方。
 */
export function Topology({
  node,
  peers,
  online,
  p2p,
  relay,
  unknown,
  hostname,
  configuredServers,
  instanceRunning,
  updatedAtMs,
}: Props) {
  // React Flow v12 必须走 useNodesState 受控更新：只把新数组塞进 nodes prop
  // 不会可靠重绘 data（延迟/标签会「冻住」），这是拓扑不实时的根因。
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const graph = useMemo(() => {
    const center: Node = {
      id: '__self__',
      position: { x: -NODE_W / 2, y: -NODE_H / 2 },
      data: {
          label: (
            <div className="topo-node topo-self">
              <div className="topo-title">{node?.hostname ?? hostname}</div>
              <div className="topo-sub">{node?.ipv4_cidr ?? node?.ipv4 ?? '未分配地址'}</div>
              <div className="topo-tag tag-self">自己</div>
            </div>
          ),
      },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      draggable: true,
    };

    const ring: Node[] = peers.map((p, i) => {
      const angle = (i / Math.max(1, peers.length)) * Math.PI * 2 - Math.PI / 2;
      const role = roleMeta(p);
      return {
        id: p.key,
        position: {
          x: Math.cos(angle) * RADIUS - NODE_W / 2,
          y: Math.sin(angle) * RADIUS - NODE_H / 2,
        },
        data: {
          label: (
            <div className={`topo-node topo-${role.cls}`}>
              <div className="topo-title">{p.hostname ?? p.key}</div>
              <div className="topo-sub">
                {p.ipv4 || '—'} · {formatMs(p.latency_ms)}
              </div>
              <div className={`topo-tag tag-${role.cls}`}>{role.label}</div>
            </div>
          ),
        },
        draggable: true,
      } satisfies Node;
    });

    const lines: Edge[] = peers.map((p) => {
      const kind = costKind(p.cost);
      return {
        id: `e-${p.key}`,
        source: '__self__',
        target: p.key,
        label: `${kind === 'relay' ? '中转' : kind === 'p2p' ? 'P2P' : '—'} ${
          p.tunnel_proto ?? ''
        }`.trim(),
        animated: kind === 'p2p',
        className: `edge-${kind}`,
        style: {
          stroke:
            kind === 'relay'
              ? 'var(--relay)'
              : kind === 'p2p'
                ? 'var(--p2p)'
                : 'var(--text-dim)',
          strokeDasharray: kind === 'relay' ? '6 4' : undefined,
          strokeWidth: 1.6,
        },
        labelStyle: { fill: 'var(--text-dim)', fontSize: 11 },
        labelBgStyle: { fill: 'var(--panel)', fillOpacity: 0.9 },
      } satisfies Edge;
    });

    return { nodes: [center, ...ring], edges: lines };
  }, [node, peers, hostname]);

  useEffect(() => {
    // 保留用户拖过的位置：只换 data / 边，不把节点弹回圆环。
    setNodes((prev) => {
      const pos = new Map(prev.map((n) => [n.id, n.position]));
      return graph.nodes.map((n) =>
        pos.has(n.id) ? { ...n, position: pos.get(n.id)! } : n,
      );
    });
    setEdges(graph.edges);
  }, [graph, setNodes, setEdges]);

  const updatedLabel = updatedAtMs
    ? new Date(updatedAtMs).toLocaleTimeString('zh-CN', { hour12: false })
    : null;

  return (
    <section className="panel topo-panel">
      <header className="panel-head">
        <h2>拓扑</h2>
        <div className="topo-stats">
          {updatedLabel && (
            <span className="chip chip-muted" title="拓扑数据最近刷新时间">
              更新于 {updatedLabel}
            </span>
          )}
          <span className="chip chip-online">{online} 在线</span>
          <span className="chip chip-p2p">{p2p} P2P</span>
          <span className={`chip ${relay > 0 ? 'chip-relay' : 'chip-muted'}`}>{relay} 中转</span>
          {unknown > 0 && <span className="chip chip-warn">{unknown} 未知</span>}
        </div>
      </header>

      <div className="topo-canvas">
        {peers.length === 0 ? (
          <div className="empty">
            {!instanceRunning ? (
              <>
                <p>实例未运行</p>
                <p className="dim">启动后才会连接服务器、发现远端节点。</p>
              </>
            ) : configuredServers.length === 0 ? (
              <>
                <p>还没有服务器地址</p>
                <p className="dim">在实例设置里填写服务器或中转节点，保存后即可发现远端设备。</p>
              </>
            ) : (
              <>
                <p>已配置 {configuredServers.length} 个服务器，暂未发现远端节点</p>
                <p className="dim">
                  正在连接：
                  {configuredServers.slice(0, 3).join('、')}
                  {configuredServers.length > 3 ? ` 等 ${configuredServers.length} 个` : ''}
                </p>
                <p className="dim">
                  若长时间无节点：检查服务器地址是否可达；两边网络名相同但密钥不同，也会表现为「看不到对方」。
                </p>
              </>
            )}
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            proOptions={{ hideAttribution: true }}
            nodesConnectable={false}
            edgesFocusable={false}
          >
            <Background gap={18} size={1} color="var(--grid)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        )}
      </div>
    </section>
  );
}
