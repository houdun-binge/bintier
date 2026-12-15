//! Tauri 命令层。
//!
//! 每个命令都是**三行以内**：取状态 → 调 `Backend` → 返回。所有判断都在
//! `bin-ipc` 里，这里一旦出现 `if`，说明语义放错了层。
//!
//! 约定：
//! - 返回值一律 `Result<T, IpcError>`，前端拿到的是 `{code, message, hint}`；
//! - 参数用 camelCase（Tauri 2 默认把 JS 的 `instanceId` 映射到 `instance_id`）；
//! - 不在这里 `spawn` 子进程、不在这里读磁盘。

use tauri::{Emitter, Manager, State};

use bin_config::ListenersSection;
use bin_ipc::{
    AclRuleView, AddServerInput, AddServiceInput, ApplyAclView, CreateInstanceInput,
    DashboardView, DiagnosticsView, DownloadKernelInput, ImportKernelInput, InstanceDetailView, InstanceView,
    IpcError, KernelProgress, KernelView, LogTail, MemberInviteView, MemberView, MetricsView,
    NetworkView, NodeView, PreflightReport, PurgeEventsView, RemoteKernelView, RoutesView,
    ServerView, ServiceView, SettingsView, ShareLinkView, SystemView, TopologyView,
    UpdateInstanceInput, UpdateServerInput, UpdateServiceInput, UpdateSettingsInput,
    UpsertAclRuleInput, UpsertMemberInput, UpsertNetworkInput, VerifyView,
};

use crate::AppState;

/// 通用入口：`name + JSON`，与 `bin_ipc::dispatch` 完全同一张表。
///
/// 类型化命令是糖；这条是兜底。前端新增一个按钮时如果忘了加薄壳，
/// 走这里也不会 404，且错误码与 CLI 一致。
#[tauri::command]
pub fn dispatch_cmd(
    state: State<'_, AppState>,
    name: String,
    args: Option<serde_json::Value>,
) -> Result<serde_json::Value, IpcError> {
    bin_ipc::dispatch(&state.backend, &name, args.unwrap_or_default())
}

// -- 系统 -------------------------------------------------------------------

#[tauri::command]
pub fn system_info(state: State<'_, AppState>) -> Result<SystemView, IpcError> {
    state.backend.system_info()
}

/// 设置页读全局开关（开机自启、启动恢复、日志保留）。
#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<SettingsView, IpcError> {
    state.backend.settings()
}

/// 增量保存设置。只传改动的字段，没传的保持原值。
#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    input: UpdateSettingsInput,
) -> Result<SettingsView, IpcError> {
    state.backend.update_settings(input)
}

/// 生成实例分享链接。`includeSecret = true` 时由后端读凭据并打包进链接。
#[tauri::command]
pub fn share_instance(
    state: State<'_, AppState>,
    instance_id: String,
    include_secret: Option<bool>,
) -> Result<ShareLinkView, IpcError> {
    state.backend
        .share_instance(&instance_id, include_secret.unwrap_or(false))
}

/// 新建实例对话框的默认值来源（前端不要硬编码 11010）。
#[tauri::command]
pub fn listener_defaults() -> ListenersSection {
    bin_ipc::default_listeners()
}

/// 全部服务：档案 + 目标实例的现名与运行状态。
#[tauri::command]
pub fn list_services(state: State<'_, AppState>) -> Result<Vec<ServiceView>, IpcError> {
    state.backend.services()
}

#[tauri::command]
pub fn add_service(
    state: State<'_, AppState>,
    input: AddServiceInput,
) -> Result<Vec<ServiceView>, IpcError> {
    state.backend.add_service(input)
}

#[tauri::command]
pub fn update_service(
    state: State<'_, AppState>,
    service_id: String,
    input: UpdateServiceInput,
) -> Result<Vec<ServiceView>, IpcError> {
    state.backend.update_service(&service_id, input)
}

#[tauri::command]
pub fn remove_service(
    state: State<'_, AppState>,
    service_id: String,
) -> Result<Vec<ServiceView>, IpcError> {
    state.backend.remove_service(&service_id)
}

