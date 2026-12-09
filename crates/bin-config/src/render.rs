//! `instance.bin.toml` → `core.toml` 渲染。
//!
//! 硬约定（见方案 v2.0 §5.3 / §6.3）：
//! - **不输出 `rpc_portal`**：2.6.x 内核不认该字段（上游 2026-06 才支持），
//!   一律通过命令行 `-r 127.0.0.1:<port>` 传递；
//! - 输出中不含任何 `${VAR}` 占位符，避免触发内核的环境变量展开；
//! - 生成物只读，每次启动重写。

use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::schema::{AdvancedFlags, InstanceConfig, InstanceKind};

/// EasyTier `core` 配置文件结构（与 [`InstanceConfig`] 不是同一个东西）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreDoc {
    /// 必须放在最后输出，由 toml 序列化器保证合法顺序。
    pub network_identity: CoreNetworkIdentity,

    #[serde(skip_serializing_if = "Option::is_none")]
    pub instance_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hostname: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ipv4: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dhcp: Option<bool>,

    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub listeners: Vec<String>,

    #[serde(default, rename = "peer", skip_serializing_if = "Vec::is_empty")]
    pub peers: Vec<CorePeer>,

    #[serde(
        default,
        rename = "proxy_network",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub proxy_networks: Vec<CoreProxy>,

    /// `[flags]`：高级开关；默认时整个段省略。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flags: Option<CoreFlags>,
}

/// 与 EasyTier `[flags]` 键名一一对应。
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", default)]
pub struct CoreFlags {
    pub latency_first: bool,
    pub private_mode: bool,
    pub enable_encryption: bool,
    pub encryption_algorithm: String,
    pub enable_kcp_proxy: bool,
    pub disable_kcp_input: bool,
    pub enable_quic_proxy: bool,
    pub disable_quic_input: bool,
    pub disable_relay_kcp: bool,
    pub disable_relay_quic: bool,
    pub enable_relay_foreign_network_kcp: bool,
    pub enable_relay_foreign_network_quic: bool,
    pub default_protocol: String,
    pub p2p_only: bool,
    pub disable_p2p: bool,
    pub need_p2p: bool,
    pub lazy_p2p: bool,
    pub disable_udp_hole_punching: bool,
    pub disable_tcp_hole_punching: bool,
    pub disable_upnp: bool,
    pub disable_sym_hole_punching: bool,
    pub relay_all_peer_rpc: bool,
    pub bind_device: bool,
    pub multi_thread: bool,
    pub use_smoltcp: bool,
    pub no_tun: bool,
    pub enable_ipv6: bool,
    pub mtu: u16,
    pub dev_name: String,
    pub enable_exit_node: bool,
    pub proxy_forward_by_system: bool,
    pub accept_dns: bool,
    pub enable_foreign_network_whitelist: bool,
    pub foreign_network_whitelist: String,
    pub secure_mode_enabled: bool,
    pub local_private_key: String,
}

