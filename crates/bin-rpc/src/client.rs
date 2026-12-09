//! `easytier-cli` 子进程客户端。
//!
//! 关键约束（方案 v2.0 §2.2 / §8）：
//! - RPC 端点必须显式传入（`-p`），**绝不依赖默认 15888**——用户机器上可能已有
//!   别的 EasyTier 实例占着它；
//! - `-o json` 必须位于子命令之前；
//! - 超时默认 800ms，失败分类为 `NotReady`（控制面无响应）与其它错误两种。

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::error::{RpcError, Result};
use crate::models::{collect_items, NodeInfo, PeerInfo, RouteInfo, TrafficCounters};

/// RPC 端点。只允许回环地址进入这里——远程管理不在 MVP 范围内。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RpcEndpoint {
    pub host: String,
    pub port: u16,
}

impl RpcEndpoint {
    pub fn localhost(port: u16) -> Self {
        Self {
            host: "127.0.0.1".to_string(),
            port,
        }
    }

    pub fn new(host: impl Into<String>, port: u16) -> Self {
        Self {
            host: host.into(),
            port,
        }
    }

    /// 传给 `-p` 的形式。
    pub fn to_arg(&self) -> String {
        format!("{}:{}", self.host, self.port)
    }

    pub fn is_loopback(&self) -> bool {
        matches!(self.host.as_str(), "127.0.0.1" | "localhost" | "::1")
    }
}

pub struct CliClient {
    cli: PathBuf,
    endpoint: RpcEndpoint,
    timeout_ms: u64,
}

impl CliClient {
    pub const DEFAULT_TIMEOUT_MS: u64 = 800;

    pub fn new(cli: impl Into<PathBuf>, endpoint: RpcEndpoint) -> Self {
        Self {
            cli: cli.into(),
            endpoint,
            timeout_ms: Self::DEFAULT_TIMEOUT_MS,
        }
    }

    pub fn with_timeout(mut self, ms: u64) -> Self {
        self.timeout_ms = ms.max(50);
        self
    }

    pub fn cli_path(&self) -> &Path {
        &self.cli
    }

    pub fn endpoint(&self) -> &RpcEndpoint {
        &self.endpoint
    }

    /// 本机节点信息。
    pub fn node(&self) -> Result<NodeInfo> {
        let root = self.run_json(&["node"])?;
        let value = root.get("node").unwrap_or(&root);
        Ok(NodeInfo::from_value(value))
    }

    /// 全部 peer（含本机）。
    pub fn peers(&self) -> Result<Vec<PeerInfo>> {
        let root = self.run_json(&["peer"])?;
        let items = collect_items(&root, &["peers", "peer"])?;
        Ok(items.into_iter().map(PeerInfo::from_value).collect())
    }

    /// 仅远端 peer。
    pub fn remote_peers(&self) -> Result<Vec<PeerInfo>> {
        Ok(self.peers()?.into_iter().filter(|p| !p.is_self).collect())
    }

    /// 路由表。
    pub fn routes(&self) -> Result<Vec<RouteInfo>> {
        let root = self.run_json(&["route"])?;
        let items = collect_items(&root, &["routes", "route"])?;
        Ok(items.into_iter().map(RouteInfo::from_value).collect())
    }

    /// 数据面计数器。曲线只认这个——`peer[].rx_bytes` 是格式化字符串，不能累加。
    pub fn traffic(&self) -> Result<TrafficCounters> {
        let root = self.run_json(&["stats"])?;
        let items = collect_items(&root, &["stats"])?;
        Ok(TrafficCounters::from_stats(&items))
    }

    /// 一次采到拓扑 + 流量所需的最小集合。
    ///
    /// 分成两次子进程调用是**刻意**的：`stats` 输出的条目数随 peer 数增长，
    /// 与 `peer` 合并成一次调用会让超时预算不可控（见方案 §8.2 的 800ms 上限）。
    pub fn snapshot(&self) -> Result<(Vec<PeerInfo>, TrafficCounters)> {
        let peers = self.peers()?;
        let traffic = self.traffic()?;
        Ok((peers, traffic))
    }

    /// 轻量健康检查：能拿到 node 即视为控制面可用。
    pub fn ping(&self) -> Result<()> {
        self.node().map(|_| ())
    }

