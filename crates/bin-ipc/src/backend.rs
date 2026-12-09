//! 命令层的**唯一**实现体。Tauri 命令只是这里的薄壳。
//!
//! 这样分层的好处很直接：命令逻辑可以脱离 webview 单测，CLI 也能复用同一套
//! 语义（`bintier-cli` 与 `invoke` 不会各写一份，然后慢慢跑偏）。
//!
//! 并发模型：`Backend` 由 `Arc` 共享，内部 `Mutex` 串行化所有操作。
//! `easytier-cli` 调用是**阻塞子进程**，1Hz 轮询 + 用户点按钮会撞在一起，
//! 串行反而是想要的语义（同一实例的 start/stop 天然互斥）。

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use bin_config::time::now_iso8601;
use bin_config::{
    BinPaths, InstanceConfig, InstanceKind, KernelChannel, ListenersSection, PeerEntry, ProxyNetwork,
};
use bin_instance::{detect_subnet_conflicts, InstanceManager};
use bin_kernel::KernelVersion;
use bin_state::{FaultCode, InstanceStatus, MetricsRing, MetricsTick, Rate, DEFAULT_CAPACITY};

use crate::dto::{
    CreateInstanceInput, ImportKernelInput, InstanceView, KernelView, LogTail, MetricsSample,
    MetricsView, NodeView, PreflightIssue, PreflightReport, RoutesView, RunningView, SystemView,
    TopologyView, UpdateInstanceInput, VerifyView,
};
use crate::error::{code, IpcError};
use crate::events::AppEvent;
use crate::tail::{self, DEFAULT_LINES};

/// 停止实例时留给内核的宽限时间。
const STOP_GRACE_MS: u64 = 1_500;

/// 启动后头几秒内核 RPC 端口未必就绪，此刻采样只会制造
/// 「内部错误」故障事件与假 Degraded 状态，先静默跳过。
const RPC_GRACE_MS: u64 = 3_000;

pub struct Backend {
    inner: Mutex<Inner>,
    /// `true` = 分离式拉起（CLI）：内核不随本进程退出被 Job 收割。
    /// `false` = 宿主强绑定（桌面壳）：宿主被强杀时内核一起走。
    detach_children: bool,
}

struct Inner {
    mgr: InstanceManager,
    /// 每个实例一条 1Hz 环形缓冲（容量 300 = 5 分钟）。
    metrics: BTreeMap<String, MetricsRing>,
    /// 上次推送过的状态，用来把「1Hz 采样」压成「状态变化事件」。
    last_pushed: BTreeMap<String, InstanceStatus>,
    /// 每个实例本次启动的时间戳（ms），用于启动宽限判断。
    started_at: BTreeMap<String, u64>,
}

impl Backend {
    /// 宿主强绑定模式（桌面壳默认）：进程树绑 Job，宿主退内核走。
    pub fn new(paths: BinPaths) -> Result<Self, IpcError> {
        Self::with_options(paths, false)
    }

    /// 分离式模式（CLI `instance start` / `ipc call start_instance`）：
    /// 内核独立存活，靠落盘 pid 做 status / stop。
    pub fn new_detached(paths: BinPaths) -> Result<Self, IpcError> {
        Self::with_options(paths, true)
    }

    fn with_options(paths: BinPaths, detach_children: bool) -> Result<Self, IpcError> {
        let mgr = InstanceManager::new(paths).map_err(IpcError::from)?;
        Ok(Self {
            detach_children,
            inner: Mutex::new(Inner {
                mgr,
                metrics: BTreeMap::new(),
                last_pushed: BTreeMap::new(),
                started_at: BTreeMap::new(),
            }),
        })
    }

    /// 使用默认根目录 `~/.bintier`。
    pub fn from_env() -> Result<Self, IpcError> {
        let paths = BinPaths::resolve().map_err(IpcError::from)?;
        Self::new(paths)
    }

    /// 中毒恢复：某个命令 panic 不应该让整个应用永久不可用。
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    // -- 系统 ---------------------------------------------------------------

