//! 实例编排器。
//!
//! 这里是唯一允许同时碰配置、内核、端口、进程、密钥的地方；上层（Tauri 命令 /
//! CLI）只做参数校验与展示，不直接调度子进程。

use std::collections::BTreeMap;
use std::process::ExitStatus;
use std::time::{Duration, Instant};

use bin_config::time::now_iso8601;
use bin_config::{BinPaths, ConfigStore, InstanceConfig, InstanceKind, SecretRef, SecretStore};
use bin_kernel::{KernelStore, KernelVersion};
use bin_platform::{is_pid_alive, is_elevated, port_bindable, terminate_pid};
use bin_process::{Action, BackoffPolicy, LaunchPlan, LaunchSpec, LaunchedProcess, PortAllocator};
use bin_rpc::{CliClient, RpcEndpoint};
use bin_state::{diff_peers, FaultCode, InstanceState, InstanceStatus, PeerSnapshot, TopologyDiff};

use crate::error::{InstanceError, Result};

/// 一次控制面采样的完整结果。
///
/// `peers()` / `stats()` 都是子进程调用（各约 20–60ms），1Hz 轮询下必须**一次拿全**：
/// 拓扑 diff 与流量计数若来自不同时刻，曲线和拓扑会短暂对不上。
#[derive(Debug, Clone, Default)]
pub struct TopologySample {
    pub diff: TopologyDiff,
    /// 整机累计收发字节，用于算速率。
    pub rx_bytes: u64,
    pub tx_bytes: u64,
    /// 远端 peer 平均延迟；无样本即 `None`。
    pub latency_ms: Option<f64>,
    /// 字节数的来源。UI 需要知道这份数据是不是降级的。
    pub traffic_source: TrafficSource,
}

/// 流量数据来源。
///
/// 2.6.4 的 `stats` 给出单调递增计数器（`traffic_bytes_self_rx` 等），这是唯一
/// 可安全求导的来源。`stats` 不可用时退化为累加 `peer[].rx_bytes` ——那是格式化过的
/// 字符串（`"1.75 kB"`），精度只到 10 字节量级，**曲线会抖**，所以必须在 UI 上标注。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrafficSource {
    /// 来自 `stats` 的计数器（可信）。
    Stats,
    /// 来自 `peer[].rx_bytes` 的量级估算（降级）。
    PeerFallback,
    /// 两个来源都没拿到。
    #[default]
    None,
}

impl TrafficSource {
    pub fn is_degraded(&self) -> bool {
        !matches!(self, Self::Stats)
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Stats => "内核计数器",
            Self::PeerFallback => "链路估算",
            Self::None => "无数据",
        }
    }
}

/// 对外暴露的运行信息。
#[derive(Debug, Clone)]
pub struct RunningInfo {
    pub pid: u32,
    pub rpc_port: u16,
    pub log_path: std::path::PathBuf,
    pub job_attached: bool,
}

pub struct InstanceManager {
    store: ConfigStore,
    kernels: KernelStore,
    ports: PortAllocator,
    secrets: Box<dyn SecretStore>,
    running: BTreeMap<String, LaunchedProcess>,
    statuses: BTreeMap<String, InstanceStatus>,
    peers: BTreeMap<String, BTreeMap<String, PeerSnapshot>>,
    /// 上次全量刷新 peer 的时刻：延迟只变一两个点时也定期推全量，
    /// 否则拓扑图上延迟看起来永远「冻住」。
    topo_last_full: BTreeMap<String, Instant>,
    /// 崩溃自动重启的账本。只覆盖本进程拉起的实例——分离式拉起的实例
    /// 没有可用句柄，宿主退出后本来就归落盘 pid 管，不在这里重拉。
    restarts: BTreeMap<String, RestartTrack>,
}

/// 单个实例的自动重启账本。
#[derive(Debug, Clone)]
struct RestartTrack {
    /// 连续崩溃次数（含最近一次）。
    attempts: u32,
    /// 计划重试时刻；None = 没有待办（进程在跑，或已判定放弃）。
    due: Option<Instant>,
    /// 最近一次拉起的时刻，用于「稳定运行 N 秒后计数归零」。
    since: Instant,
    /// 首次启动用的是什么方式，自动重启要照抄。
    detach: bool,
}

impl InstanceManager {
    pub fn new(paths: BinPaths) -> Result<Self> {
        paths.ensure_layout()?;
        let store = ConfigStore::new(paths.clone());
        let kernels = KernelStore::new(paths.kernels_dir());
        let ports = PortAllocator::load(paths.ports_file())?;
        let secrets = bin_config::secrets::open(&paths);
        Ok(Self {
            store,
            kernels,
            ports,
            secrets,
            running: BTreeMap::new(),
            statuses: BTreeMap::new(),
            peers: BTreeMap::new(),
            topo_last_full: BTreeMap::new(),
            restarts: BTreeMap::new(),
        })
    }

    pub fn paths(&self) -> &BinPaths {
        self.store.paths()
    }

    pub fn store(&self) -> &ConfigStore {
        &self.store
    }

    pub fn kernels(&self) -> &KernelStore {
        &self.kernels
    }

    pub fn secret_strength(&self) -> bin_config::secrets::Strength {
        self.secrets.strength()
    }

    /// 读回实例的真实网络密钥。
    ///
    /// 只给「生成含密钥的分享链接」这类必须拿到明文的场景用。任何 DTO 都
    /// 不得携带这个值——UI 能看到的永远只有 `has_secret`。
    pub fn network_secret(&self, id: &str) -> Result<String> {
        let cfg = self.store.instance(id)?;
        let r = SecretRef::parse(&cfg.network.secret_ref)?;
        Ok(self.secrets.get(&r)?)
    }

    // -- 查询 ---------------------------------------------------------------

    pub fn list(&self) -> Result<Vec<InstanceConfig>> {
        Ok(self.store.list_instances()?)
    }

    pub fn get(&self, id: &str) -> Result<InstanceConfig> {
        Ok(self.store.instance(id)?)
    }

    pub fn status(&self, id: &str) -> Result<InstanceStatus> {
        let cfg = self.store.instance(id)?;
        Ok(self.reconcile(&cfg))
    }

