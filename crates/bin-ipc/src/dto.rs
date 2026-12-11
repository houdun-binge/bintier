//! 前端 DTO。
//!
//! 与内部模型（`InstanceConfig` / `InstanceStatus` / `KernelManifest`）分开是刻意的：
//! 内部模型会随时重构，而 DTO 一旦发给前端就是**契约**。字段只增不改，
//! 改语义必须换名（例如 `health_label` 而不是改 `health` 的含义）。
//!
//! 另外所有 DTO 都不含密钥：`secret_ref` 只折算成 `has_secret: bool`。

use bin_config::{AdvancedFlags, InstanceKind, ListenersSection, PeerEntry, ProxyNetwork};
use bin_rpc::{NodeInfo, RouteInfo};
use bin_state::{Health, InstanceState, InstanceStatus, MetricsTick, PeerSnapshot, Rate, TopologyDiff};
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
    /// `kind = proxy` 的本机 SOCKS5 端口；其他 kind 为 None。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub socks5_port: Option<u16>,
    /// EasyTier `[flags]` 高级开关（低延迟优先 / 私有模式 / KCP…）。
    #[serde(default)]
    pub advanced: AdvancedFlags,

    pub status: InstanceStatus,
    /// 落盘事件流里该实例的最后一条事件时间（毫秒）。
    ///
    /// 侧栏的「x 秒前」用它，不用 `status.since` —— 原因同
    /// [`DashboardInstance::last_event_at_ms`]：`since` 在跨进程时会被填成当前时间。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_event_at_ms: Option<u64>,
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
    /// `kind = proxy` 时的本机 SOCKS5 监听端口；其他 kind 忽略。
    #[serde(default)]
    pub socks5_port: Option<u16>,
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
    /// `Some(端口)` = 设置（proxy 模式必填）；`Some(0)` = 清除；
    /// `None` = 不改动。
    #[serde(default)]
    pub socks5_port: Option<u16>,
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
    /// 正在（或将要）使用这个内核的实例名。内核中心的「占用」提示与卸载守卫都靠它。
    #[serde(default)]
    pub used_by: Vec<String>,
    /// 是否为全局默认内核（新建实例继承它）。
    #[serde(default)]
    pub is_default: bool,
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

/// 远端可下载内核（GitHub Releases 目录）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RemoteKernelView {
    pub version: String,
    /// `stable` / `prerelease`。
    pub channel: String,
    /// GitHub tag，如 `v2.6.4`。
    pub tag: String,
    pub published_at: String,
    pub asset_name: String,
    pub asset_size: u64,
    pub download_url: String,
    pub html_url: String,
    /// 本机是否已装同版本。
    pub installed: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadKernelInput {
    /// 要下载的版本号，如 `2.6.4`。必须在 `list_remote_kernels` 结果里出现过。
    pub version: String,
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

/// 详情页一次拿全的三个视图。
///
/// 前端原先分别调 `instance_metrics` / `instance_topology` / `instance_node`，
/// 而 metrics 与 topology 各自又会采样一次——同一个 1.5s 周期里最多四个
/// `easytier-cli` 子进程排在同一把全局锁上。合成一条后 metrics 与 topology
/// 共用同一份采样，子进程减半，且数据来自同一时刻。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstanceDetailView {
    pub metrics: MetricsView,
    pub topology: TopologyView,
    /// 读不到 node 不算失败：详情页其余部分照常展示。
    pub node: Option<NodeView>,
}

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
// 仪表盘（总览页）
// ---------------------------------------------------------------------------

/// 单个实例在总览页的投影。
///
/// 比 [`InstanceView`] 轻：不带配置细节（listeners / advanced / peers 列表），
/// 只带「一眼要看到的东西」+ 采样新鲜度。总览页一次拿全量，不再逐个实例
/// 调 `metrics` / `topology` / `node`（那是 3N 次调用、N 次子进程）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DashboardInstance {
    pub id: String,
    pub name: String,
    pub kind: InstanceKind,
    pub state: InstanceState,
    pub state_label: String,
    pub health: Health,
    pub health_label: String,
    pub network_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ipv4: Option<String>,

    /// `kind = proxy` 的本机 SOCKS5 端口；卡片角标与「复制代理地址」用。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub socks5_port: Option<u16>,

    /// 远端节点分项计数（`local` 成本不计入，与拓扑 diff 口径一致）。
    pub online: usize,
    pub p2p: usize,
    pub relay: usize,
    pub unknown: usize,

    pub rate: Rate,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_latency_ms: Option<f64>,
    /// 流量来源。`stats` 之外都是估算，总览必须标注。
    pub traffic_source: bin_instance::TrafficSource,

    pub since: String,
    /// 该实例在事件流里的最后一条事件时间（毫秒）。
    ///
    /// 卡片上的「x 分钟前停止」必须用它，不能用 `since`：`Manager` 的状态缓存是
    /// **内存态**，跨进程读取时 `since` 会被填成「现在」，算相对时间永远是
    /// 「1 秒前停止」。事件流是落盘的，跨进程、跨重启都还在。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_event_at_ms: Option<u64>,
    pub restart_count: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fault: Option<FaultCodeType>,
    /// 与其它实例虚拟 IP 重复的数量。
    pub conflict_count: usize,

    /// 最近一次采样距今毫秒。`has_data == false` 时为 0。
    pub stale_ms: u64,
    /// 是否采到过数据。`false` 时前端显示「等待采样」，不能显示 0 B/s。
    pub has_data: bool,
}

