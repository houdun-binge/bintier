//! IPC 层：DTO、错误信封、事件、以及命令的实现体。
//!
//! 这一层**不依赖 Tauri**，因此可以：
//! - 被 `bintier-cli` 与桌面端共用（一套语义，不会两边跑偏）；
//! - 用普通 `cargo test` 覆盖，不需要起 webview。
//!
//! 桌面端只负责把这里的 `Backend` 方法包成 `#[tauri::command]`。

pub mod backend;
pub mod collector;
pub mod dispatch;
pub mod dto;
pub mod error;
pub mod events;
pub mod share;
pub mod tail;

pub use backend::{default_listeners, human_rate, Backend};
/// 内核下载进度负载（下载命令的进度事件 payload）。
pub use bin_kernel::KernelProgress;
pub use collector::{
    Collector, CollectorStats, EventSink, FnSink, Merger, StatsSnapshot, DEFAULT_MERGE_WINDOW,
    DEFAULT_TICK,
};
pub use dispatch::{dispatch, dispatch_str, COMMANDS};
pub use dto::{
    AclRuleView, AddServerInput, AddServiceInput, ApplyAclView, CreateInstanceInput,
    DashboardInstance, DashboardSampling, DashboardTotals, DashboardView, DiagnosticsView,
    DownloadKernelInput, ImportKernelInput, InstanceDetailView, InstanceView, KernelView, LogTail, MemberInviteView,
    MemberView, MetricsSample, MetricsView, NetworkView, NodeView, PreflightIssue,
    PreflightReport, PurgeEventsView, RemoteKernelView, RoutesView, RunningView, ServerView,
    ServiceView, SettingsView, ShareLinkView, SystemView, TimelineEntry, TopologyView,
    UpdateInstanceInput, UpdateServerInput, UpdateServiceInput, UpdateSettingsInput,
    UpsertAclRuleInput, UpsertMemberInput, UpsertNetworkInput, VerifyView,
};
pub use error::{code, IpcError};
pub use events::{AppEvent, EVENT_CHANNEL};