    /// 把「内存状态 + 落盘 pid + 真实进程」三方对齐后再给出状态。
    ///
    /// 分离式拉起（CLI `instance start`）后宿主退出，`statuses` 是空的；
    /// 若只看内存缓存，另一个 CLI / 新的桌面壳会把「内核在跑」报成「已创建」。
    /// 反过来，内存里写着 Running 但句柄和落盘 pid 都不在了，也不能继续报运行中。
    fn reconcile(&self, cfg: &InstanceConfig) -> InstanceStatus {
        let mut st = self
            .statuses
            .get(&cfg.id)
            .cloned()
            .unwrap_or_else(|| {
                let mut s = InstanceStatus::new(&cfg.id, &cfg.kernel_version, now_iso8601());
                // 落盘 rpc_port 非零 = 启动过；没有活进程就是已停止，不是从未创建。
                if cfg.runtime.rpc_port != 0 {
                    s.state = InstanceState::Stopped;
                }
                s
            });

        match self.effective_running(&cfg.id) {
            Some(run) => {
                // 观测口径：进程活着即 Running。状态机不允许 Created→Running，
                // 这里是跨进程恢复显示，直接落位。
                if st.state != InstanceState::Running {
                    st.state = InstanceState::Running;
                    st.fault = None;
                    st.rpc_unreachable = false;
                }
                st.pid = Some(run.pid);
                st.rpc_port = run.rpc_port;
            }
            None => {
                if st.state == InstanceState::Running {
                    // 状态说在跑，但句柄和落盘 pid 都不在了。
                    st.state = InstanceState::Stopped;
                    st.pid = None;
                    st.rpc_unreachable = false;
                    st.since = now_iso8601();
                }
                if st.rpc_port == 0 {
                    st.rpc_port = cfg.runtime.rpc_port;
                }
            }
        }
        st
    }

    pub fn running_info(&self, id: &str) -> Option<RunningInfo> {
        if let Some(p) = self.running.get(id) {
            return Some(RunningInfo {
                pid: p.pid(),
                rpc_port: p.rpc_port(),
                log_path: p.log_path().to_path_buf(),
                job_attached: p.job_warning().is_none(),
            });
        }
        // 分离式拉起 / 上次宿主残留：按落盘 pid 判定。
        self.effective_running(id)
    }

    pub fn is_running(&self, id: &str) -> bool {
        self.running.contains_key(id) || self.effective_running(id).is_some()
    }

    /// 当前在跑的实例 id（按字母序，保证轮询顺序稳定）。
    /// 含本进程托管的 + 分离式拉起仍存活的（按落盘 pid）。
    pub fn running_ids(&self) -> Vec<String> {
        let mut ids: Vec<String> = self.running.keys().cloned().collect();
        if let Ok(list) = self.store.list_instances() {
            for cfg in list {
                if self.running.contains_key(&cfg.id) {
                    continue;
                }
                if cfg.runtime.pid != 0 && is_pid_alive(cfg.runtime.pid) {
                    ids.push(cfg.id.clone());
                }
            }
        }
        ids.sort();
        ids.dedup();
        ids
    }

    /// 参与 1Hz 轮询的实例：正在运行的 + 退避窗口里等着重拉的。
    ///
    /// 后者没有进程句柄，[`Self::running_ids`] 看不见它们；如果轮询只按
    /// running_ids 走，崩溃实例永远等不到重启那一拍。
    pub fn poll_ids(&self) -> Vec<String> {
        let mut ids = self.running_ids();
        for (id, track) in &self.restarts {
            if track.due.is_some() && !ids.contains(id) {
                ids.push(id.clone());
            }
        }
        ids.sort();
        ids.dedup();
        ids
    }

    /// 是否正处在退避窗口里等重拉。
    ///
    /// 这段时间实例没有进程，控制面采样必然失败——轮询要跳过采样，
    /// 否则每一拍都会给用户推一条「控制面不可达」的假故障。
    pub fn awaiting_restart(&self, id: &str) -> bool {
        self.restarts.get(id).is_some_and(|t| t.due.is_some())
    }

    /// 实际在跑的运行时信息：优先本进程句柄，其次落盘 pid（分离式拉起）。
    fn effective_running(&self, id: &str) -> Option<RunningInfo> {
        if let Some(p) = self.running.get(id) {
            return Some(RunningInfo {
                pid: p.pid(),
                rpc_port: p.rpc_port(),
                log_path: p.log_path().to_path_buf(),
                job_attached: p.job_warning().is_none(),
            });
        }
        let cfg = self.store.instance(id).ok()?;
        if cfg.runtime.pid != 0
            && cfg.runtime.rpc_port != 0
            && is_pid_alive(cfg.runtime.pid)
        {
            Some(RunningInfo {
                pid: cfg.runtime.pid,
                rpc_port: cfg.runtime.rpc_port,
                log_path: self.store.paths().logs_dir(&cfg.id),
                job_attached: false,
            })
        } else {
            None
        }
    }

    /// 清掉落盘 pid（进程已退出或被本进程收割后调用）。
    fn clear_persisted_pid(&self, id: &str) {
        if let Ok(mut cfg) = self.store.instance(id) {
            if cfg.runtime.pid != 0 {
                cfg.runtime.pid = 0;
                let _ = self.store.save_instance(&cfg);
            }
        }
    }

    /// 最近一次采样得到的 peer 快照（拓扑页首帧渲染用）。
    pub fn peers_snapshot(&self, id: &str) -> Vec<PeerSnapshot> {
        self.peers
            .get(id)
            .map(|m| m.values().cloned().collect())
            .unwrap_or_default()
    }

    /// 丢弃某个实例的观测缓存（重启后旧计数不应继续参与速率计算）。
    pub fn forget_observations(&mut self, id: &str) {
        self.peers.remove(id);
        self.topo_last_full.remove(id);
    }