/// 用系统自带客户端打开服务（浏览器 / mstsc / ssh / 资源管理器）。
///
/// 「拉起进程」属于平台层，这里只取档案再转交 `bin_platform::open_service`。
#[tauri::command]
pub fn open_service(
    state: State<'_, AppState>,
    service_id: String,
) -> Result<String, IpcError> {
    let s = state.backend.service(&service_id)?;
    bin_platform::open_service(s.kind.as_str(), &s.host, s.port, &s.username)
        .map_err(|e| IpcError::internal(e.to_string()))
}

/// 「复制地址」的文本：与打开逻辑共用同一份拼装规则。
#[tauri::command]
pub fn service_copy_text(
    state: State<'_, AppState>,
    service_id: String,
) -> Result<String, IpcError> {
    let s = state.backend.service(&service_id)?;
    Ok(bin_platform::service_clipboard_text(
        s.kind.as_str(),
        &s.host,
        s.port,
        &s.username,
    ))
}

// -- ACL（本机防火墙代偿） ---------------------------------------------------

#[tauri::command]
pub fn list_acl_rules(state: State<'_, AppState>) -> Result<Vec<AclRuleView>, IpcError> {
    state.backend.acl_rules()
}

#[tauri::command]
pub fn upsert_acl_rule(
    state: State<'_, AppState>,
    rule_id: Option<String>,
    input: UpsertAclRuleInput,
) -> Result<Vec<AclRuleView>, IpcError> {
    state.backend.upsert_acl_rule(rule_id.as_deref(), input)
}

#[tauri::command]
pub fn remove_acl_rule(
    state: State<'_, AppState>,
    rule_id: String,
) -> Result<Vec<AclRuleView>, IpcError> {
    state.backend.remove_acl_rule(&rule_id)
}

#[tauri::command]
pub fn preview_acl(state: State<'_, AppState>) -> Result<String, IpcError> {
    state.backend.preview_acl()
}

#[tauri::command]
pub fn apply_acl(state: State<'_, AppState>) -> Result<ApplyAclView, IpcError> {
    state.backend.apply_acl()
}

// -- 成员 ---------------------------------------------------------------

#[tauri::command]
pub fn list_members(state: State<'_, AppState>) -> Result<Vec<MemberView>, IpcError> {
    state.backend.members()
}

#[tauri::command]
pub fn upsert_member(
    state: State<'_, AppState>,
    member_id: Option<String>,
    input: UpsertMemberInput,
) -> Result<Vec<MemberView>, IpcError> {
    state.backend.upsert_member(member_id.as_deref(), input)
}

#[tauri::command]
pub fn remove_member(
    state: State<'_, AppState>,
    member_id: String,
) -> Result<Vec<MemberView>, IpcError> {
    state.backend.remove_member(&member_id)
}

#[tauri::command]
pub fn invite_member(
    state: State<'_, AppState>,
    member_id: String,
    instance_id: String,
    include_secret: Option<bool>,
) -> Result<MemberInviteView, IpcError> {
    state.backend.invite_member(
        &member_id,
        &instance_id,
        include_secret.unwrap_or(false),
    )
}

// -- 诊断 ---------------------------------------------------------------

#[tauri::command]
pub fn export_diagnostics(state: State<'_, AppState>) -> Result<DiagnosticsView, IpcError> {
    state.backend.export_diagnostics()
}

#[tauri::command]
pub fn open_diagnostics_dir(state: State<'_, AppState>) -> Result<(), IpcError> {
    let dir = state.backend.diagnostics_dir();
    bin_platform::open_folder(std::path::Path::new(&dir))
        .map_err(|e| IpcError::internal(e.to_string()))
}

/// 打开应用日志目录（`<base>/logs`）。
#[tauri::command]
pub fn open_logs_dir() -> Result<(), IpcError> {
    let dir = crate::logging::dir()
        .ok_or_else(|| IpcError::internal("日志目录未初始化（数据目录不可用）"))?;
    bin_platform::open_folder(&dir).map_err(|e| IpcError::internal(e.to_string()))
}

/// 打开 GitHub Releases 页面（更新下载入口）。
#[tauri::command]
pub fn open_releases_page() -> Result<(), IpcError> {
    bin_platform::open_url("https://github.com/houdun-binge/bintier/releases/latest")
        .map_err(|e| IpcError::internal(e.to_string()))
}