    pub fn system_info(&self) -> Result<SystemView, IpcError> {
        let inner = self.lock();
        let global = inner.mgr.store().global().map_err(IpcError::from)?;
        let instances = inner.mgr.list().map_err(IpcError::from)?;
        let running = inner.mgr.running_ids().len();
        let strength = inner.mgr.secret_strength();

        Ok(SystemView {
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            platform: bin_kernel::current_os().to_string(),
            base_dir: inner.mgr.paths().base().display().to_string(),
            elevated: bin_platform::is_elevated(),
            secret_strength: if strength.is_weak() {
                "weak_file".to_string()
            } else {
                "os_protected".to_string()
            },
            default_kernel_version: global.default_kernel_version,
            recommended_kernel_version: global.recommended_kernel_version,
            kernel_download_enabled: global.kernel_download_enabled,
            instance_count: instances.len(),
            running_count: running,
        })
    }

    // -- 实例查询 ------------------------------------------------------------

    pub fn list_instances(&self) -> Result<Vec<InstanceView>, IpcError> {
        let inner = self.lock();
        let all = inner.mgr.list().map_err(IpcError::from)?;
        let conflicts = detect_subnet_conflicts(&all);
        let mut out = Vec::with_capacity(all.len());
        for cfg in &all {
            let status = inner
                .mgr
                .status(&cfg.id)
                .unwrap_or_else(|_| InstanceStatus::new(&cfg.id, &cfg.kernel_version, now_iso8601()));
            out.push(inner.build_view(cfg, &status, &conflicts));
        }
        Ok(out)
    }

    pub fn instance(&self, id: &str) -> Result<InstanceView, IpcError> {
        let inner = self.lock();
        inner.view(id)
    }

    pub fn preflight(&self, id: &str) -> Result<PreflightReport, IpcError> {
        let inner = self.lock();
        let issues = inner.mgr.preflight(id).map_err(IpcError::from)?;
        Ok(PreflightReport {
            id: id.to_string(),
            ok: issues.is_empty(),
            issues: issues.iter().map(|f| issue_of(*f)).collect(),
        })
    }

    // -- 实例写操作 ----------------------------------------------------------