    /// 轮换网络密钥。实例运行中不允许调用——`core.toml` 已被读取。
    pub fn rotate_secret(&mut self, id: &str, network_secret: &str) -> Result<InstanceConfig> {
        if network_secret.trim().is_empty() {
            return Err(InstanceError::Preflight {
                code: FaultCode::SecretUnavailable,
                hint: "network secret must not be empty".into(),
            });
        }
        if self.running.contains_key(id) {
            return Err(InstanceError::AlreadyRunning(id.to_string()));
        }
        let mut cfg = self.store.instance(id)?;
        let secret_ref = self.secrets.put(&cfg.id.clone(), network_secret)?;
        cfg.network.secret_ref = secret_ref.to_string();
        self.store.save_instance(&cfg)?;
        Ok(cfg)
    }

    // -- 创建 ---------------------------------------------------------------

    /// 写入密钥并落盘实例。密钥缺失直接拒绝，绝不明文写进 `.bin.toml`。
    pub fn create(&mut self, mut cfg: InstanceConfig, network_secret: &str) -> Result<InstanceConfig> {
        if network_secret.trim().is_empty() {
            return Err(InstanceError::Preflight {
                code: FaultCode::SecretUnavailable,
                hint: "network secret must not be empty".into(),
            });
        }
        let secret_ref = self.secrets.put(&cfg.id.clone(), network_secret)?;
        cfg.network.secret_ref = secret_ref.to_string();
        self.store.create_instance(&cfg)?;
        Ok(cfg)
    }

    pub fn remove(&mut self, id: &str) -> Result<()> {
        if self.running.contains_key(id) {
            self.stop(id, 1_500)?;
        }
        if let Ok(cfg) = self.store.instance(id) {
            if let Ok(r) = SecretRef::parse(&cfg.network.secret_ref) {
                let _ = self.secrets.delete(&r);
            }
        }
        let _ = self.ports.release(id);
        self.statuses.remove(id);
        self.peers.remove(id);
        self.restarts.remove(id);
        self.store.delete_instance(id)?;
        Ok(())
    }

    // -- 生命周期 -----------------------------------------------------------

    /// `detach = true`：分离式拉起（CLI `instance start`），内核不随本进程退出被收割。
    /// `detach = false`：宿主强绑定（桌面壳），宿主被强杀时内核一起走。
    pub fn start(&mut self, id: &str, detach: bool) -> Result<InstanceStatus> {
        if self.is_running(id) {
            return Err(InstanceError::AlreadyRunning(id.to_string()));
        }
        // 手动启动重新计数：用户按了「启动」，就不该再背着上一次的崩溃链。
        self.restarts.remove(id);

        let cfg = self.store.instance(id)?;
        let mut status = self.status_or_new(&cfg);
        status.transition(InstanceState::Starting, now_iso8601());

        match self.start_inner(&cfg, &mut status, detach) {
            Ok(()) => {
                status.transition(InstanceState::Running, now_iso8601());
                status.restart_count = 0;
                self.restarts.insert(
                    id.to_string(),
                    RestartTrack {
                        attempts: 0,
                        due: None,
                        since: Instant::now(),
                        detach,
                    },
                );
                self.statuses.insert(id.to_string(), status.clone());
                Ok(status)
            }
            Err(e) => {
                let code = e.fault_code();
                status.fail(code, now_iso8601());
                self.statuses.insert(id.to_string(), status);
                Err(e)
            }
        }
    }

    fn start_inner(
        &mut self,
        cfg: &InstanceConfig,
        status: &mut InstanceStatus,
        detach: bool,
    ) -> Result<()> {
        let version = KernelVersion::parse(&cfg.kernel_version)?;

        // 1) 内核必须存在且校验通过
        let mut install = self.kernels.require_verified(&version)?;

        // 2) 首次使用先做能力探测，之后按 manifest 走
        if install.manifest.capabilities.is_empty() {
            let _ = self.kernels.probe(&version);
            install = self.kernels.install(&version)?;
        }

        // 3) 解密密钥（失败即 E3002，不降级为明文）
        let secret_ref = SecretRef::parse(&cfg.network.secret_ref)?;
        let secret = self.secrets.get(&secret_ref)?;

        // 3b) TUN 要用 wintun 建虚拟网卡，Windows 上必须管理员；relay 不需要。
        //     不提前拦的话内核会在几十毫秒内 `Failed to create adapter` 秒退，
        //     上层却看到「运行中」——比直接报 E5001 难查得多。
        if cfg.kind == InstanceKind::Tun && !is_elevated() {
            return Err(InstanceError::Preflight {
                code: FaultCode::PermissionRequired,
                hint: "以管理员身份重新启动 BinTier 后再启动 TUN 实例".into(),
            });
        }

        // 4) 取端口（持久化，重启后一致）
        let ports = self.ports.allocate(&cfg.id)?;

        // 5) 渲染 core.toml（只读生成物）
        let core_toml = self.store.write_core_toml(cfg, &secret)?;

        // 6) 落日志文件
        let log_path = self
            .store
            .paths()
            .logs_dir(&cfg.id)
            .join(format!("core-{}.log", log_stamp(&now_iso8601())));

        let spec = LaunchSpec {
            instance_id: cfg.id.clone(),
            kind: cfg.kind,
            kernel: install,
            core_toml,
            log_path,
            ports,
            hostname: cfg.hostname(),
            detach,
        };
        let plan = LaunchPlan::build(&spec);

        // 7) 拉起并绑定 Job Object
        let mut proc = LaunchedProcess::spawn(&plan, ports.rpc)?;

        // 7b) 秒退探测：TUN 适配器失败 / 端口占用等会在 ~100ms 内退出。
        //     不等这一刻就报 Running，用户只会看到「健康」然后凭空消失。
        std::thread::sleep(Duration::from_millis(350));
        if let Some(exit) = proc.try_wait() {
            let log_tail = std::fs::read_to_string(&spec.log_path)
                .unwrap_or_default()
                .lines()
                .rev()
                .take(12)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join("\n");
            let _ = self.ports.release(&cfg.id);
            let (code, hint) = classify_early_exit(&log_tail, is_elevated(), exit);
            return Err(InstanceError::Preflight { code, hint });
        }

        status.pid = Some(proc.pid());
        status.rpc_port = ports.rpc;

        // 8) 把实际端口与 pid 写回配置：端口保证下次启动一致，pid 让分离式
        //    拉起在宿主退出后仍可被 status / stop 识别。
        let mut persisted = cfg.clone();
        persisted.runtime.rpc_port = ports.rpc;
        persisted.runtime.pid = proc.pid();
        let _ = self.store.save_instance(&persisted);

        self.running.insert(cfg.id.clone(), proc);
        Ok(())
    }