/// 当前构建是否带自动更新插件（CI 构建为 true，本地 shim 构建为 false）。
#[tauri::command]
pub fn updater_enabled() -> bool {
    cfg!(feature = "updater")
}

/// 总览页聚合。一次调用覆盖所有实例，避免前端 3N 次调用。
#[tauri::command]
pub fn dashboard_summary(
    state: State<'_, AppState>,
    fast: Option<bool>,
) -> Result<DashboardView, IpcError> {
    state.backend.dashboard(fast.unwrap_or(false))
}

// -- 实例查询 ----------------------------------------------------------------

#[tauri::command]
pub fn list_instances(state: State<'_, AppState>) -> Result<Vec<InstanceView>, IpcError> {
    state.backend.list_instances()
}

/// 按网络名聚合，供总览左侧网络栏使用。
#[tauri::command]
pub fn list_networks(state: State<'_, AppState>) -> Result<Vec<NetworkView>, IpcError> {
    state.backend.networks()
}

/// 清掉指向已删除实例的事件（不动活实例的历史）。
#[tauri::command]
pub fn purge_events(state: State<'_, AppState>) -> Result<PurgeEventsView, IpcError> {
    state.backend.purge_events()
}

/// 写一条网络档案（备注 / 网段），返回刷新后的整张网络列表。
#[tauri::command]
pub fn upsert_network(
    state: State<'_, AppState>,
    input: UpsertNetworkInput,
) -> Result<Vec<NetworkView>, IpcError> {
    state.backend.upsert_network(input)
}

/// 全部服务器节点（对端地址簿）。
#[tauri::command]
pub fn list_servers(state: State<'_, AppState>) -> Result<Vec<ServerView>, IpcError> {
    state.backend.servers()
}

/// 新增服务器节点，返回刷新后的整张列表。
#[tauri::command]
pub fn add_server(
    state: State<'_, AppState>,
    input: AddServerInput,
) -> Result<Vec<ServerView>, IpcError> {
    state.backend.add_server(input)
}

/// 按 id 更新服务器节点，返回刷新后的整张列表。
#[tauri::command]
pub fn update_server(
    state: State<'_, AppState>,
    server_id: String,
    input: UpdateServerInput,
) -> Result<Vec<ServerView>, IpcError> {
    state.backend.update_server(&server_id, input)
}

/// 按 id 删除服务器节点，返回刷新后的整张列表。
#[tauri::command]
pub fn remove_server(
    state: State<'_, AppState>,
    server_id: String,
) -> Result<Vec<ServerView>, IpcError> {
    state.backend.remove_server(&server_id)
}

#[tauri::command]
pub fn get_instance(state: State<'_, AppState>, instance_id: String) -> Result<InstanceView, IpcError> {
    state.backend.instance(&instance_id)
}

#[tauri::command]
pub fn preflight_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<PreflightReport, IpcError> {
    state.backend.preflight(&instance_id)
}

#[tauri::command]
pub fn instance_dir_path(state: State<'_, AppState>, instance_id: String) -> Result<String, IpcError> {
    state.backend.instance_dir(&instance_id)
}

// -- 实例写操作 --------------------------------------------------------------

#[tauri::command]
pub fn create_instance(
    state: State<'_, AppState>,
    input: CreateInstanceInput,
) -> Result<InstanceView, IpcError> {
    state.backend.create_instance(input)
}

#[tauri::command]
pub fn update_instance(
    state: State<'_, AppState>,
    instance_id: String,
    patch: UpdateInstanceInput,
) -> Result<InstanceView, IpcError> {
    state.backend.update_instance(&instance_id, patch)
}

#[tauri::command]
pub fn remove_instance(state: State<'_, AppState>, instance_id: String) -> Result<(), IpcError> {
    state.backend.remove_instance(&instance_id)
}

#[tauri::command]
pub fn start_instance(state: State<'_, AppState>, instance_id: String) -> Result<InstanceView, IpcError> {
    state.backend.start_instance(&instance_id)
}

#[tauri::command]
pub fn stop_instance(state: State<'_, AppState>, instance_id: String) -> Result<InstanceView, IpcError> {
    state.backend.stop_instance(&instance_id)
}

