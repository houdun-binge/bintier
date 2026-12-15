import type { InstanceView } from './types';

/**
 * 配置分享链接：`bin://` + base64url(JSON)。
 * 同时兼容 `bineasytier://` 前缀（BinEasyTier 用户习惯）。
 */
export const SHARE_PREFIXES = ['bin://', 'bineasytier://'] as const;

export interface SharePayload {
  v: 1;
  name: string;
  network_name: string;
  secret?: string;
  kind: string;
  ipv4?: string;
  dhcp?: boolean;
  peers: string[];
  listeners: { tcp: number; udp: number; wg: number; ws: boolean };
  proxy_networks: string[];
}

function b64urlEncode(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(s: string): string {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(pad + '==='.slice((pad.length + 3) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function normalizeShareLink(link: string): string {
  // 容错：去掉空白/引号/换行
  return link.trim().replace(/[\s"'`]/g, '');
}

export function encodeShare(view: InstanceView, secret?: string): string {
  const payload: SharePayload = {
    v: 1,
    name: view.name,
    network_name: view.network_name,
    kind: view.kind,
    ipv4: view.ipv4 ?? undefined,
    dhcp: view.dhcp,
    peers: view.peers.map((p) => p.uri),
    listeners: {
      tcp: view.listeners.tcp,
      udp: view.listeners.udp,
      wg: view.listeners.wg,
      ws: view.listeners.ws,
    },
    proxy_networks: view.proxy_networks.map((p) => p.cidr),
  };
  if (secret) payload.secret = secret;
  return `bin://${b64urlEncode(JSON.stringify(payload))}`;
}

export function decodeShare(link: string): SharePayload {
  const raw = normalizeShareLink(link);
  let body: string | null = null;
  for (const p of SHARE_PREFIXES) {
    if (raw.toLowerCase().startsWith(p)) {
      body = raw.slice(p.length);
      break;
    }
  }
  if (!body) {
    throw new Error('不是 bin:// 分享链接');
  }
  const json = b64urlDecode(body);
  const data = JSON.parse(json) as SharePayload;
  if (!data?.name) throw new Error('分享链接缺少名称');
  return data;
}

export function isShareLink(text: string): boolean {
  const t = normalizeShareLink(text).toLowerCase();
  return SHARE_PREFIXES.some((p) => t.startsWith(p));
}