    pub fn stop(&mut self, id: &str, grace_ms: u64) -> Result<InstanceStatus> {
        let cfg = self.store.instance(id)?;
        let mut status = self.status_or_new(&cfg);
        // 用户点了停止 = 放弃自动重启。退避窗口里也要能停得掉。
        let had_pending_restart = self.restarts.remove(id).is_some();
        status.transition(InstanceState::Stopping, now_iso8601());

        // 本进程托管：走句柄（先宽限再强杀）。
        if let Some(mut proc) = self.running.remove(id) {
            let stopped = proc.stop(grace_ms);
            let _ = self.ports.release(id);
            self.clear_persisted_pid(id);

            return match stopped {
                Ok(()) => {
                    status.transition(InstanceState::Stopped, now_iso8601());
                    self.statuses.insert(id.to_string(), status.clone());
                    Ok(status)
                }
                Err(e) => {
                    let err = InstanceError::from(e);
                    let code = err.fault_code();
                    status.fail(code, now_iso8601());
                    self.statuses.insert(id.to_string(), status);
                    Err(err)
                }
            };
        }

        // 分离式 / 跨进程：按落盘 pid 强杀。
        if self.effective_running(id).is_some() {
            let pid = cfg.runtime.pid;
            let _ = terminate_pid(pid);
            let deadline = Instant::now() + Duration::from_millis(grace_ms.max(500));
            while Instant::now() < deadline && is_pid_alive(pid) {
                std::thread::sleep(Duration::from_millis(50));
            }
            let _ = self.ports.release(id);
            self.clear_persisted_pid(id);
            if is_pid_alive(pid) {
                // 没有 StopTimeout 码：强杀失败归到 LaunchFailed（E2001，进程生命周期）。
                status.fail(FaultCode::LaunchFailed, now_iso8601());
                self.statuses.insert(id.to_string(), status);
                return Err(InstanceError::Other(format!(
                    "kernel pid {pid} still alive after terminate"
                )));
            }
            status.transition(InstanceState::Stopped, now_iso8601());
            self.statuses.insert(id.to_string(), status.clone());
            return Ok(status);
        }

        if had_pending_restart {
            status.transition(InstanceState::Stopped, now_iso8601());
            self.statuses.insert(id.to_string(), status.clone());
            return Ok(status);
        }

        Err(InstanceError::NotRunning(id.to_string()))
    }

    /// 轮询子进程。返回 `Some(status)` 表示这一刻状态有变化、需要上报。
    ///
    /// 三个来源：进程退出、退避窗口到点该重拉、重拉失败后又排了一轮。
    pub fn tick(&mut self, id: &str) -> Option<InstanceStatus> {
        if let Some(proc) = self.running.get_mut(id) {
            let exit: ExitStatus = match proc.try_wait() {
                Some(e) => e,
                None => {
                    // 稳定跑过窗口后清零崩溃计数：不清的话，实例恢复后
                    // 「自动重启 N 次」这个徽标会挂着一条早已过期的旧账。
                    // 这里只改内存里的 status，不返回 Some —— 下一拍采样时的
                    // push_status 会看到差异并补发一次 instance 事件；
                    // 返回 Some 会连带把 metrics ring 清空，曲线会闪断。
                    let window = BackoffPolicy::default().stability_window_ms();
                    if let Some(t) = self.restarts.get_mut(id) {
                        if t.attempts > 0 && t.since.elapsed().as_millis() as u64 >= window {
                            t.attempts = 0;
                            if let Some(st) = self.statuses.get_mut(id) {
                                st.restart_count = 0;
                            }
                        }
                    }
                    return None;
                }
            };

            let _ = self.ports.release(id);
            self.running.remove(id);
            self.clear_persisted_pid(id);

            let status = self
                .statuses
                .get(id)
                .cloned()
                .unwrap_or_else(|| InstanceStatus::new(id, "", now_iso8601()));

            if exit.success() {
                // 正常退出是内核自己的决定（比如收到停止信号），不重启。
                self.restarts.remove(id);
                let mut status = status;
                status.transition(InstanceState::Stopped, now_iso8601());
                status.restart_count = 0;
                self.statuses.insert(id.to_string(), status.clone());
                return Some(status);
            }
            return Some(self.on_crash(id, status));
        }

        // 退避窗口到点：重拉。**这一步必须在 running 分支之外**，否则实例没了
        // 句柄就永远等不到下一拍，「自动重启」等于没写。
        if self
            .restarts
            .get(id)
            .and_then(|t| t.due)
            .is_some_and(|due| Instant::now() >= due)
        {
            return Some(self.restart_now(id));
        }

        // 分离式 / 跨进程：按落盘 pid 判活。还活着 -> 无事可报；死了 -> 回收。
        let cfg = self.store.instance(id).ok()?;
        if cfg.runtime.pid == 0 {
            return None;
        }
        if is_pid_alive(cfg.runtime.pid) {
            return None;
        }
        let _ = self.ports.release(id);
        self.clear_persisted_pid(id);
        let mut status = self
            .statuses
            .get(id)
            .cloned()
            .unwrap_or_else(|| InstanceStatus::new(id, &cfg.kernel_version, now_iso8601()));
        // 分离式拿不到退出码，按正常退出处理；异常迹象看内核日志。
        status.transition(InstanceState::Stopped, now_iso8601());
        self.statuses.insert(id.to_string(), status.clone());
        Some(status)
    }

