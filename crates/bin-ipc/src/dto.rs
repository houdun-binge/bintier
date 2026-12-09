//! 前端 DTO。
//!
//! 与内部模型（`InstanceConfig` / `InstanceStatus` / `KernelManifest`）分开是刻意的：
//! 内部模型会随时重构，而 DTO 一旦发给前端就是**契约**。字段只增不改，
//! 改语义必须换名（例如 `health_label` 而不是改 `health` 的含义）。
//!
//! 另外所有 DTO 都不含密钥：`secret_ref` 只折算成 `has_secret: bool`。

use bin_config::{AdvancedFlags, InstanceKind, ListenersSection, PeerEntry, ProxyNetwork};
use bin_rpc::{NodeInfo, RouteInfo};
use bin_state::{Health, InstanceStatus, MetricsTick, PeerSnapshot, Rate, TopologyDiff};
use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// 实例
// ---------------------------------------------------------------------------

/// 运行期信息。只有真的被本进程托管时才有。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunningView {
    pub pid: u32,
    pub rpc_port: u16,
    pub log_path: String,
    /// Job Object 是否挂上；`false` 意味着退出时可能残留子进程。
    pub job_attached: bool,
}

/// 前端的「一个实例」= 配置 + 状态 + 运行期 + 冲突提示。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstanceView {
    pub id: String,
    pub name: String,
    pub kind: InstanceKind,
    pub kernel_version: String,

    pub network_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv4: Option<String>,
    pub dhcp: bool,
    pub hostname: String,
    pub listeners: ListenersSection,
    pub peers: Vec<PeerEntry>,
    pub proxy_networks: Vec<ProxyNetwork>,
    /// EasyTier `[flags]` 高级开关（低延迟优先 / 私有模式 / KCP…）。
    #[serde(default)]
    pub advanced: AdvancedFlags,

    pub status: InstanceStatus,
    pub state_label: String,
    pub health: Health,
    pub health_label: String,
    /// 是否存在可用密钥（**不返回密钥本身，也不返回 secret_ref**）。
    pub has_secret: bool,

    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub running: Option<RunningView>,
    pub dir: String,
    /// 与哪些实例的虚拟网段冲突（本机自冲突，启动必失败）。
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub subnet_conflicts_with: Vec<String>,
}

/// 创建实例的入参。
///
/// 密钥走独立字段，绝不塞进 `InstanceConfig`——那条路径一旦被打通，
/// 迟早有人把它序列化进 `instance.bin.toml`。
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInstanceInput {
    pub name: String,
    /// EasyTier `network_name`，留空则与 `name` 相同。
    #[serde(default)]
    pub network_name: Option<String>,
    /// 明文密钥，落盘前立即转成平台密钥引用。
    pub secret: String,
    #[serde(default)]
    pub kind: Option<InstanceKind>,
    #[serde(default)]
    pub ipv4: Option<String>,
    #[serde(default)]
    pub dhcp: bool,
    /// 留空则继承 `global.default_kernel_version`。
    #[serde(default)]
    pub kernel_version: Option<String>,
    #[serde(default)]
    pub listeners: Option<ListenersSection>,
    #[serde(default)]
    pub peers: Vec<String>,
    #[serde(default)]
    pub proxy_networks: Vec<String>,
    #[serde(default)]
    pub advanced: Option<AdvancedFlags>,
}

/// 更新实例的入参。**全部可选**：`None` = 不改动。
///
/// 语义细节：
/// - `ipv4: Some("")` 表示清空（切到 relay 时必须）；
/// - `peers` / `proxy_networks` 是**整体替换**，不是追加；
/// - `secret` 留空表示不轮换密钥。
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstanceInput {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub network_name: Option<String>,
    #[serde(default)]
    pub kind: Option<InstanceKind>,
    #[serde(default)]
    pub ipv4: Option<String>,
    #[serde(default)]
    pub dhcp: Option<bool>,
    #[serde(default)]
    pub kernel_version: Option<String>,
    #[serde(default)]
    pub listeners: Option<ListenersSection>,
    #[serde(default)]
    pub peers: Option<Vec<String>>,
    #[serde(default)]
    pub proxy_networks: Option<Vec<String>>,
    #[serde(default)]
    pub advanced: Option<AdvancedFlags>,
    #[serde(default)]
    pub secret: Option<String>,
}