#[tauri::command]
pub fn restart_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<InstanceView, IpcError> {
    state.backend.restart_instance(&instance_id)
}

// -- 内核 -------------------------------------------------------------------

#[tauri::command]
pub fn list_kernels(state: State<'_, AppState>) -> Result<Vec<KernelView>, IpcError> {
    state.backend.list_kernels()
}

#[tauri::command]
pub fn probe_kernel(state: State<'_, AppState>, version: String) -> Result<Vec<String>, IpcError> {
    state.backend.probe_kernel(&version)
}

#[tauri::command]
pub fn import_kernel(
    state: State<'_, AppState>,
    input: ImportKernelInput,
) -> Result<KernelView, IpcError> {
    state.backend.import_kernel(input)
}

#[tauri::command]
pub fn verify_kernel(state: State<'_, AppState>, version: String) -> Result<VerifyView, IpcError> {
    state.backend.verify_kernel(&version)
}

/// 设为全局默认内核（新建实例继承）。返回刷新后的系统视图。
#[tauri::command]
pub fn set_default_kernel(state: State<'_, AppState>, version: String) -> Result<SystemView, IpcError> {
    state.backend.set_default_kernel(&version)
}

/// 卸载内核（bundled / 默认 / 被占用时拒绝），返回刷新后的内核列表。
#[tauri::command]
pub fn uninstall_kernel(state: State<'_, AppState>, version: String) -> Result<Vec<KernelView>, IpcError> {
    state.backend.uninstall_kernel(&version)
}

/// 列出远端可下载内核。
///
/// **必须是 `async` + `spawn_blocking`**：目录抓取是阻塞网络 IO，同步命令会在
/// Tauri 主线程执行；网络慢或不可达时，校验/设默认等其它命令都会一起排队，
/// 界面看起来像卡死。
#[tauri::command]
pub async fn list_remote_kernels(
    state: State<'_, AppState>,
) -> Result<Vec<RemoteKernelView>, IpcError> {
    let backend = std::sync::Arc::clone(&state.backend);
    tauri::async_runtime::spawn_blocking(move || backend.list_remote_kernels())
        .await
        .map_err(|e| IpcError::internal(format!("远端内核目录任务异常退出: {e}")))?
}

/// 内核下载进度事件：阶段 + 字节数。前端内核中心订阅后画进度条。
pub const KERNEL_PROGRESS_EVENT: &str = "bintier://kernel-progress";

/// 下载并安装内核。
///
/// **必须是 `async`**：Tauri 2 里同步命令在主线程执行，32MB 下载会把窗口
/// 和消息循环一起冻结（用户看到的就是「点下载卡住」）。异步命令由 Tauri
/// 丢到线程池，UI 保持响应，进度靠 `bintier://kernel-progress` 事件推送。
#[tauri::command]
pub async fn download_kernel(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    input: DownloadKernelInput,
) -> Result<KernelView, IpcError> {
    let backend = std::sync::Arc::clone(&state.backend);
    // 下载本身是阻塞 IO（curl 子进程 + 解压），放到阻塞线程池里跑。
    tauri::async_runtime::spawn_blocking(move || {
        let sink = move |p: KernelProgress| {
            // 事件要发到 webview，仍在后台线程里做，emit 本身是线程安全的。
            let _ = app.emit(KERNEL_PROGRESS_EVENT, &p);
        };
        backend.download_kernel(input, Some(&sink))
    })
    .await
    .map_err(|e| IpcError::internal(format!("下载任务异常退出: {e}")))?
}

// -- 观测 -------------------------------------------------------------------