    /// 进程异常退出：按 1s→2s→4s→8s→16s 排队重拉，第 5 次仍失败才放弃。
    ///
    /// 放弃时落 `E2003` 而不是原错误码：用户要的信息是「它一直在崩，我不再
    /// 无限重试了」，具体原因在日志里。
    fn on_crash(&mut self, id: &str, mut status: InstanceStatus) -> InstanceStatus {
        let policy = BackoffPolicy::default();
        let (prev_attempts, ran_ms, detach) = match self.restarts.get(id) {
            Some(t) => (t.attempts, t.since.elapsed().as_millis() as u64, t.detach),
            None => (0, 0, false),
        };
        let plan = policy.plan_after_crash(prev_attempts, ran_ms);
        status.restart_count = plan.attempts;
        status.pid = None;

        match plan.decision.action {
            Action::Restart => {
                // 退避期间显示「启动中」：用户没点停止，内核马上会回来。
                status.transition(InstanceState::Starting, now_iso8601());
                self.restarts.insert(
                    id.to_string(),
                    RestartTrack {
                        attempts: plan.attempts,
                        due: Some(Instant::now() + Duration::from_millis(plan.decision.delay_ms)),
                        since: Instant::now(),
                        detach,
                    },
                );
            }
            Action::GiveUp => {
                self.restarts.remove(id);
                status.fail(FaultCode::CrashLoop, now_iso8601());
            }
        }

        self.statuses.insert(id.to_string(), status.clone());
        status
    }

    /// 执行一次计划中的重拉。失败会自动排下一轮（间隔翻倍）。
    fn restart_now(&mut self, id: &str) -> InstanceStatus {
        let detach = self.restarts.get(id).map(|t| t.detach).unwrap_or(false);
        if let Some(t) = self.restarts.get_mut(id) {
            // 先摘掉待办；失败时由 `on_crash` 重新排期，避免同一拍被重入。
            t.due = None;
        }

        let cfg = match self.store.instance(id) {
            Ok(c) => c,
            // 退避期间实例被删了：清账，不再重试。
            Err(_) => {
                self.restarts.remove(id);
                let mut status = InstanceStatus::new(id, "", now_iso8601());
                status.fail(FaultCode::CrashLoop, now_iso8601());
                self.statuses.insert(id.to_string(), status.clone());
                return status;
            }
        };

        let mut status = self.status_or_new(&cfg);
        status.transition(InstanceState::Starting, now_iso8601());
        match self.start_inner(&cfg, &mut status, detach) {
            Ok(()) => {
                status.transition(InstanceState::Running, now_iso8601());
                status.restart_count = self.restarts.get(id).map(|t| t.attempts).unwrap_or(0);
                if let Some(t) = self.restarts.get_mut(id) {
                    t.since = Instant::now();
                }
                self.statuses.insert(id.to_string(), status.clone());
                status
            }
            // 重拉失败与「跑起来又崩」共用一个计数：下一次间隔翻倍。
            Err(_) => self.on_crash(id, status),
        }
    }

    // -- 控制面 -------------------------------------------------------------

    /// 为运行中的实例构造 CLI 客户端（端点来自分配结果，不猜端口）。
    ///
    /// 分离式拉起后 `self.running` 在新进程里是空的，必须走 `running_info`
    /// （内存句柄优先，其次落盘 pid + rpc_port），否则 `peers`/`sample` 会把
    /// 「内核在跑」误报成 NotRunning。
    pub fn cli_client(&self, id: &str) -> Result<CliClient> {
        let info = self
            .running_info(id)
            .ok_or_else(|| InstanceError::NotRunning(id.to_string()))?;
        let cfg = self.store.instance(id)?;
        let version = KernelVersion::parse(&cfg.kernel_version)?;
        let install = self.kernels.install(&version)?;
        Ok(CliClient::new(
            install.cli_path(),
            RpcEndpoint::localhost(info.rpc_port),
        ))
    }

    /// 采一次拓扑并产出增量 + 流量计数。
    pub fn sample(&mut self, id: &str) -> Result<TopologySample> {
        let client = self.cli_client(id)?;

        let peers = client.peers().map_err(|e| {
            if e.is_not_ready() {
                if let Some(s) = self.statuses.get_mut(id) {
                    s.mark_rpc_unreachable();
                }
                InstanceError::Preflight {
                    code: FaultCode::RpcUnreachable,
                    hint: e.to_string(),
                }
            } else {
                InstanceError::Other(e.to_string())
            }
        })?;

        let prev = self.peers.get(id).cloned().unwrap_or_default();
        // 每 3 秒强制全量 upsert 一次：否则 peer 长期不变时 diff 为空，
        // 拓扑上的延迟/链路就不再刷新，看起来像「冻住」。
        const TOPO_FULL_REFRESH: Duration = Duration::from_secs(3);
        let force_full = self
            .topo_last_full
            .get(id)
            .map(|t| t.elapsed() >= TOPO_FULL_REFRESH)
            .unwrap_or(true);
        if force_full {
            self.topo_last_full.insert(id.to_string(), Instant::now());
        }
        let (next, diff) = diff_peers(&prev, &peers, force_full);

        // 远端 peer 的延迟：本机那条恒为 "-"，不参与平均。
        let mut lat_sum = 0.0f64;
        let mut lat_n = 0usize;
        for p in peers.iter().filter(|p| !p.is_self) {
            if let Some(l) = p.latency_ms.filter(|v| v.is_finite() && *v >= 0.0) {
                lat_sum += l;
                lat_n += 1;
            }
        }

        // 流量优先取自 `stats` 的单调计数器；取不到才退化为链路估算。
        let (rx_bytes, tx_bytes, traffic_source) = match client.traffic() {
            Ok(c) if !c.is_empty() => (c.total_rx(), c.total_tx(), TrafficSource::Stats),
            _ => {
                let mut rx = 0u64;
                let mut tx = 0u64;
                for p in peers.iter().filter(|p| !p.is_self) {
                    rx = rx.saturating_add(p.rx_bytes.unwrap_or(0));
                    tx = tx.saturating_add(p.tx_bytes.unwrap_or(0));
                }
                if rx == 0 && tx == 0 {
                    (0, 0, TrafficSource::None)
                } else {
                    (rx, tx, TrafficSource::PeerFallback)
                }
            }
        };

        self.peers.insert(id.to_string(), next);

        if let Some(s) = self.statuses.get_mut(id) {
            s.mark_rpc_ok();
        }
        Ok(TopologySample {
            diff,
            rx_bytes,
            tx_bytes,
            latency_ms: if lat_n == 0 {
                None
            } else {
                Some(lat_sum / lat_n as f64)
            },
            traffic_source,
        })
    }