    pub fn create_instance(&self, input: CreateInstanceInput) -> Result<InstanceView, IpcError> {
        let mut inner = self.lock();

        let mut cfg = InstanceConfig::new(&input.name);
        if let Some(kind) = input.kind {
            cfg.kind = kind;
        }
        if let Some(v) = input.kernel_version.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
            cfg.kernel_version = v.to_string();
        }
        cfg.network.name = input
            .network_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&input.name)
            .to_string();
        cfg.network.ipv4 = normalize_ip(input.ipv4.as_deref());
        cfg.network.dhcp = input.dhcp;
        if let Some(l) = input.listeners {
            cfg.listeners = l;
        }
        cfg.peers = parse_peers(&input.peers);
        cfg.proxy_networks = parse_proxies(&input.proxy_networks);
        if let Some(a) = input.advanced {
            cfg.advanced = a;
        }

        // Relay 型不许带 ipv4：这里直接纠正，而不是留给 validate 报错。
        if cfg.kind == InstanceKind::Relay {
            cfg.network.ipv4 = None;
        }

        let created = inner
            .mgr
            .create(cfg, &input.secret)
            .map_err(IpcError::from)?;
        let status = inner
            .mgr
            .status(&created.id)
            .map_err(IpcError::from)?;
        let conflicts = detect_subnet_conflicts(&inner.mgr.list().unwrap_or_default());
        Ok(inner.build_view(&created, &status, &conflicts))
    }

    /// 部分更新。运行中的实例一律拒绝——改配置必须重启内核才生效，
    /// 静默「改完不生效」比报错更坏。
    pub fn update_instance(
        &self,
        id: &str,
        patch: UpdateInstanceInput,
    ) -> Result<InstanceView, IpcError> {
        let mut inner = self.lock();
        if inner.mgr.is_running(id) {
            return Err(IpcError::busy_running(id));
        }

        let mut cfg = inner.mgr.get(id).map_err(IpcError::from)?;

        if let Some(name) = patch.name.as_deref() {
            cfg.name = name.trim().to_string();
        }
        if let Some(net) = patch.network_name.as_deref() {
            cfg.network.name = net.trim().to_string();
        }
        if let Some(kind) = patch.kind {
            cfg.kind = kind;
            if kind == InstanceKind::Relay {
                cfg.network.ipv4 = None;
            }
        }
        // `Some("")` 表示清空，`None` 表示不动。
        if let Some(ip) = patch.ipv4.as_deref() {
            cfg.network.ipv4 = normalize_ip(Some(ip));
        }
        if let Some(dhcp) = patch.dhcp {
            cfg.network.dhcp = dhcp;
        }
        if let Some(v) = patch.kernel_version.as_deref() {
            let v = v.trim();
            if !v.is_empty() && v != cfg.kernel_version {
                let parsed = KernelVersion::parse(v).map_err(IpcError::from)?;
                if !inner.mgr.kernels().is_installed(&parsed) {
                    return Err(IpcError::fault(FaultCode::KernelMissing)
                        .with_detail(format!("kernel {v} is not installed")));
                }
                cfg.kernel_version = v.to_string();
            }
        }
        if let Some(l) = patch.listeners {
            cfg.listeners = l;
        }
        if let Some(peers) = patch.peers {
            cfg.peers = parse_peers(&peers);
        }
        if let Some(nets) = patch.proxy_networks {
            cfg.proxy_networks = parse_proxies(&nets);
        }
        if let Some(a) = patch.advanced {
            cfg.advanced = a;
        }

        cfg.validate().map_err(IpcError::from)?;
        inner.mgr.store().save_instance(&cfg).map_err(IpcError::from)?;

        if let Some(secret) = patch.secret.as_deref() {
            if !secret.trim().is_empty() {
                cfg = inner
                    .mgr
                    .rotate_secret(id, secret)
                    .map_err(IpcError::from)?;
            }
        }

        let status = inner.mgr.status(id).map_err(IpcError::from)?;
        let conflicts = detect_subnet_conflicts(&inner.mgr.list().unwrap_or_default());
        Ok(inner.build_view(&cfg, &status, &conflicts))
    }

    pub fn remove_instance(&self, id: &str) -> Result<(), IpcError> {
        let mut inner = self.lock();
        inner.mgr.remove(id).map_err(IpcError::from)?;
        inner.metrics.remove(id);
        inner.last_pushed.remove(id);
        inner.started_at.remove(id);
        Ok(())
    }

    pub fn start_instance(&self, id: &str) -> Result<InstanceView, IpcError> {
        let mut inner = self.lock();
        // 前置检查先跑：让用户先看到「缺内核」而不是「启动失败」。
        // 这与「启动失败」是两件事：这里直接拒绝且不改状态机，
        // 否则一次「缺内核」会把实例永久涂红，用户补好内核还得手动清故障。
        let issues = inner.mgr.preflight(id).map_err(IpcError::from)?;
        // 冲突/密钥/内核缺失都属于硬阻断；端口占用留给启动阶段判断。
        if let Some(fatal) = issues.iter().find(|f| {
            matches!(
                f,
                FaultCode::KernelMissing
                    | FaultCode::KernelChecksumMismatch
                    | FaultCode::KernelNotExecutable
                    | FaultCode::SecretUnavailable
                    | FaultCode::SubnetConflict
            )
        }) {
            return Err(IpcError::fault(*fatal)
                .with_detail(format!("preflight(`{id}`) reported {}", fatal.code())));
        }

        inner.mgr.forget_observations(id);
        let st = inner.mgr.start(id, self.detach_children).map_err(IpcError::from)?;
        inner.metrics.insert(id.to_string(), MetricsRing::new(DEFAULT_CAPACITY));
        inner.last_pushed.insert(id.to_string(), st.clone());
        inner.started_at.insert(id.to_string(), now_ms());
        inner.view(id)
    }

    pub fn stop_instance(&self, id: &str) -> Result<InstanceView, IpcError> {
        let mut inner = self.lock();
        let st = inner
            .mgr
            .stop(id, STOP_GRACE_MS)
            .map_err(IpcError::from)?;
        inner.metrics.remove(id);
        inner.mgr.forget_observations(id);
        inner.started_at.remove(id);
        inner.last_pushed.insert(id.to_string(), st);
        inner.view(id)
    }

    pub fn restart_instance(&self, id: &str) -> Result<InstanceView, IpcError> {
        {
            let mut inner = self.lock();
            if inner.mgr.is_running(id) {
                let st = inner.mgr.stop(id, STOP_GRACE_MS).map_err(IpcError::from)?;
                inner.metrics.remove(id);
                inner.mgr.forget_observations(id);
                inner.last_pushed.insert(id.to_string(), st);
            }
        }
        self.start_instance(id)
    }

    // -- 内核 ---------------------------------------------------------------

    pub fn list_kernels(&self) -> Result<Vec<KernelView>, IpcError> {
        let inner = self.lock();
        let list = inner.mgr.kernels().list().map_err(IpcError::from)?;
        Ok(list.iter().map(|m| kernel_view(inner.mgr.paths(), m)).collect())
    }

    pub fn probe_kernel(&self, version: &str) -> Result<Vec<String>, IpcError> {
        let inner = self.lock();
        let v = KernelVersion::parse(version).map_err(IpcError::from)?;
        let caps = inner.mgr.kernels().probe(&v).map_err(IpcError::from)?;
        Ok(caps.to_vec())
    }

    pub fn import_kernel(&self, input: ImportKernelInput) -> Result<KernelView, IpcError> {
        let inner = self.lock();
        let v = KernelVersion::parse(&input.version).map_err(IpcError::from)?;
        let install = inner
            .mgr
            .kernels()
            .import_local(
                &v,
                KernelChannel::Stable,
                Path::new(&input.core_path),
                Path::new(&input.cli_path),
            )
            .map_err(IpcError::from)?;
        // 导入后立刻探测：能力指纹决定启动参数，晚探测就是晚踩坑。
        let _ = inner.mgr.kernels().probe(&v);
        let manifest = inner.mgr.kernels().install(&v).map_err(IpcError::from)?;
        let _ = install;
        Ok(kernel_view(inner.mgr.paths(), &manifest.manifest))
    }

    pub fn verify_kernel(&self, version: &str) -> Result<VerifyView, IpcError> {
        let inner = self.lock();
        let v = KernelVersion::parse(version).map_err(IpcError::from)?;
        let r = inner.mgr.kernels().verify(&v).map_err(IpcError::from)?;
        Ok(VerifyView {
            version: r.version.as_str().to_string(),
            ok: r.is_ok(),
            core_ok: r.core_ok,
            cli_ok: r.cli_ok,
            expected_core: r.expected_core,
            actual_core: r.actual_core,
            expected_cli: r.expected_cli,
            actual_cli: r.actual_cli,
        })
    }

    // -- 观测 ---------------------------------------------------------------

    pub fn metrics(&self, id: &str) -> Result<MetricsView, IpcError> {
        let mut inner = self.lock();
        // 与 topology() 一致：**按需真采一次**再读环。
        // 只读环会在采集线程没跑/没跟上时让曲线永远不动。
        let mut traffic_source = bin_instance::TrafficSource::None;
        if inner.mgr.is_running(id) {
            if let Ok(sample) = inner.mgr.sample(id) {
                traffic_source = sample.traffic_source;
                let tick = MetricsTick {
                    at_ms: now_ms(),
                    tx_bytes: sample.tx_bytes,
                    rx_bytes: sample.rx_bytes,
                    latency_ms: sample.latency_ms,
                };
                let ring = inner
                    .metrics
                    .entry(id.to_string())
                    .or_insert_with(|| MetricsRing::new(DEFAULT_CAPACITY));
                ring.push(tick);
            }
        }
        let ring = inner.metrics.get(id);
        Ok(MetricsView {
            id: id.to_string(),
            capacity: ring.map(MetricsRing::capacity).unwrap_or(DEFAULT_CAPACITY),
            samples: ring.map(|r| r.iter().copied().collect()).unwrap_or_default(),
            rate: ring.map(MetricsRing::latest_rate).unwrap_or_default(),
            avg_latency_ms: ring.and_then(MetricsRing::avg_latency),
            traffic_source,
        })
    }

    /// 采一次拓扑（会更新内部快照，并推动 `rpc_unreachable` 标记）。
    pub fn topology(&self, id: &str) -> Result<TopologyView, IpcError> {
        let mut inner = self.lock();
        let sample = inner.mgr.sample(id).map_err(IpcError::from)?;
        Ok(TopologyView {
            id: id.to_string(),
            diff: sample.diff,
            peers: inner.mgr.peers_snapshot(id),
        })
    }

    pub fn node(&self, id: &str) -> Result<NodeView, IpcError> {
        let inner = self.lock();
        let node = inner.mgr.cli_client(id)?.node().map_err(IpcError::from)?;
        Ok(NodeView(node))
    }

    pub fn routes(&self, id: &str) -> Result<RoutesView, IpcError> {
        let inner = self.lock();
        let routes = inner.mgr.cli_client(id)?.routes().map_err(IpcError::from)?;
        Ok(RoutesView(routes))
    }

    pub fn log_tail(&self, id: &str, lines: Option<usize>) -> Result<LogTail, IpcError> {
        let inner = self.lock();
        let cfg = inner.mgr.get(id).map_err(IpcError::from)?;
        let dir = inner.mgr.paths().logs_dir(&cfg.id);
        let path = latest_log(&dir)
            .ok_or_else(|| IpcError::bad_input("暂无日志", "启动实例后会自动生成日志"))?;
        let (lines, truncated) =
            tail::tail_lines(&path, lines.unwrap_or(DEFAULT_LINES)).map_err(|e| {
                IpcError::internal(format!("{}: {e}", path.display()))
            })?;
        Ok(LogTail {
            path: path.display().to_string(),
            lines,
            truncated,
        })
    }

    pub fn instance_dir(&self, id: &str) -> Result<String, IpcError> {
        let inner = self.lock();
        let cfg = inner.mgr.get(id).map_err(IpcError::from)?;
        Ok(inner.mgr.paths().instance_dir(&cfg.id).display().to_string())
    }

    // -- 轮询（由上层 1Hz 线程调用） -----------------------------------------

    /// 走一遍所有运行中实例：回收进程、采样拓扑与计数、产出增量事件。
    ///
    /// 没有运行中的实例时几乎零成本（只锁一次 + 一次空 map 遍历）。
    pub fn poll(&self) -> Vec<AppEvent> {
        let mut inner = self.lock();
        let ids = inner.mgr.running_ids();
        let mut out = Vec::new();

        for id in ids {
            // 1) 进程是否已退出
            if inner.mgr.tick(&id).is_some() {
                inner.metrics.remove(&id);
                inner.push_status(&id, &mut out);
                continue;
            }

            // 1.5) 启动宽限：内核刚拉起时 RPC 端口未必就绪，此刻采样只会
            //      制造「内部错误」故障事件与假 Degraded 状态。首次成功
            //      采样后宽限即结束（见 Ok 分支里的 remove）。
            if inner
                .started_at
                .get(&id)
                .is_some_and(|&t0| now_ms().saturating_sub(t0) < RPC_GRACE_MS)
            {
                continue;
            }

            // 2) 采样：拓扑 diff 与流量计数来自同一次 `cli peer` 调用
            let sampled = inner.mgr.sample(&id);
            match sampled {
                Ok(sample) => {
                    // 首次采样成功：结束启动宽限，下一轮起按常轨采集。
                    inner.started_at.remove(&id);
                    let tick = MetricsTick {
                        at_ms: now_ms(),
                        tx_bytes: sample.tx_bytes,
                        rx_bytes: sample.rx_bytes,
                        latency_ms: sample.latency_ms,
                    };
                    let ring = inner
                        .metrics
                        .entry(id.clone())
                        .or_insert_with(|| MetricsRing::new(DEFAULT_CAPACITY));
                    ring.push(tick);
                    let rate = ring.latest_rate();
                    let avg = ring.avg_latency();

                    inner.push_status(&id, &mut out);
                    if !sample.diff.is_empty() {
                        out.push(AppEvent::Topology {
                            id: id.clone(),
                            diff: sample.diff,
                        });
                    }
                    out.push(AppEvent::Metrics {
                        sample: MetricsSample {
                            id: id.clone(),
                            tick,
                            rate,
                            avg_latency_ms: avg,
                            traffic_source: sample.traffic_source,
                        },
                    });
                }
                Err(e) => {
                    let err = IpcError::from(e);
                    // 控制面失联时状态会从 Running 变 Degraded，必须推。
                    inner.push_status(&id, &mut out);
                    out.push(AppEvent::Fault {
                        id: id.clone(),
                        error: err,
                    });
                }
            }
        }

        out
    }
}