impl From<&AdvancedFlags> for CoreFlags {
    fn from(a: &AdvancedFlags) -> Self {
        Self {
            latency_first: a.latency_first,
            private_mode: a.private_mode,
            enable_encryption: a.enable_encryption,
            encryption_algorithm: a.encryption_algorithm.clone(),
            enable_kcp_proxy: a.enable_kcp_proxy,
            disable_kcp_input: a.disable_kcp_input,
            enable_quic_proxy: a.enable_quic_proxy,
            disable_quic_input: a.disable_quic_input,
            disable_relay_kcp: a.disable_relay_kcp,
            disable_relay_quic: a.disable_relay_quic,
            enable_relay_foreign_network_kcp: a.enable_relay_foreign_network_kcp,
            enable_relay_foreign_network_quic: a.enable_relay_foreign_network_quic,
            default_protocol: a.default_protocol.clone(),
            p2p_only: a.p2p_only,
            disable_p2p: a.disable_p2p,
            need_p2p: a.need_p2p,
            lazy_p2p: a.lazy_p2p,
            disable_udp_hole_punching: a.disable_udp_hole_punching,
            disable_tcp_hole_punching: a.disable_tcp_hole_punching,
            disable_upnp: a.disable_upnp,
            disable_sym_hole_punching: a.disable_sym_hole_punching,
            relay_all_peer_rpc: a.relay_all_peer_rpc,
            bind_device: a.bind_device,
            multi_thread: a.multi_thread,
            use_smoltcp: a.use_smoltcp,
            no_tun: a.no_tun,
            enable_ipv6: a.enable_ipv6,
            mtu: a.mtu,
            dev_name: a.dev_name.clone(),
            enable_exit_node: a.enable_exit_node,
            proxy_forward_by_system: a.proxy_forward_by_system,
            accept_dns: a.accept_dns,
            enable_foreign_network_whitelist: a.enable_foreign_network_whitelist,
            foreign_network_whitelist: a.foreign_network_whitelist.clone(),
            secure_mode_enabled: a.secure_mode_enabled,
            local_private_key: a.local_private_key.clone(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreNetworkIdentity {
    pub network_name: String,
    /// 仅存在于生成物中，写盘后文件权限收紧。
    pub network_secret: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CorePeer {
    pub uri: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoreProxy {
    pub cidr: String,
}

impl CoreDoc {
    /// 由源配置 + 已解密的密钥构造。
    pub fn from_config(cfg: &InstanceConfig, network_secret: &str) -> Self {
        let ipv4 = match cfg.kind {
            // Relay 型不建 TUN，即便配置里填了也不传。
            InstanceKind::Relay => None,
            InstanceKind::Tun => cfg.network.ipv4.clone(),
        };

        Self {
            network_identity: CoreNetworkIdentity {
                network_name: cfg.network.name.clone(),
                network_secret: network_secret.to_string(),
            },
            instance_name: Some(cfg.name.clone()),
            hostname: Some(cfg.hostname()),
            ipv4,
            dhcp: Some(cfg.network.dhcp),
            listeners: build_listeners(cfg),
            peers: cfg
                .peers
                .iter()
                .map(|p| CorePeer { uri: p.uri.clone() })
                .collect(),
            proxy_networks: cfg
                .proxy_networks
                .iter()
                .map(|n| CoreProxy { cidr: n.cidr.clone() })
                .collect(),
            flags: if cfg.advanced.is_default() {
                None
            } else {
                Some(CoreFlags::from(&cfg.advanced))
            },
        }
    }
}

/// 监听器串。`ws = true` 时按上游约定占用 `tcp + 1`。
fn build_listeners(cfg: &InstanceConfig) -> Vec<String> {
    let l = &cfg.listeners;
    let mut out = Vec::with_capacity(4);
    out.push(format!("tcp://0.0.0.0:{}", l.tcp));
    out.push(format!("udp://0.0.0.0:{}", l.udp));
    if l.wg != 0 {
        out.push(format!("wg://0.0.0.0:{}", l.wg));
    }
    if l.ws {
        let ws_port = l.tcp.saturating_add(1);
        out.push(format!("ws://0.0.0.0:{ws_port}"));
    }
    out
}

/// 渲染 `core.toml` 文本。
pub fn build_core_toml(
    cfg: &InstanceConfig,
    network_secret: &str,
    generated_at: &str,
) -> Result<String> {
    cfg.validate()?;
    let doc = CoreDoc::from_config(cfg, network_secret);
    let body = toml::to_string_pretty(&doc)?;

    let header = format!(
        "# generated by BinTier {ver} — do not edit\n\
         # source : instance.bin.toml (id: {id})\n\
         # kernel : {kernel}\n\
         # at     : {at}\n\
         # note   : RPC portal is passed via `-r` on the command line, never here\n\n",
        ver = env!("CARGO_PKG_VERSION"),
        id = cfg.id,
        kernel = cfg.kernel_version,
        at = generated_at,
    );

    Ok(format!("{header}{body}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{InstanceKind, PeerEntry};

    fn sample() -> InstanceConfig {
        let mut cfg = InstanceConfig::new("home-lan");
        cfg.network.name = "home-lan".into();
        cfg.network.secret_ref = "dpapi:inst:01".into();
        cfg.network.ipv4 = Some("10.126.126.10".into());
        cfg.peers.push(PeerEntry {
            uri: "tcp://public.easytier.cn:11010".into(),
        });
        cfg
    }

    #[test]
    fn renders_easytier_schema_not_bintier_schema() {
        let out = build_core_toml(&sample(), "s3cret", "2026-12-08T11:40:00+08:00").unwrap();
        assert!(out.contains("[network_identity]"), "{out}");
        assert!(out.contains("network_secret = \"s3cret\""));
        assert!(out.contains("[[peer]]"), "{out}");
        assert!(out.contains("uri = \"tcp://public.easytier.cn:11010\""));
        // 关键：绝不能出现 rpc_portal（2.6.x 会静默忽略）
        assert!(!out.contains("rpc_portal"), "{out}");
        // 关键：不能出现会被内核展开的占位符
        assert!(!out.contains("${"), "{out}");
    }

    #[test]
    fn rendered_toml_parses_back() {
        let out = build_core_toml(&sample(), "s3cret", "now").unwrap();
        let parsed: CoreDoc = toml::from_str(&out).unwrap();
        assert_eq!(parsed.network_identity.network_name, "home-lan");
        assert_eq!(parsed.peers.len(), 1);
        assert_eq!(parsed.ipv4.as_deref(), Some("10.126.126.10"));
    }

    #[test]
    fn relay_never_emits_ipv4() {
        let mut cfg = sample();
        cfg.kind = InstanceKind::Relay;
        cfg.network.ipv4 = None;
        let out = build_core_toml(&cfg, "s", "now").unwrap();
        assert!(!out.contains("ipv4"), "{out}");
    }

    #[test]
    fn listeners_include_wg_only_when_enabled() {
        let mut cfg = sample();
        cfg.listeners.wg = 11011;
        let doc = CoreDoc::from_config(&cfg, "s");
        assert!(doc.listeners.iter().any(|l| l.starts_with("wg://")));

        cfg.listeners.wg = 0;
        let doc = CoreDoc::from_config(&cfg, "s");
        assert!(!doc.listeners.iter().any(|l| l.starts_with("wg://")));
    }

    #[test]
    fn advanced_flags_render_under_flags_section() {
        let mut cfg = sample();
        cfg.advanced.latency_first = true;
        cfg.advanced.enable_kcp_proxy = true;
        cfg.advanced.mtu = 1400;
        let out = build_core_toml(&cfg, "s", "now").unwrap();
        assert!(out.contains("[flags]"), "{out}");
        assert!(out.contains("latency_first = true"), "{out}");
        assert!(out.contains("enable_kcp_proxy = true"), "{out}");
        assert!(out.contains("mtu = 1400"), "{out}");
    }

    #[test]
    fn default_advanced_omits_flags_section() {
        let out = build_core_toml(&sample(), "s", "now").unwrap();
        assert!(!out.contains("[flags]"), "{out}");
    }
}