// ---------------------------------------------------------------------------
// 启动前置检查
// ---------------------------------------------------------------------------

/// 一条会阻断启动的问题。文案直接取 `FaultCode`，前端不再自造。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PreflightIssue {
    pub code: String,
    pub message: String,
    pub hint: String,
}

/// 前置检查结果：`ok == issues.is_empty()`，由后端算，前端不再重算。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PreflightReport {
    pub id: String,
    pub ok: bool,
    pub issues: Vec<PreflightIssue>,
}

// ---------------------------------------------------------------------------
// 内核
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KernelView {
    pub version: String,
    /// `stable` / `prerelease` / `local`。
    pub channel: String,
    /// `bundled` / `local` / `downloaded`。
    pub origin: String,
    pub os: String,
    pub arch: String,
    pub installed_at: String,
    pub is_stable: bool,
    pub modified: bool,
    pub capability_count: usize,
    pub capabilities: Vec<String>,
    pub limits: Vec<String>,
    pub core_path: String,
    pub cli_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifyView {
    pub version: String,
    pub ok: bool,
    pub core_ok: bool,
    pub cli_ok: bool,
    pub expected_core: String,
    pub actual_core: String,
    pub expected_cli: String,
    pub actual_cli: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportKernelInput {
    pub version: String,
    pub core_path: String,
    pub cli_path: String,
}

// ---------------------------------------------------------------------------
// 观测
// ---------------------------------------------------------------------------

/// 一个采样点（速率由后端算，前端只画）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MetricsSample {
    pub id: String,
    pub tick: MetricsTick,
    pub rate: Rate,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_latency_ms: Option<f64>,
    /// 字节数来源。`peer_fallback` / `none` 时 UI 必须标注「估算」，不能假装精确。
    #[serde(default)]
    pub traffic_source: bin_instance::TrafficSource,
}

/// 完整的环形缓冲，用于面板首次绘制。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MetricsView {
    pub id: String,
    pub capacity: usize,
    pub samples: Vec<MetricsTick>,
    pub rate: Rate,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_latency_ms: Option<f64>,
    /// 最近一次采样的字节来源（精确/估算）。
    #[serde(default)]
    pub traffic_source: bin_instance::TrafficSource,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TopologyView {
    pub id: String,
    pub diff: TopologyDiff,
    pub peers: Vec<PeerSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodeView(pub NodeInfo);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoutesView(pub Vec<RouteInfo>);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LogTail {
    pub path: String,
    pub lines: Vec<String>,
    /// 文件比请求的行数更长（UI 可提示"仅显示末尾"）。
    pub truncated: bool,
}

// ---------------------------------------------------------------------------
// 系统
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SystemView {
    pub app_version: String,
    pub platform: String,
    pub base_dir: String,
    pub elevated: bool,
    /// `os_protected`（DPAPI）或 `weak_file`。
    pub secret_strength: String,
    pub default_kernel_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommended_kernel_version: Option<String>,
    pub kernel_download_enabled: bool,
    pub instance_count: usize,
    pub running_count: usize,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instance_view_never_carries_secret_material() {
        let st = InstanceStatus::new("i1", "2.6.4", "t0");
        let view = InstanceView {
            id: "i1".into(),
            name: "home".into(),
            kind: InstanceKind::Tun,
            kernel_version: "2.6.4".into(),
            network_name: "home".into(),
            ipv4: Some("10.126.126.10".into()),
            dhcp: false,
            hostname: "bintier-home".into(),
            listeners: ListenersSection::default(),
            peers: vec![PeerEntry {
                uri: "tcp://public.easytier.cn:11010".into(),
            }],
            proxy_networks: Vec::new(),
            advanced: Default::default(),
            status: st,
            state_label: "已创建".into(),
            health: Health::Down,
            health_label: "未运行".into(),
            has_secret: true,
            running: None,
            dir: "C:/x".into(),
            subnet_conflicts_with: Vec::new(),
        };
        let json = serde_json::to_string(&view).unwrap();
        assert!(!json.contains("secret_ref"));
        assert!(!json.contains("dpapi:"));
        assert!(json.contains("\"has_secret\":true"));
    }

    #[test]
    fn create_input_defaults_are_permissive() {
        let raw = r#"{ "name": "a", "secret": "s" }"#;
        let input: CreateInstanceInput = serde_json::from_str(raw).unwrap();
        assert_eq!(input.name, "a");
        assert!(input.kind.is_none());
        assert!(input.peers.is_empty());
        assert!(!input.dhcp);
    }

    #[test]
    fn update_input_accepts_partial_payload() {
        let raw = r#"{ "name": "renamed" }"#;
        let input: UpdateInstanceInput = serde_json::from_str(raw).unwrap();
        assert_eq!(input.name.as_deref(), Some("renamed"));
        assert!(input.ipv4.is_none());
        assert!(input.peers.is_none());
    }

    #[test]
    fn empty_string_is_distinguishable_from_missing() {
        let input: UpdateInstanceInput = serde_json::from_str(r#"{ "ipv4": "" }"#).unwrap();
        assert_eq!(input.ipv4.as_deref(), Some(""), "empty means clear");
    }

    #[test]
    fn input_dtos_take_camel_case_keys() {
        // 入参由前端手写，键名跟 JS 习惯；返回值才沿用 Rust 的 snake_case。
        let input: CreateInstanceInput = serde_json::from_str(
            r#"{ "name": "a", "secret": "s", "networkName": "net", "kernelVersion": "2.6.4",
                 "proxyNetworks": ["192.168.1.0/24"] }"#,
        )
        .unwrap();
        assert_eq!(input.network_name.as_deref(), Some("net"));
        assert_eq!(input.kernel_version.as_deref(), Some("2.6.4"));
        assert_eq!(input.proxy_networks.len(), 1);

        let patch: UpdateInstanceInput =
            serde_json::from_str(r#"{ "networkName": "n", "kernelVersion": "2.6.4" }"#).unwrap();
        assert_eq!(patch.network_name.as_deref(), Some("n"));
        assert_eq!(patch.kernel_version.as_deref(), Some("2.6.4"));

        let imp: ImportKernelInput =
            serde_json::from_str(r#"{ "version": "2.6.4", "corePath": "c", "cliPath": "l" }"#)
                .unwrap();
        assert_eq!(imp.core_path, "c");
        assert_eq!(imp.cli_path, "l");
    }

    #[test]
    fn metrics_view_roundtrip() {
        let v = MetricsView {
            id: "i1".into(),
            capacity: 300,
            samples: vec![MetricsTick {
                at_ms: 1,
                tx_bytes: 2,
                rx_bytes: 3,
                latency_ms: None,
            }],
            rate: Rate {
                tx_bps: 10,
                rx_bps: 20,
            },
            avg_latency_ms: Some(12.5),
            traffic_source: bin_instance::TrafficSource::Stats,
        };
        let s = serde_json::to_string(&v).unwrap();
        let back: MetricsView = serde_json::from_str(&s).unwrap();
        assert_eq!(back, v);
    }

    #[test]
    fn preflight_ok_matches_empty_issues() {
        let empty = PreflightReport {
            id: "i1".into(),
            ok: true,
            issues: Vec::new(),
        };
        assert!(empty.issues.is_empty() && empty.ok);
    }
}