impl Inner {
    fn view(&self, id: &str) -> Result<InstanceView, IpcError> {
        let cfg = self.mgr.get(id).map_err(IpcError::from)?;
        let status = self.mgr.status(id).map_err(IpcError::from)?;
        let conflicts = detect_subnet_conflicts(&self.mgr.list().unwrap_or_default());
        Ok(self.build_view(&cfg, &status, &conflicts))
    }

    fn build_view(
        &self,
        cfg: &InstanceConfig,
        status: &InstanceStatus,
        conflicts: &[(String, String)],
    ) -> InstanceView {
        let running = self.mgr.running_info(&cfg.id).map(|r| RunningView {
            pid: r.pid,
            rpc_port: r.rpc_port,
            log_path: r.log_path.display().to_string(),
            job_attached: r.job_attached,
        });

        let conflicts_with = conflicts
            .iter()
            .filter_map(|(a, b)| {
                if a == &cfg.id {
                    Some(b.clone())
                } else if b == &cfg.id {
                    Some(a.clone())
                } else {
                    None
                }
            })
            .collect();

        InstanceView {
            id: cfg.id.clone(),
            name: cfg.name.clone(),
            kind: cfg.kind,
            kernel_version: cfg.kernel_version.clone(),
            network_name: cfg.network.name.clone(),
            ipv4: cfg.network.ipv4.clone(),
            dhcp: cfg.network.dhcp,
            hostname: cfg.hostname(),
            listeners: cfg.listeners.clone(),
            peers: cfg.peers.clone(),
            proxy_networks: cfg.proxy_networks.clone(),
            advanced: cfg.advanced.clone(),
            status: status.clone(),
            state_label: status.state.label().to_string(),
            health: status.health(),
            health_label: status.health_label().to_string(),
            has_secret: !cfg.network.secret_ref.trim().is_empty(),
            running,
            dir: self.mgr.paths().instance_dir(&cfg.id).display().to_string(),
            subnet_conflicts_with: conflicts_with,
        }
    }

