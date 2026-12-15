import { describe, expect, it } from 'vitest';

import { decodeShare, encodeShare, isShareLink } from './share';
import type { InstanceView } from './types';

const view = {
  name: '家里网络',
  network_name: 'home-lan',
  kind: 'tun',
  ipv4: '10.144.144.2',
  dhcp: false,
  peers: [{ uri: 'tcp://relay.example:11010' }, { uri: 'udp://backup.example:11010' }],
  listeners: { tcp: 11010, udp: 11010, wg: 0, ws: true },
  proxy_networks: [{ cidr: '192.168.10.0/24' }],
} as InstanceView;

function rawShare(value: unknown, prefix = 'bin://'): string {
  return prefix + Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

describe('分享链接', () => {
  it('编码后能完整解码并还原中文与各字段', () => {
    const decoded = decodeShare(encodeShare(view));

    expect(decoded).toEqual({
      v: 1,
      name: '家里网络',
      network_name: 'home-lan',
      kind: 'tun',
      ipv4: '10.144.144.2',
      dhcp: false,
      peers: ['tcp://relay.example:11010', 'udp://backup.example:11010'],
      listeners: { tcp: 11010, udp: 11010, wg: 0, ws: true },
      proxy_networks: ['192.168.10.0/24'],
    });
    expect(decoded).not.toHaveProperty('secret');
  });

  it('只有显式传入非空密钥时才写入分享载荷', () => {
    expect(decodeShare(encodeShare(view, 'shared-secret')).secret).toBe('shared-secret');
    expect(decodeShare(encodeShare(view, ''))).not.toHaveProperty('secret');
  });

  it('兼容旧前缀，并容忍外层引号与换行', () => {
    const link = rawShare({ name: 'demo', v: 1 }, 'bineasytier://');

    expect(decodeShare(`\n "${link}" \n`).name).toBe('demo');
    expect(isShareLink(`\n "${link}" \n`)).toBe(true);
  });

  it('isShareLink 与 decodeShare 使用相同的容错规则', () => {
    const link = rawShare({ name: 'demo', v: 1 });

    expect(isShareLink(` \`${link}\` `)).toBe(true);
    expect(isShareLink('https://example.com')).toBe(false);
    expect(isShareLink('')).toBe(false);
  });

  it('拒绝错误前缀、空载荷和缺少名称的载荷', () => {
    expect(() => decodeShare('https://example.com')).toThrow('不是 bin:// 分享链接');
    expect(() => decodeShare('bin://')).toThrow('不是 bin:// 分享链接');
    expect(() => decodeShare(rawShare({ v: 1 }))).toThrow('分享链接缺少名称');
  });
});