/// 详情页一次拿全（metrics + topology + node），一次采样共用。
#[tauri::command]
pub fn instance_detail(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<InstanceDetailView, IpcError> {
    state.backend.instance_detail(&instance_id)
}

#[tauri::command]
pub fn instance_metrics(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<MetricsView, IpcError> {
    state.backend.metrics(&instance_id)
}

#[tauri::command]
pub fn instance_topology(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<TopologyView, IpcError> {
    state.backend.topology(&instance_id)
}

#[tauri::command]
pub fn instance_node(state: State<'_, AppState>, instance_id: String) -> Result<NodeView, IpcError> {
    state.backend.node(&instance_id)
}

#[tauri::command]
pub fn instance_routes(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<RoutesView, IpcError> {
    state.backend.routes(&instance_id)
}

#[tauri::command]
pub fn instance_log(
    state: State<'_, AppState>,
    instance_id: String,
    lines: Option<usize>,
) -> Result<LogTail, IpcError> {
    state.backend.log_tail(&instance_id, lines)
}

/// 退出程序。
///
/// Windows 托盘菜单在任务栏折叠区里可能很难点，顶栏给一个等价入口。
/// 走 `tray::quit_stopping_all`：先停所有运行中实例再退，与托盘「退出」同一条路。
#[tauri::command]
pub fn quit_app(app: tauri::AppHandle) {
    crate::logging::log("INFO", "用户退出程序（托盘/顶栏）");
    crate::tray::quit_stopping_all(&app);
}

/// 关窗询问框选「最小化到托盘」：只藏窗口，实例照跑。
#[tauri::command]
pub fn hide_main_window(app: tauri::AppHandle) {
    crate::tray::hide_to_tray(&app);
}

/// 关窗询问框选「退出并关闭所有实例」：优雅停完实例再退出。
#[tauri::command]
pub fn quit_and_stop_all(app: tauri::AppHandle) {
    crate::tray::quit_stopping_all(&app);
}

/// 以管理员身份重启 BinTier（UAC）。TUN 组网必须提权，这是给 E5001 的逃生口。
///
/// 成功后本进程自行退出，把位置让给新的提升实例——Job Object 会收走
/// 未分离的内核，避免双开抢端口。
#[tauri::command]
pub fn restart_elevated(app: tauri::AppHandle) -> Result<(), IpcError> {
    crate::logging::log("INFO", "请求以管理员身份重启");
    // 带上自己的 PID：新进程要先等我们退出才能拿单实例锁（见 main.rs）。
    let marker = format!("{}{}", crate::TAKEOVER_PID_ARG, std::process::id());
    bin_platform::relaunch_elevated_with_args(&[marker.as_str()]).map_err(|e| {
        IpcError::fault(bin_state::FaultCode::PermissionRequired).with_detail(e.to_string())
    })?;
    // 用 Tauri 退出而不是 process::exit：后者不关窗口，任务栏会留幽灵条目。
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        // 托盘会拦 CloseRequested，退出前必须先表明意图。
        if let Some(f) = app.try_state::<crate::tray::QuitFlag>() {
            f.set();
        }
        app.exit(0);
    });
    Ok(())
}
// -- 可达性探测 --------------------------------------------------------------

/// 探测目标：id 只用于回传对应关系，前端拿它匹配列表项。
#[derive(serde::Deserialize)]
pub struct ProbeTarget {
    pub id: String,
    pub host: String,
    pub port: u16,
}

#[derive(serde::Serialize)]
pub struct ProbeOutcome {
    pub id: String,
    pub ok: bool,
    pub latency_ms: u32,
}

/// 批量 TCP 建连探测（并发）。
///
/// 只做三次握手，不发应用层数据，所以对 SSH/RDP 这类协议也没有副作用。
/// 超时压到 1.5s：地址簿是给人看的，宁可标「不可达」也不要让界面等太久。
#[tauri::command]
pub fn probe_endpoints(targets: Vec<ProbeTarget>) -> Vec<ProbeOutcome> {
    use std::net::{TcpStream, ToSocketAddrs};
    use std::time::{Duration, Instant};

    std::thread::scope(|scope| {
        let handles: Vec<_> = targets
            .into_iter()
            .map(|t| {
                scope.spawn(move || {
                    let started = Instant::now();
                    let ok = (t.host.as_str(), t.port)
                        .to_socket_addrs()
                        .ok()
                        .and_then(|mut it| it.next())
                        .map(|addr| TcpStream::connect_timeout(&addr, Duration::from_millis(1500)).is_ok())
                        .unwrap_or(false);
                    ProbeOutcome {
                        id: t.id,
                        ok,
                        latency_ms: if ok { started.elapsed().as_millis() as u32 } else { 0 },
                    }
                })
            })
            .collect();
        handles.into_iter().filter_map(|h| h.join().ok()).collect()
    })
}