import type {
  AclAction,
  AclDirection,
  AclProtocol,
  MemberRole,
  NatType,
  RouteCost,
  ServiceKind,
} from '../../types';

export type WorkspaceNotify = (
  message: string,
  tone?: 'info' | 'success' | 'warning' | 'error',
) => void;

export const ROLE_META: Record<MemberRole, { label: string; hint: string; badge: string }> = {
  owner: { label: '所有者', hint: '本机主人，默认信任', badge: 'f3-ws-badge--accent' },
  member: { label: '成员', hint: '正常参与者', badge: 'f3-ws-badge--teal' },
  guest: { label: '访客', hint: '默认拒绝，需要显式放行', badge: 'f3-ws-badge--warning' },
};

export const SERVICE_META: Record<
  ServiceKind,
  { label: string; defaultPort: number; hint: string }
> = {
  http: { label: 'HTTP', defaultPort: 80, hint: '浏览器打开' },
  https: { label: 'HTTPS', defaultPort: 443, hint: '浏览器打开' },
  rdp: { label: '远程桌面', defaultPort: 3389, hint: '调用 mstsc' },
  ssh: { label: 'SSH', defaultPort: 22, hint: '在新终端里 ssh' },
  smb: { label: '共享文件夹', defaultPort: 445, hint: '资源管理器打开' },
  custom: { label: '自定义', defaultPort: 0, hint: '只复制地址' },
};

export const SERVICE_KINDS: ServiceKind[] = ['http', 'https', 'rdp', 'ssh', 'smb', 'custom'];

export const ACTION_LABEL: Record<AclAction, string> = {
  allow: '允许',
  block: '阻止',
};

export const DIRECTION_LABEL: Record<AclDirection, string> = {
  in: '入站',
  out: '出站',
};

export const PROTOCOL_LABEL: Record<AclProtocol, string> = {
  tcp: 'TCP',
  udp: 'UDP',
  any: '任意',
};

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function formatCost(cost: RouteCost): string {
  if (cost === 'local') return '本机';
  if (cost === 'p2p') return '直连';
  if (cost === 'relay') return '中继';
  return '未知';
}

export function instanceKindLabel(kind: string): string {
  if (kind === 'proxy') return 'SOCKS5';
  if (kind === 'tun') return 'TUN';
  return kind;
}

export function natLabel(nat: NatType | undefined): string {
  if (!nat) return '—';
  if (typeof nat === 'object') return nat.other;
  const labels: Record<string, string> = {
    unknown: '未知',
    open_internet: '公网开放',
    no_pat: '无 PAT',
    full_cone: '全锥形',
    restricted: '受限锥形',
    port_restricted: '端口受限',
    symmetric: '对称型',
    sym_udp_firewall: '对称 UDP + 防火墙',
    symmetric_easy_inc: '对称（Easy 入）',
    symmetric_easy_dec: '对称（Easy 出）',
  };
  return labels[nat] ?? nat;
}