    fn run_json(&self, sub: &[&str]) -> Result<Value> {
        let stdout = self.run_raw(sub)?;
        let trimmed = stdout.trim();
        if trimmed.is_empty() {
            return Err(RpcError::Decode {
                reason: "empty stdout".into(),
                snippet: String::new(),
            });
        }
        serde_json::from_str(trimmed).map_err(|e| RpcError::Decode {
            reason: e.to_string(),
            snippet: trimmed.chars().take(160).collect(),
        })
    }

    /// 执行 `cli -o json -p <endpoint> <sub...>` 并带超时。
    fn run_raw(&self, sub: &[&str]) -> Result<String> {
        let mut cmd = Command::new(&self.cli);
        cmd.arg("-o")
            .arg("json")
            .arg("-p")
            .arg(self.endpoint.to_arg());
        for a in sub {
            cmd.arg(a);
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        // 不弹控制台窗口（GUI 进程里调用子进程时必须）。
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd.spawn().map_err(|e| RpcError::Spawn(e.to_string()))?;

        // 先接管管道再轮询，避免输出超过管道缓冲导致子进程阻塞、假超时。
        let mut out_pipe = child.stdout.take();
        let mut err_pipe = child.stderr.take();
        let out_thread = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(p) = out_pipe.as_mut() {
                let _ = p.read_to_end(&mut buf);
            }
            buf
        });
        let err_thread = std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(p) = err_pipe.as_mut() {
                let _ = p.read_to_end(&mut buf);
            }
            buf
        });

        let deadline = Instant::now() + Duration::from_millis(self.timeout_ms);
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) => {
                    if Instant::now() >= deadline {
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err(RpcError::Timeout(self.timeout_ms));
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(e) => return Err(RpcError::Spawn(e.to_string())),
            }
        };

        let out = out_thread.join().unwrap_or_default();
        let err = err_thread.join().unwrap_or_default();
        let stdout = String::from_utf8_lossy(&out).into_owned();
        let stderr = String::from_utf8_lossy(&err).into_owned();

        if !status.success() {
            return Err(classify_failure(stderr.trim(), status.code()));
        }

        Ok(stdout)
    }
}

/// 把 CLI 失败分类：控制面不可达 vs 其它。
///
/// `rpc_unreachable` 与 `faulted` 是两种完全不同的 UI 语义，不能混。
fn classify_failure(stderr: &str, code: Option<i32>) -> RpcError {
    let lower = stderr.to_ascii_lowercase();
    let unreachable = [
        "refused",
        "10061", // WSAECONNREFUSED
        "connection reset",
        "timed out",
        "timeout",
        "unavailable",
        "no route",
        "failed to connect",
        "connect error",
    ]
    .iter()
    .any(|needle| lower.contains(needle));

    if unreachable {
        return RpcError::NotReady;
    }

    RpcError::Exit {
        code,
        stderr: stderr.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoint_arg_format() {
        assert_eq!(RpcEndpoint::localhost(15891).to_arg(), "127.0.0.1:15891");
        assert!(RpcEndpoint::localhost(15891).is_loopback());
        assert!(!RpcEndpoint::new("0.0.0.0", 15888).is_loopback());
    }

    #[test]
    fn connection_errors_are_not_ready() {
        let e = classify_failure("Error: Connection refused (os error 10061)", Some(1));
        assert!(matches!(e, RpcError::NotReady));
        assert!(e.is_not_ready());
    }

    #[test]
    fn timeout_text_is_not_ready() {
        let e = classify_failure("request timed out after 3s", Some(1));
        assert!(matches!(e, RpcError::NotReady));
    }

    #[test]
    fn other_errors_stay_exit_errors() {
        let e = classify_failure("unexpected argument '--nope'", Some(2));
        assert!(matches!(e, RpcError::Exit { code: Some(2), .. }));
        assert!(!e.is_not_ready());
    }

    #[test]
    fn timeout_is_floor_limited() {
        let c = CliClient::new("cli", RpcEndpoint::localhost(1)).with_timeout(0);
        assert_eq!(c.timeout_ms, 50);
    }

    #[test]
    fn missing_binary_reports_spawn_error() {
        let c = CliClient::new("definitely-not-a-real-cli-binary", RpcEndpoint::localhost(1));
        let r = c.node();
        assert!(matches!(r, Err(RpcError::Spawn(_))), "{r:?}");
    }
}