    /// 只在状态真的变了时推 —— 否则 1Hz 轮询会变成 1Hz 重渲染。
    fn push_status(&mut self, id: &str, out: &mut Vec<AppEvent>) {
        let Ok(status) = self.mgr.status(id) else {
            return;
        };
        if self.last_pushed.get(id) == Some(&status) {
            return;
        }
        self.last_pushed.insert(id.to_string(), status.clone());
        if let Ok(view) = self.view(id) {
            out.push(AppEvent::Instance { view });
        }
    }
}

fn kernel_view(paths: &BinPaths, m: &bin_kernel::KernelManifest) -> KernelView {
    let dir = paths.kernel_dir(&m.dir_name());
    KernelView {
        version: m.version.as_str().to_string(),
        channel: m.channel_label().to_string(),
        origin: m.origin.as_str().to_string(),
        os: m.os.clone(),
        arch: m.arch.clone(),
        installed_at: m.installed_at.clone(),
        is_stable: m.is_stable(),
        modified: m.modified,
        capability_count: m.capabilities.len(),
        capabilities: m.capabilities.clone(),
        limits: m.limits.clone(),
        core_path: dir
            .join(bin_kernel::core_file_name())
            .display()
            .to_string(),
        cli_path: dir
            .join(bin_kernel::cli_file_name())
            .display()
            .to_string(),
    }
}

