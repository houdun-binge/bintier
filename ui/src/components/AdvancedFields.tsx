import type { AdvancedFlags } from '../types';

interface Props {
  value: AdvancedFlags;
  onChange: (next: AdvancedFlags) => void;
}

function Switch({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="adv-switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <em>{hint}</em>}
      </span>
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="adv-group">
      <div className="adv-group-title">{title}</div>
      <div className="adv-group-body">{children}</div>
    </div>
  );
}

/** 「更多高级设置」折叠区：传输 / P2P / 性能 / 网络服务 / 安全。 */
export function AdvancedFields({ value, onChange }: Props) {
  const set = <K extends keyof AdvancedFlags>(k: K, v: AdvancedFlags[K]) =>
    onChange({ ...value, [k]: v });

  return (
    <div className="adv-fields">
      <Group title="传输协议">
        <Switch label="启用加密" checked={value.enable_encryption} onChange={(v) => set('enable_encryption', v)} />
        <label className="adv-field">
          <span>加密算法</span>
          <select
            value={value.encryption_algorithm}
            onChange={(e) => set('encryption_algorithm', e.target.value)}
          >
            <option value="aes-gcm">aes-gcm</option>
            <option value="aes-ccm">aes-ccm</option>
            <option value="">内核默认</option>
          </select>
        </label>
        <label className="adv-field">
          <span>默认连接协议</span>
          <select
            value={value.default_protocol}
            onChange={(e) => set('default_protocol', e.target.value)}
          >
            <option value="tcp">tcp</option>
            <option value="udp">udp</option>
            <option value="wg">wg</option>
            <option value="ws">ws</option>
            <option value="quic">quic</option>
          </select>
        </label>
        <Switch label="启用 KCP 代理" checked={value.enable_kcp_proxy} onChange={(v) => set('enable_kcp_proxy', v)} />
        <Switch label="禁用 KCP 输入" checked={value.disable_kcp_input} onChange={(v) => set('disable_kcp_input', v)} />
        <Switch label="启用 QUIC 代理" checked={value.enable_quic_proxy} onChange={(v) => set('enable_quic_proxy', v)} />
        <Switch label="禁用 QUIC 输入" checked={value.disable_quic_input} onChange={(v) => set('disable_quic_input', v)} />
        <Switch label="禁止转发 KCP" checked={value.disable_relay_kcp} onChange={(v) => set('disable_relay_kcp', v)} />
        <Switch label="禁止转发 QUIC" checked={value.disable_relay_quic} onChange={(v) => set('disable_relay_quic', v)} />
        <Switch
          label="允许转发其他网络 KCP"
          checked={value.enable_relay_foreign_network_kcp}
          onChange={(v) => set('enable_relay_foreign_network_kcp', v)}
        />
        <Switch
          label="允许转发其他网络 QUIC"
          checked={value.enable_relay_foreign_network_quic}
          onChange={(v) => set('enable_relay_foreign_network_quic', v)}
        />
      </Group>

      <Group title="P2P 连接">
        <Switch label="仅 P2P" checked={value.p2p_only} onChange={(v) => set('p2p_only', v)} />
        <Switch label="禁用 P2P" checked={value.disable_p2p} onChange={(v) => set('disable_p2p', v)} />
        <Switch label="需要 P2P" checked={value.need_p2p} onChange={(v) => set('need_p2p', v)} />
        <Switch label="按需 P2P" checked={value.lazy_p2p} onChange={(v) => set('lazy_p2p', v)} />
        <Switch
          label="禁用 UDP 打洞"
          checked={value.disable_udp_hole_punching}
          onChange={(v) => set('disable_udp_hole_punching', v)}
        />
        <Switch
          label="禁用 TCP 打洞"
          checked={value.disable_tcp_hole_punching}
          onChange={(v) => set('disable_tcp_hole_punching', v)}
        />
        <Switch label="禁用 UPnP" checked={value.disable_upnp} onChange={(v) => set('disable_upnp', v)} />
        <Switch
          label="禁用对称 NAT 打洞"
          checked={value.disable_sym_hole_punching}
          onChange={(v) => set('disable_sym_hole_punching', v)}
        />
        <Switch label="转发 RPC 包" checked={value.relay_all_peer_rpc} onChange={(v) => set('relay_all_peer_rpc', v)} />
        <Switch
          label="仅使用物理网卡"
          checked={value.bind_device}
          onChange={(v) => set('bind_device', v)}
          hint="避免流量走错网卡"
        />
      </Group>

      <Group title="性能与系统">
        <Switch label="启用多线程" checked={value.multi_thread} onChange={(v) => set('multi_thread', v)} />
        <Switch
          label="使用用户态协议栈"
          checked={value.use_smoltcp}
          onChange={(v) => set('use_smoltcp', v)}
        />
        <Switch label="不创建 TUN" checked={value.no_tun} onChange={(v) => set('no_tun', v)} />
        <Switch label="启用 IPv6" checked={value.enable_ipv6} onChange={(v) => set('enable_ipv6', v)} />
        <label className="adv-field">
          <span>MTU</span>
          <input
            type="number"
            min={576}
            max={1500}
            value={value.mtu}
            onChange={(e) => set('mtu', Number(e.target.value) || 1380)}
          />
        </label>
        <label className="adv-field">
          <span>TUN 设备名</span>
          <input
            value={value.dev_name}
            placeholder="留空随机生成"
            onChange={(e) => set('dev_name', e.target.value)}
          />
        </label>
      </Group>

      <Group title="网络服务">
        <Switch
          label="启用出口节点"
          checked={value.enable_exit_node}
          onChange={(v) => set('enable_exit_node', v)}
        />
        <Switch
          label="系统转发"
          checked={value.proxy_forward_by_system}
          onChange={(v) => set('proxy_forward_by_system', v)}
          hint="子网代理禁用内置 NAT"
        />
        <Switch label="启用魔法 DNS" checked={value.accept_dns} onChange={(v) => set('accept_dns', v)} />
        <Switch
          label="启用网络白名单"
          checked={value.enable_foreign_network_whitelist}
          onChange={(v) => set('enable_foreign_network_whitelist', v)}
        />
        <label className="adv-field">
          <span>网络白名单</span>
          <input
            value={value.foreign_network_whitelist}
            placeholder="多个网络用空格分开"
            onChange={(e) => set('foreign_network_whitelist', e.target.value)}
          />
        </label>
      </Group>

      <Group title="安全模式">
        <Switch
          label="启用安全模式"
          checked={value.secure_mode_enabled}
          onChange={(v) => set('secure_mode_enabled', v)}
          hint="零信任 / Noise 握手"
        />
        <label className="adv-field">
          <span>节点私钥（Base64）</span>
          <input
            value={value.local_private_key}
            placeholder="可选，留空使用随机密钥"
            onChange={(e) => set('local_private_key', e.target.value)}
            className="mono"
          />
        </label>
      </Group>
    </div>
  );
}