/// `FaultCode` 的公开别名：DTO 里出现的是错误码（`E1001`），不是内部枚举细节。
pub type FaultCodeType = bin_state::FaultCode;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct DashboardTotals {
    pub instances: usize,
    pub running: usize,
    /// 非运行态（含已停止 / 已创建 / 异常）。
    pub idle: usize,
    pub faulted: usize,
    pub degraded: usize,
    pub online: usize,
    pub p2p: usize,
    pub relay: usize,
    pub unknown: usize,
    /// 各实例瞬时速率之和。**近似值**：各实例采样时刻不同，前端必须标 `≈`。
    pub tx_bps: u64,
    pub rx_bps: u64,
    /// 按在线节点数加权的平均延迟；无权重时退化为算术平均。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avg_latency_ms: Option<f64>,
    /// 吞吐为估算值的实例数（`traffic_source != stats`）。
    pub estimated: usize,
    /// 参与虚拟 IP 冲突的实例数。
    pub conflicts: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DashboardSampling {
    /// 本轮真正触发了采样的实例数（正常情况下应接近 0：采集线程已按 1Hz 填环）。
    pub sampled: usize,
    /// 直接复用环形缓冲的实例数。
    pub cached: usize,
    /// 采样失败数（单实例失败不冒泡，只在卡片上体现为「数据滞后」）。
    pub failed: usize,
    /// 未采样：未运行，或仍在启动宽限内。
    pub skipped: usize,
    /// 本轮是否为 fast 模式（只读缓存，不采样）。
    pub fast: bool,
}

/// 事件流条目：一条「刚刚发生了什么」。
///
/// 它不是日志（日志在实例目录里，按行看），只记用户需要知道的四类事：
/// 状态迁移、故障与恢复、启停、配置变更。目的是回答两个问题：
/// **刚才是什么让实例停了**，以及 **谁把它自己拉起来了**。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TimelineEntry {
    pub at_ms: u64,
    /// `info` / `warn` / `error`
    pub level: String,
    /// `lifecycle`（新建/启停/删除/改配置）、`fault`（故障与恢复）、`system`
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance_id: Option<String>,
    /// 事件发生时的实例名。实例被删后仍然保留 —— 否则那条「已删除」就没有主语。
    pub instance_name: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DashboardView {
    pub generated_at_ms: u64,
    pub instances: Vec<DashboardInstance>,
    pub totals: DashboardTotals,
    pub sampling: DashboardSampling,
    /// 最近事件，**新→旧**。前端直接顺序渲染，不用再排。
    #[serde(default)]
    pub recent: Vec<TimelineEntry>,
    /// 指向已删除实例的事件条数。前端据此决定是否露出「清理」入口：
    /// 为 0 时不该出现一个点了没反应的按钮。
    #[serde(default)]
    pub orphan_events: usize,
}

/// 清理失效事件的结果。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PurgeEventsView {
    pub removed: usize,
    pub kept: usize,
}

/// 一个「网络」：同一 EasyTier 网络下的全部实例。
///
/// 聚合键是 `network.name`。**注意**：EasyTier 用 name + secret 共同标识网络，
/// 而 secret 在本地是逐实例的 DPAPI 引用（`dpapi:inst:<id>`），彼此不可比，
/// 所以这里只能按名字分组 —— 同名不同密钥的两组会被合并成一组。等 secret
/// 有了可比较的指纹（哈希前缀）再收紧口径。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NetworkView {
    /// 分组键。空网络名用空串，前端按空串显示「未命名网络」。
    pub key: String,
    pub name: String,
    /// 该网络下的实例 id，按实例名排序。
    pub instance_ids: Vec<String>,
    pub total: usize,
    pub running: usize,
    /// 网络档案里的备注（没有档案时为空白）。
    #[serde(default)]
    pub note: String,
    /// 网络档案里规划的网段（`a.b.c.d/len`），没有则为 `null`。
    #[serde(default)]
    pub cidr: Option<String>,
}

/// 写一条网络档案。`note` 为空串即清空；`cidr` 为空串 / `null` 即清空。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpsertNetworkInput {
    /// 网络名，必须与实例里的 `network.name` 一致（大小写敏感）。
    pub name: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub cidr: Option<String>,
}

/// 一条服务器节点档案（对端地址簿）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerView {
    pub id: String,
    pub name: String,
    /// 对端地址，形如 `tcp://host:port`。
    pub addr: String,
    #[serde(default)]
    pub note: String,
    pub created_at: String,
    pub updated_at: String,
}