fn issue_of(f: FaultCode) -> PreflightIssue {
    PreflightIssue {
        code: f.code().to_string(),
        message: f.message().to_string(),
        hint: f.hint().to_string(),
    }
}

fn normalize_ip(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn parse_peers(raw: &[String]) -> Vec<PeerEntry> {
    raw.iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|uri| PeerEntry {
            uri: uri.to_string(),
        })
        .collect()
}

fn parse_proxies(raw: &[String]) -> Vec<ProxyNetwork> {
    raw.iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|cidr| ProxyNetwork {
            cidr: cidr.to_string(),
        })
        .collect()
}

/// 取目录里最新的 `core-*.log`。按文件名排序即以时间排序（时间戳在名字里）。
fn latest_log(dir: &Path) -> Option<std::path::PathBuf> {
    let mut best: Option<std::path::PathBuf> = None;
    for entry in std::fs::read_dir(dir).ok()? {
        let Ok(entry) = entry else { continue };
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("core-") || !name.ends_with(".log") {
            continue;
        }
        if best.as_ref().map(|b| &path > b).unwrap_or(true) {
            best = Some(path);
        }
    }
    best
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 供 UI 复用的默认监听端口，避免前端硬编码 11010。
pub fn default_listeners() -> ListenersSection {
    ListenersSection::default()
}

impl std::fmt::Debug for Backend {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Backend").finish_non_exhaustive()
    }
}