    /// 只关心拓扑增量的旧入口。
    pub fn sample_topology(&mut self, id: &str) -> Result<TopologyDiff> {
        self.sample(id).map(|s| s.diff)
    }

    /// 启动前置检查，返回会让启动失败的问题清单。
    pub fn preflight(&self, id: &str) -> Result<Vec<FaultCode>> {
        let cfg = self.store.instance(id)?;
        let mut issues = Vec::new();

        let version = match KernelVersion::parse(&cfg.kernel_version) {
            Ok(v) => Some(v),
            Err(_) => {
                issues.push(FaultCode::KernelUnsupported);
                None
            }
        };
        if let Some(v) = version {
            if !self.kernels.is_installed(&v) {
                issues.push(FaultCode::KernelMissing);
            } else if self.kernels.verify(&v).map(|r| !r.is_ok()).unwrap_or(true) {
                issues.push(FaultCode::KernelChecksumMismatch);
            }
        }

        match SecretRef::parse(&cfg.network.secret_ref) {
            Ok(r) if self.secrets.get(&r).is_err() => issues.push(FaultCode::SecretUnavailable),
            Err(_) => issues.push(FaultCode::SecretUnavailable),
            _ => {}
        }

        if cfg.kind == InstanceKind::Tun && !is_elevated() {
            issues.push(FaultCode::PermissionRequired);
        }

        if let Ok(all) = self.store.list_instances() {
            if detect_subnet_conflicts(&all)
                .iter()
                .any(|(a, b)| a == id || b == id)
            {
                issues.push(FaultCode::SubnetConflict);
            }
        }

        // 端口冲突必须自己拦：内核秒退后只会留下 E2001「进程启动失败」，
        // 用户看到的是「点启动没反应」，看不出是端口撞了。
        if self.effective_running(id).is_none() && self.listener_port_taken(&cfg) {
            issues.push(FaultCode::PortConflict);
        }

        Ok(issues)
    }

    /// 监听端口是否被「另一个运行中的实例」或本机其它进程占用。
    ///
    /// 两级判断：先查自己的实例表（准且能给出交叉提示），再探系统端口
    /// （覆盖「被别的软件占了」这种情况）。`0` 表示关闭监听，不算占用。
    fn listener_port_taken(&self, cfg: &InstanceConfig) -> bool {
        let mut mine: Vec<u16> = [cfg.listeners.tcp, cfg.listeners.udp, cfg.listeners.wg]
            .into_iter()
            .filter(|p| *p != 0)
            .collect();
        // proxy 型的 SOCKS5 端口同样是本机监听，一并纳入占用检查。
        if let Some(p) = cfg.socks5_port.filter(|p| *p != 0) {
            mine.push(p);
        }
        if mine.is_empty() {
            return false;
        }

        if let Ok(all) = self.store.list_instances() {
            for other in all.iter().filter(|o| o.id != cfg.id) {
                // 只有真的在跑的实例才持着端口；已停止的不算冲突。
                if self.effective_running(&other.id).is_none() {
                    continue;
                }
                let mut theirs = [
                    other.listeners.tcp,
                    other.listeners.udp,
                    other.listeners.wg,
                    other.socks5_port.unwrap_or(0),
                ];
                if mine.iter().any(|p| theirs.contains(p)) {
                    return true;
                }
            }
        }

        mine.iter().any(|p| !port_bindable(*p))
    }

    fn status_or_new(&self, cfg: &InstanceConfig) -> InstanceStatus {
        self.reconcile(cfg)
    }
}

/// 真冲突 = 两个 `kind=tun` 实例用了**完全相同**的虚拟 IP。
///
/// 同 /24 不是冲突：EasyTier 组网里节点必须同网段不同主机号（.20/.21），
/// 早先按 /24 判冲突会把正常 mesh 全部误报成 E2004。
/// 同机多 TUN 的「路由已存在」只发生在 IP 相同时，与网段无关。
pub fn detect_subnet_conflicts(instances: &[InstanceConfig]) -> Vec<(String, String)> {
    let mut out = Vec::new();
    // Tun 与 Proxy 都在本机持有虚拟网身份（Proxy 只是没建网卡），同 IP 同样冲突。
    let tunnelled: Vec<(&str, &str)> = instances
        .iter()
        .filter(|c| c.kind != InstanceKind::Relay)
        .filter_map(|c| c.network.ipv4.as_deref().map(|ip| (c.id.as_str(), ip)))
        .collect();

    for i in 0..tunnelled.len() {
        for j in (i + 1)..tunnelled.len() {
            if tunnelled[i].1 == tunnelled[j].1 {
                out.push((tunnelled[i].0.to_string(), tunnelled[j].0.to_string()));
            }
        }
    }
    out
}

/// 把 ISO 时间转成文件名安全片段（Windows 不允许 `:`）。
fn log_stamp(now: &str) -> String {
    now.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
}