/// 新增服务器节点。备注可空。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AddServerInput {
    /// 显示名，全局唯一（重名报错）。
    pub name: String,
    /// 对端地址，形如 `tcp://host:port`。
    pub addr: String,
    #[serde(default)]
    pub note: String,
}

/// 更新服务器节点（全量替换字段；`note` 空串即清空）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateServerInput {
    pub name: String,
    pub addr: String,
    #[serde(default)]
    pub note: String,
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

/// 设置页读到的全局开关。
///
/// 只放**真的会改变行为**的字段：theme / locale 还没有对应的界面能力，
/// 放进来只会让设置页出现两个点了没反应的开关。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SettingsView {
    pub auto_start: bool,
    pub resume_on_launch: bool,
    pub log_retain_days: u32,
    pub base_dir: String,
    pub app_version: String,
    pub platform: String,
    pub default_kernel_version: String,
}

/// 修改设置。字段缺省 = 不改，避免前端每次都要回传整张表。
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettingsInput {
    #[serde(default)]
    pub auto_start: Option<bool>,
    #[serde(default)]
    pub resume_on_launch: Option<bool>,
    #[serde(default)]
    pub log_retain_days: Option<u32>,
}

/// ACL 规则（本机 Windows 防火墙代偿）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AclRuleView {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub action: bin_config::AclAction,
    pub direction: bin_config::AclDirection,
    pub protocol: bin_config::AclProtocol,
    #[serde(default)]
    pub local_port: Option<u16>,
    pub remote_cidr: String,
    #[serde(default)]
    pub note: String,
    /// `tcp/8080` / `udp/*` / `any`，列表展示用。
    pub port_label: String,
    pub created_at: String,
    pub updated_at: String,
}

/// 新增 / 更新 ACL 规则。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertAclRuleInput {
    pub name: String,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    pub action: bin_config::AclAction,
    pub direction: bin_config::AclDirection,
    pub protocol: bin_config::AclProtocol,
    #[serde(default)]
    pub local_port: Option<u16>,
    pub remote_cidr: String,
    #[serde(default)]
    pub note: String,
}

fn default_enabled() -> bool {
    true
}

/// 应用结果：实际写入条数 + 本次执行的脚本（透明展示，便于排查）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApplyAclView {
    pub applied: usize,
    pub script: String,
}

/// 本地成员簿里的一位成员。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MemberView {
    pub id: String,
    pub name: String,
    pub role: bin_config::MemberRole,
    #[serde(default)]
    pub instance_id: Option<String>,
    /// 绑定实例的现名；未绑定或实例已删为空串。
    #[serde(default)]
    pub instance_name: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub last_invited_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// 新增 / 更新成员。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertMemberInput {
    pub name: String,
    pub role: bin_config::MemberRole,
    #[serde(default)]
    pub instance_id: Option<String>,
    #[serde(default)]
    pub note: String,
}

/// 邀请结果：链接 + 刷新后的整张成员表（最近邀请时间已更新）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MemberInviteView {
    pub link: String,
    pub includes_secret: bool,
    pub members: Vec<MemberView>,
}

/// 诊断包导出结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiagnosticsView {
    pub path: String,
    pub files: usize,
    pub bytes: u64,
}

/// 一条服务：虚拟网内某个可访问端点的书签。
///
/// `instance_name` / `instance_running` 是**连接信息**而不是档案本体：
/// 实例改名或删除时服务档案不动，列表按 id 现查，查不到就显示「实例已删除」。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServiceView {
    pub id: String,
    pub name: String,
    pub kind: bin_config::ServiceKind,
    pub instance_id: String,
    pub instance_name: String,
    pub instance_running: bool,
    pub host: String,
    pub port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub note: String,
    /// 展示用 `host:port`（custom 且端口 0 时只有 host）。
    pub address: String,
    pub created_at: String,
    pub updated_at: String,
}

/// 新增服务。`port = 0` 只对 custom 合法。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddServiceInput {
    pub name: String,
    pub kind: bin_config::ServiceKind,
    pub instance_id: String,
    pub host: String,
    pub port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub note: String,
}

/// 全量更新服务（字段全带，避免「只想改端口」时漏字段）。
pub type UpdateServiceInput = AddServiceInput;

/// 一条分享链接。链接本身由后端拼（含密钥时要读平台凭据），前端只展示。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShareLinkView {
    pub link: String,
    /// 链接里是否真的带了密钥。前端据此显示「对方不用再问密钥」的提示。
    pub includes_secret: bool,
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
            socks5_port: None,
            dhcp: false,
            hostname: "bintier-home".into(),
            listeners: ListenersSection::default(),
            peers: vec![PeerEntry {
                uri: "tcp://public.easytier.cn:11010".into(),
            }],
            proxy_networks: Vec::new(),
            advanced: Default::default(),
            last_event_at_ms: None,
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