/// 速率单位换算（前端也用同一套，避免两边显示不同）。
pub fn human_rate(rate: Rate) -> (f64, &'static str) {
    let max = rate.tx_bps.max(rate.rx_bps) as f64;
    if max >= 1024.0 * 1024.0 {
        (max / (1024.0 * 1024.0), "MiB/s")
    } else if max >= 1024.0 {
        (max / 1024.0, "KiB/s")
    } else {
        (max, "B/s")
    }
}

#[allow(dead_code)]
const _: &str = code::INTERNAL;

#[cfg(test)]
mod tests {
    use super::*;

    fn backend() -> (Backend, std::path::PathBuf) {
        use std::sync::atomic::{AtomicU32, Ordering};
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!("bintier-ipc-{}-{}", std::process::id(), n));
        (Backend::new(BinPaths::with_base(&base)).unwrap(), base)
    }

    fn input(name: &str) -> CreateInstanceInput {
        CreateInstanceInput {
            name: name.to_string(),
            network_name: None,
            secret: "s3cret".into(),
            kind: Some(InstanceKind::Tun),
            ipv4: Some("10.126.126.10".into()),
            dhcp: false,
            kernel_version: None,
            listeners: None,
            peers: vec!["tcp://public.easytier.cn:11010".into(), "  ".into()],
            proxy_networks: vec!["192.168.1.0/24".into()],
            advanced: None,
        }
    }

    #[test]
    fn create_list_and_get() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        assert_eq!(v.name, "home-lan");
        assert_eq!(v.network_name, "home-lan");
        assert!(v.has_secret);
        assert_eq!(v.peers.len(), 1, "blank peer must be dropped");
        assert_eq!(v.proxy_networks.len(), 1);
        assert_eq!(v.kernel_version, "2.6.4");
        assert_eq!(v.state_label, "已创建");

        assert_eq!(b.list_instances().unwrap().len(), 1);
        assert_eq!(b.instance(&v.id).unwrap().id, v.id);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn create_rejects_empty_secret_with_e3002() {
        let (b, base) = backend();
        let mut inp = input("x");
        inp.secret = "   ".into();
        let err = b.create_instance(inp).unwrap_err();
        assert_eq!(err.code, FaultCode::SecretUnavailable.code());

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn tun_requires_ip() {
        let (b, base) = backend();
        let mut inp = input("no-ip");
        inp.ipv4 = None;
        let err = b.create_instance(inp).unwrap_err();
        assert_eq!(err.code, "E3001");
        assert!(err.detail.unwrap().contains("ipv4"));

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn relay_drops_ipv4_silently() {
        let (b, base) = backend();
        let mut inp = input("relay");
        inp.kind = Some(InstanceKind::Relay);
        inp.ipv4 = Some("10.126.126.9".into());
        let v = b.create_instance(inp).unwrap();
        assert!(v.ipv4.is_none(), "relay must not keep a tun address");

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn update_applies_partial_patch_and_persists() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();

        let updated = b
            .update_instance(
                &v.id,
                UpdateInstanceInput {
                    name: Some("renamed".into()),
                    ipv4: Some("10.9.9.9".into()),
                    peers: Some(vec!["tcp://1.2.3.4:11010".into()]),
                    secret: Some("rotated".into()),
                    ..Default::default()
                },
            )
            .unwrap();

        assert_eq!(updated.name, "renamed");
        assert_eq!(updated.ipv4.as_deref(), Some("10.9.9.9"));
        assert_eq!(updated.peers.len(), 1);
        assert!(updated.has_secret);

        // 落盘后再读
        let reloaded = b.instance(&v.id).unwrap();
        assert_eq!(reloaded.name, "renamed");
        assert_eq!(reloaded.peers[0].uri, "tcp://1.2.3.4:11010");

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn clearing_ipv4_is_possible() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let err = b
            .update_instance(
                &v.id,
                UpdateInstanceInput {
                    ipv4: Some(String::new()),
                    ..Default::default()
                },
            )
            .unwrap_err();
        // tun 型清空 ipv4 会被校验拦住 —— 想这么干必须先切 relay
        assert_eq!(err.code, "E3001");

        let updated = b
            .update_instance(
                &v.id,
                UpdateInstanceInput {
                    kind: Some(InstanceKind::Relay),
                    ..Default::default()
                },
            )
            .unwrap();
        assert!(updated.ipv4.is_none());

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn update_rejects_unknown_kernel() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let err = b
            .update_instance(
                &v.id,
                UpdateInstanceInput {
                    kernel_version: Some("9.9.9".into()),
                    ..Default::default()
                },
            )
            .unwrap_err();
        assert_eq!(err.code, "E1001");

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn stop_before_start_is_b1002() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let err = b.stop_instance(&v.id).unwrap_err();
        assert_eq!(err.code, code::NOT_RUNNING);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn start_without_kernel_fails_fast_with_preflight_code() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let err = b.start_instance(&v.id).unwrap_err();
        assert_eq!(err.code, "E1001");
        assert!(err.detail.is_some());

        // 前置拒绝不等于启动失败：进程根本没被拉起，状态不该被涂成 faulted。
        // UI 依据错误码弹窗，列表仍显示「已创建」，补好内核后可直接重试。
        let after = b.instance(&v.id).unwrap();
        assert_eq!(after.status.fault, None);
        assert_eq!(after.state_label, "已创建");

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn preflight_report_lists_issues() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let r = b.preflight(&v.id).unwrap();
        assert!(!r.ok);
        assert!(r.issues.iter().any(|i| i.code == "E1001"));

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn two_instances_with_same_ip_are_flagged() {
        let (b, base) = backend();
        let a = b.create_instance(input("a")).unwrap();
        let b2 = b.create_instance(input("b")).unwrap();

        let list = b.list_instances().unwrap();
        let av = list.iter().find(|v| v.id == a.id).unwrap();
        assert_eq!(av.subnet_conflicts_with, vec![b2.id.clone()]);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn remove_cleans_up() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        b.remove_instance(&v.id).unwrap();
        assert!(b.list_instances().unwrap().is_empty());
        assert_eq!(b.instance(&v.id).unwrap_err().code, code::NOT_FOUND);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn system_info_reports_stable_default() {
        let (b, base) = backend();
        let s = b.system_info().unwrap();
        assert_eq!(s.default_kernel_version, "2.6.4");
        assert_eq!(s.recommended_kernel_version.as_deref(), Some("2.7.1"));
        assert!(!s.kernel_download_enabled);
        assert_eq!(s.instance_count, 0);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn metrics_view_is_empty_before_running() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let m = b.metrics(&v.id).unwrap();
        assert_eq!(m.capacity, DEFAULT_CAPACITY);
        assert!(m.samples.is_empty());
        assert_eq!(m.rate, Rate::default());

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn status_event_is_emitted_once_per_state_change() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();

        let mut inner = b.lock();
        let mut first = Vec::new();
        inner.push_status(&v.id, &mut first);
        assert_eq!(first.len(), 1, "first push must emit");
        assert!(matches!(first[0], AppEvent::Instance { .. }));

        // 1Hz 轮询若每次都推，前端每秒重渲染一次 —— 必须是「变化才推」。
        let mut second = Vec::new();
        inner.push_status(&v.id, &mut second);
        assert!(second.is_empty(), "unchanged status must not re-emit");
        drop(inner);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn poll_is_noop_without_running_instances() {
        let (b, base) = backend();
        let _ = b.create_instance(input("home-lan")).unwrap();
        assert!(b.poll().is_empty());

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn log_tail_without_logs_gives_actionable_error() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let err = b.log_tail(&v.id, Some(50)).unwrap_err();
        assert_eq!(err.code, code::BAD_INPUT);
        assert!(err.hint.contains("启动"));

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn log_tail_picks_newest_file() {
        let (b, base) = backend();
        let v = b.create_instance(input("home-lan")).unwrap();
        let dir = b.instance_dir(&v.id).unwrap();
        let logs = Path::new(&dir).join("logs");
        std::fs::create_dir_all(&logs).unwrap();
        std::fs::write(logs.join("core-20260101T000000Z.log"), "old\n").unwrap();
        std::fs::write(logs.join("core-20261208T000000Z.log"), "new-a\nnew-b\n").unwrap();

        let t = b.log_tail(&v.id, Some(10)).unwrap();
        assert!(t.path.ends_with("core-20261208T000000Z.log"));
        assert_eq!(t.lines, vec!["new-a", "new-b"]);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn human_rate_scales() {
        let (v, unit) = human_rate(Rate {
            tx_bps: 512,
            rx_bps: 1,
        });
        assert_eq!(unit, "B/s");
        assert_eq!(v, 512.0);

        let (_, unit) = human_rate(Rate {
            tx_bps: 4096,
            rx_bps: 0,
        });
        assert_eq!(unit, "KiB/s");
    }
}