/// 秒退归因：把内核日志末尾翻成「故障码 + 一句可执行的下一步」。
///
/// 只读末尾十几行 —— 秒退时日志本来就短，读全量不会多出信息。
/// 单独抽成函数是为了能脱离进程启动做单测：这段文案用户会反复看到，
/// 判断错了比崩溃更难被发现。
///
/// `exit` 收 `Display` 而不是具体类型，`std::process::ExitStatus` 与测试里的
/// 裸数字都能直接传，不必为可测性多套一层转换。
fn classify_early_exit(
    log_tail: &str,
    elevated: bool,
    exit: impl std::fmt::Display,
) -> (FaultCode, String) {
    // 1) 虚拟网卡建不出来：TUN 实例最典型的秒退原因。
    if log_tail.contains("Failed to create adapter")
        || log_tail.contains("拒绝访问")
        || log_tail.contains("0x80070005")
    {
        let (code, hint) = if elevated {
            (
                FaultCode::TunNameInUse,
                "虚拟网卡创建失败：检查 wintun.dll 是否完整，或清理残留虚拟网卡",
            )
        } else {
            (
                FaultCode::PermissionRequired,
                "以管理员身份重新启动 BinTier 后再启动 TUN 实例",
            )
        };
        return (code, format!("{hint}（exit={exit}）"));
    }

    // 2) 监听端口被占。中英文系统的文案不同，但 Windows 错误码 10048 是稳定的，
    //    所以除了英文原文再认 10048 与 `failed to listen` 这个固定前缀。
    let low = log_tail.to_lowercase();
    if low.contains("failed to listen")
        || low.contains("os error 10048")
        || low.contains("address already in use")
        || low.contains("only one usage of each socket address")
    {
        let hint = match listen_target(log_tail) {
            Some(addr) => format!("监听地址 {addr} 已被占用，在实例设置里换一个端口"),
            None => "监听端口已被占用，在实例设置里换一个端口".to_string(),
        };
        return (FaultCode::PortConflict, format!("{hint}（exit={exit}）"));
    }

    (
        FaultCode::LaunchFailed,
        format!("查看实例日志末尾定位崩溃原因（exit={exit}）"),
    )
}

/// 从 `failed to listen on tcp://0.0.0.0:11010` 里把监听地址抠出来。
///
/// 抠不到就返回 `None` —— 提示语退化成通用句子，绝不编造端口号。
fn listen_target(log_tail: &str) -> Option<String> {
    let line = log_tail.lines().find(|l| l.contains("failed to listen on"))?;
    let addr = line.split("failed to listen on").nth(1)?;
    let addr = addr.split_whitespace().next()?;
    let addr = addr.trim_end_matches([',', '.', ')']);
    if addr.is_empty() {
        None
    } else {
        Some(addr.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bin_config::PeerEntry;

    fn temp_paths() -> (BinPaths, std::path::PathBuf) {
        use std::sync::atomic::{AtomicU32, Ordering};
        static SEQ: AtomicU32 = AtomicU32::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!("bintier-mgr-{}-{}", std::process::id(), n));
        (BinPaths::with_base(&base), base)
    }

    fn config(name: &str, ip: Option<&str>) -> InstanceConfig {
        let mut cfg = InstanceConfig::new(name);
        cfg.network.name = name.to_string();
        cfg.network.secret_ref = format!("dpapi:{}", cfg.id);
        cfg.network.ipv4 = ip.map(str::to_string);
        cfg.peers.push(PeerEntry {
            uri: "tcp://public.easytier.cn:11010".into(),
        });
        cfg
    }

    #[test]
    fn create_and_list_roundtrip() {
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();

        let cfg = config("home-lan", Some("10.126.126.10"));
        let created = m.create(cfg, "s3cret").unwrap();
        assert!(created.network.secret_ref.starts_with("dpapi:") || created.network.secret_ref.starts_with("plain:"));

        let all = m.list().unwrap();
        assert_eq!(all.len(), 1);

        let st = m.status(&created.id).unwrap();
        assert_eq!(st.state, InstanceState::Created);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn status_reflects_detached_persisted_pid() {
        // 分离式拉起后宿主退出，另一个进程来查：内存缓存为空，
        // 必须靠落盘 pid 认出「内核在跑」，不能报成已创建。
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();
        let created = m
            .create(config("detached", Some("10.126.126.20")), "s3cret")
            .unwrap();

        // 用本进程 pid 冒充内核（必然存活），模拟 start_inner 写回的落盘状态。
        let mut cfg = m.get(&created.id).unwrap();
        cfg.runtime.pid = std::process::id();
        cfg.runtime.rpc_port = 15999;
        m.store.save_instance(&cfg).unwrap();

        let st = m.status(&created.id).unwrap();
        assert_eq!(st.state, InstanceState::Running);
        assert_eq!(st.pid, Some(std::process::id()));
        assert_eq!(st.rpc_port, 15999);
        assert_eq!(st.health_label(), "健康");

        // 模拟 stop 清掉 pid 但保留 rpc_port：新进程应看到「已停止」而非「已创建」。
        let mut stopped = m.get(&created.id).unwrap();
        stopped.runtime.pid = 0;
        m.store.save_instance(&stopped).unwrap();
        m.statuses.clear(); // 等价于另一个 CLI 进程
        let st = m.status(&created.id).unwrap();
        assert_eq!(st.state, InstanceState::Stopped);
        assert_eq!(st.pid, None);
        assert_eq!(st.rpc_port, 15999, "停止后仍应保留最近一次 rpc 端口");

        // 内存里的陈旧 Running 也不能盖过「进程已死」的事实。
        m.statuses.insert(
            created.id.clone(),
            {
                let mut s = InstanceStatus::new(&created.id, "2.6.4", "t0");
                s.state = InstanceState::Running;
                s.pid = Some(999_999);
                s
            },
        );
        let st = m.status(&created.id).unwrap();
        assert_eq!(st.state, InstanceState::Stopped);
        assert_eq!(st.pid, None);

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn create_rejects_empty_secret() {
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();
        let cfg = config("x", Some("10.126.126.10"));
        let err = m.create(cfg, "  ").unwrap_err();
        assert_eq!(err.fault_code(), FaultCode::SecretUnavailable);
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn start_without_kernel_reports_missing() {
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();
        let cfg = m
            .create(config("no-kernel", Some("10.126.126.11")), "s3cret")
            .unwrap();

        let err = m.start(&cfg.id, true).unwrap_err();
        assert_eq!(err.fault_code(), FaultCode::KernelMissing);

        let st = m.status(&cfg.id).unwrap();
        assert_eq!(st.state, InstanceState::Faulted);
        assert_eq!(st.fault, Some(FaultCode::KernelMissing));

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn stop_without_running_is_rejected() {
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();
        let cfg = m
            .create(config("idle", Some("10.126.126.12")), "s3cret")
            .unwrap();
        assert!(matches!(
            m.stop(&cfg.id, 100),
            Err(InstanceError::NotRunning(_))
        ));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn preflight_reports_missing_kernel_and_secret() {
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();
        let cfg = m
            .create(config("pf", Some("10.126.126.13")), "s3cret")
            .unwrap();

        let issues = m.preflight(&cfg.id).unwrap();
        assert!(issues.contains(&FaultCode::KernelMissing));

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn same_subnet_different_hosts_do_not_conflict() {
        // mesh 正常形态：同 /24 不同主机号。
        let a = config("a", Some("10.126.126.10"));
        let b = config("b", Some("10.126.126.20"));
        let c = config("c", Some("10.99.0.2"));
        assert!(detect_subnet_conflicts(&[a, b, c]).is_empty());
    }

    #[test]
    fn identical_virtual_ip_is_a_conflict() {
        let a = config("a", Some("10.126.126.10"));
        let b = config("b", Some("10.126.126.10"));
        let c = config("c", Some("10.126.126.11"));

        let conflicts = detect_subnet_conflicts(&[a.clone(), b.clone(), c]);
        assert_eq!(conflicts.len(), 1);
        assert!(conflicts[0].0 == a.id || conflicts[0].1 == a.id);
        assert!(conflicts[0].0 == b.id || conflicts[0].1 == b.id);
    }

    #[test]
    fn relay_instances_do_not_conflict() {
        let mut a = config("a", None);
        a.kind = InstanceKind::Relay;
        let mut b = config("b", None);
        b.kind = InstanceKind::Relay;
        assert!(detect_subnet_conflicts(&[a, b]).is_empty());
    }

    #[test]
    fn log_stamp_is_filename_safe() {
        let s = log_stamp("2026-12-08T11:40:00Z");
        assert!(!s.contains(':'));
        assert_eq!(s, "20261208T114000Z");
    }

    // -- 崩溃自动重启 -----------------------------------------------------

    #[test]
    fn pending_restart_joins_the_poll_set_and_stop_cancels_it() {
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();
        let cfg = m
            .create(config("restart", Some("10.126.126.31")), "s3cret")
            .unwrap();

        m.restarts.insert(
            cfg.id.clone(),
            RestartTrack {
                attempts: 1,
                due: Some(Instant::now()),
                since: Instant::now(),
                detach: false,
            },
        );
        assert!(
            m.poll_ids().contains(&cfg.id),
            "退避中的实例必须参与轮询，否则永远等不到重拉那一拍"
        );
        assert!(m.awaiting_restart(&cfg.id), "退避窗口里轮询必须跳过采样");
        assert!(!m.running_ids().contains(&cfg.id), "它确实没有进程");

        // 用户在退避窗口里点「停止」：取消计划，回到已停止，而不是报未运行。
        let st = m.stop(&cfg.id, 100).unwrap();
        assert_eq!(st.state, InstanceState::Stopped);
        assert!(!m.poll_ids().contains(&cfg.id));
        assert!(!m.awaiting_restart(&cfg.id));
        assert!(m.restarts.is_empty());

        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn crash_streak_gives_up_after_max_attempts() {
        let (paths, base) = temp_paths();
        let mut m = InstanceManager::new(paths).unwrap();
        let cfg = m
            .create(config("boom", Some("10.126.126.32")), "s3cret")
            .unwrap();
        let mut st = InstanceStatus::new(&cfg.id, "2.6.4", now_iso8601());
        st.state = InstanceState::Running;

        // 连续崩溃 5 次都会排队重拉，第 6 次放弃并落 E2003。
        for n in 1..=5u32 {
            st = m.on_crash(&cfg.id, st);
            assert_eq!(st.state, InstanceState::Starting, "第 {n} 次应进入退避");
            assert_eq!(st.restart_count, n);
            assert!(m.poll_ids().contains(&cfg.id));
        }

        st = m.on_crash(&cfg.id, st);
        assert_eq!(st.state, InstanceState::Faulted);
        assert_eq!(st.fault, Some(FaultCode::CrashLoop));
        assert!(!m.poll_ids().contains(&cfg.id), "放弃后不该再排期");

        let _ = std::fs::remove_dir_all(base);
    }

    // -- 秒退归因 ---------------------------------------------------------
    //
    // 下面的日志片段取自真机（`core-20261209T053729Z.log`），
    // 中文 Windows 的错误文案就长这样——照英文文案去匹配会漏。

    const PORT_BUSY_LOG: &str = "\
2026-12-09T13:37:29.3997062+08:00 ERROR CORE: instance 34c112e1 stopped error=anyhow error: failed to listen on tcp://0.0.0.0:11010

Caused by:
    0: failed to listen on tcp://0.0.0.0:11010
    1: io error: 通常每个套接字地址(协议/网络地址/端口)只允许使用一次。 (os error 10048)";

    #[test]
    fn port_busy_log_maps_to_e2002_with_address() {
        let (code, hint) = classify_early_exit(PORT_BUSY_LOG, false, 1);
        assert_eq!(code, FaultCode::PortConflict);
        assert_eq!(code.code(), "E2002");
        assert!(
            hint.contains("tcp://0.0.0.0:11010"),
            "提示里要带上具体地址，否则用户还得自己翻日志：{hint}"
        );
        assert!(hint.contains("exit=1"), "要保留退出码：{hint}");
    }

    #[test]
    fn adapter_failure_still_wins_over_port_check() {
        // 两种特征同时出现时，虚拟网卡失败更接近根因（端口只是它的下游表现）。
        let log = format!("{PORT_BUSY_LOG}\nERROR CORE: Failed to create adapter");
        let (code, _) = classify_early_exit(&log, false, 1);
        assert_eq!(code, FaultCode::PermissionRequired);

        let (code, _) = classify_early_exit(&log, true, 1);
        assert_eq!(code, FaultCode::TunNameInUse);
    }

    #[test]
    fn unknown_crash_stays_e2001() {
        let (code, hint) = classify_early_exit("panic: something odd", false, 3);
        assert_eq!(code, FaultCode::LaunchFailed);
        assert!(hint.contains("日志"), "未知崩溃要引导去看日志：{hint}");
    }

    #[test]
    fn listen_target_is_not_invented() {
        assert_eq!(
            listen_target(PORT_BUSY_LOG).as_deref(),
            Some("tcp://0.0.0.0:11010")
        );
        assert_eq!(listen_target("no address here"), None);
    }
}
