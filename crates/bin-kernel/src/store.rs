//! 内核版本目录：列出、校验、探测、导入。

use std::path::{Path, PathBuf};
use std::process::Command;

use bin_config::time::now_iso8601;
use bin_config::KernelChannel;
use sha2::{Digest, Sha256};

use crate::capability::Capabilities;
use crate::error::{KernelError, Result};
use crate::manifest::{current_arch, current_os, dir_name_for, FileDigests, KernelManifest, Origin};
use crate::version::KernelVersion;

pub const CAP_FILE: &str = "cap.txt";

/// 已安装的内核。
#[derive(Debug, Clone)]
pub struct KernelInstall {
    pub manifest: KernelManifest,
    pub dir: PathBuf,
}

impl KernelInstall {
    pub fn core_path(&self) -> PathBuf {
        self.dir.join(core_file_name())
    }

    pub fn cli_path(&self) -> PathBuf {
        self.dir.join(cli_file_name())
    }

    pub fn capabilities(&self) -> Capabilities {
        self.manifest.capabilities()
    }
}

/// 校验结果。失败时返回报告而不是 `Err`，方便 UI 展示两个哈希。
#[derive(Debug, Clone)]
pub struct VerifyReport {
    pub version: KernelVersion,
    pub core_ok: bool,
    pub cli_ok: bool,
    pub expected_core: String,
    pub actual_core: String,
    pub expected_cli: String,
    pub actual_cli: String,
}

impl VerifyReport {
    pub fn is_ok(&self) -> bool {
        self.core_ok && self.cli_ok
    }
}

pub struct KernelStore {
    root: PathBuf,
}

impl KernelStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn dir_for(&self, version: &KernelVersion) -> PathBuf {
        self.root.join(dir_name_for(version))
    }

    /// 列出本机全部可用内核（manifest 解析失败的直接跳过）。
    pub fn list(&self) -> Result<Vec<KernelManifest>> {
        let mut out = Vec::new();
        let entries = match std::fs::read_dir(&self.root) {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(out),
            Err(e) => return Err(KernelError::io(&self.root, e)),
        };
        for entry in entries {
            let entry = entry.map_err(|e| KernelError::io(&self.root, e))?;
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            if let Ok(m) = KernelManifest::load(&dir) {
                // 只列当前平台可用的内核。
                if m.os == current_os() && m.arch == current_arch() {
                    out.push(m);
                }
            }
        }
        out.sort_by(|a, b| b.version.cmp(&a.version));
        Ok(out)
    }

    pub fn is_installed(&self, version: &KernelVersion) -> bool {
        KernelManifest::manifest_path(&self.dir_for(version)).exists()
    }

    pub fn install(&self, version: &KernelVersion) -> Result<KernelInstall> {
        let dir = self.dir_for(version);
        if !dir.exists() {
            return Err(KernelError::NotFound(version.to_string()));
        }
        let manifest = KernelManifest::load(&dir)?;
        let install = KernelInstall { manifest, dir };
        if !install.core_path().exists() {
            return Err(KernelError::BinaryMissing(
                install.dir.display().to_string(),
            ));
        }
        Ok(install)
    }

    pub fn require_verified(&self, version: &KernelVersion) -> Result<KernelInstall> {
        let install = self.install(version)?;
        let report = self.verify(version)?;
        if !report.is_ok() {
            let file = if !report.core_ok { "core" } else { "cli" };
            return Err(KernelError::Corrupted {
                version: version.to_string(),
                file: file.to_string(),
            });
        }
        Ok(install)
    }

    /// SHA256 校验。不抛错，全部结果放进报告。
    pub fn verify(&self, version: &KernelVersion) -> Result<VerifyReport> {
        let install = self.install(version)?;
        let expected_core = install.manifest.sha256.core.clone();
        let expected_cli = install.manifest.sha256.cli.clone();
        let actual_core = sha256_file(&install.core_path())?;
        let actual_cli = sha256_file(&install.cli_path())?;

        Ok(VerifyReport {
            version: version.clone(),
            core_ok: eq_ignore_case(&expected_core, &actual_core),
            cli_ok: eq_ignore_case(&expected_cli, &actual_cli),
            expected_core,
            actual_core,
            expected_cli,
            actual_cli,
        })
    }

    /// 跑一次 `--help`，把长参数指纹写进 manifest。
    ///
    /// 这是唯一被允许的「版本判断」方式：问二进制自己支持什么。
    pub fn probe(&self, version: &KernelVersion) -> Result<Capabilities> {
        let install = self.install(version)?;
        let core = install.core_path();

        let output = Command::new(&core)
            .arg("--help")
            .output()
            .map_err(|e| KernelError::Probe {
                path: core.clone(),
                reason: e.to_string(),
            })?;

        let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
        text.push_str(&String::from_utf8_lossy(&output.stderr));

        if text.trim().is_empty() {
            return Err(KernelError::Probe {
                path: core.clone(),
                reason: describe_empty_probe(output.status.code(), &install.dir),
            });
        }

        let caps = Capabilities::from_help_text(&text);
        if caps.is_empty() {
            return Err(KernelError::Probe {
                path: core,
                reason: "no long flags found in --help output".into(),
            });
        }

        let cap_file = install.dir.join(CAP_FILE);
        std::fs::write(&cap_file, caps.to_vec().join("\n")).map_err(|e| KernelError::io(&cap_file, e))?;

        let mut manifest = install.manifest;
        manifest.capabilities = caps.to_vec();
        manifest.save(&install.dir)?;

        Ok(caps)
    }

    /// 导入本地内核。不联网校验，但 `origin` 标为 `local`。
    pub fn import_local(
        &self,
        version: &KernelVersion,
        channel: KernelChannel,
        core_src: &Path,
        cli_src: &Path,
    ) -> Result<KernelInstall> {
        if !core_src.is_file() {
            return Err(KernelError::BinaryMissing(core_src.display().to_string()));
        }
        if !cli_src.is_file() {
            return Err(KernelError::BinaryMissing(cli_src.display().to_string()));
        }

        let dir = self.dir_for(version);
        if dir.exists() {
            return Err(KernelError::Manifest {
                path: dir,
                reason: "kernel version already installed; remove it first".into(),
            });
        }
        std::fs::create_dir_all(&dir).map_err(|e| KernelError::io(&dir, e))?;

        let core_dst = dir.join(core_file_name());
        let cli_dst = dir.join(cli_file_name());
        copy_executable(core_src, &core_dst)?;
        copy_executable(cli_src, &cli_dst)?;

        // 伴生文件：官方 zip 里 easytier-core.exe 依赖同目录的 wintun.dll / Packet.dll。
        // 只拷 exe 会导致子进程以 0xC0000135 退出，而日志里只有一行「empty output」。
        let companions = copy_companions(core_src, &dir)?;

        let digests = FileDigests {
            core: sha256_file(&core_dst)?,
            cli: sha256_file(&cli_dst)?,
        };

        let mut manifest = KernelManifest::new(
            version.clone(),
            Origin::Local,
            digests,
            now_iso8601(),
        );
        manifest.channel = channel;
        manifest.source = Some(format!(
            "local:{}",
            core_src.display()
        ));
        manifest.companions = companions;
        manifest.limits.push("local-import".to_string());
        manifest.limits.push("no-checksum-vs-upstream".to_string());
        manifest.save(&dir)?;

        Ok(KernelInstall { manifest, dir })
    }
}

/// 拷贝内核二进制同目录下的伴生动态库。
///
/// 只认这些后缀：`dll` / `so` / `dylib`（运行期依赖）与 `sys`（Windows 驱动）。
/// 不做「整目录复制」——官方包里还有 `easytier-web.exe` 这类 24MB 的无关程序。
fn copy_companions(core_src: &Path, dst_dir: &Path) -> Result<Vec<String>> {
    const EXTS: [&str; 4] = ["dll", "so", "dylib", "sys"];

    let Some(src_dir) = core_src.parent() else {
        return Ok(Vec::new());
    };

    let entries = match std::fs::read_dir(src_dir) {
        Ok(e) => e,
        Err(_) => return Ok(Vec::new()),
    };

    let mut copied = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        if !EXTS.contains(&ext.to_ascii_lowercase().as_str()) {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let dst = dst_dir.join(name);
        std::fs::copy(&path, &dst).map_err(|e| KernelError::io(&dst, e))?;
        copied.push(name.to_string());
    }

    copied.sort();
    Ok(copied)
}

/// 把「跑不起来」翻译成人能看懂的一句话。
///
/// 实测：只拷 `easytier-core.exe` 而不拷 `wintun.dll` 时，进程退出码是
/// `-1073741515`（即 `0xC0000135` STATUS_DLL_NOT_FOUND），输出为空。
fn describe_empty_probe(code: Option<i32>, dir: &Path) -> String {
    match code {
        Some(-1073741515) => format!(
            "Windows 缺少运行期 DLL（0xC0000135）。把官方包里的 wintun.dll / Packet.dll              复制到 {} 后重试",
            dir.display()
        ),
        Some(0) => "无任何输出（exit=0），该二进制可能不支持 --help".to_string(),
        Some(c) => format!("无任何输出（exit={c}），二进制可能损坏或不可执行"),
        None => "进程被信号终止，无任何输出".to_string(),
    }
}

pub fn core_file_name() -> &'static str {
    if cfg!(windows) {
        "core.exe"
    } else {
        "core"
    }
}

pub fn cli_file_name() -> &'static str {
    if cfg!(windows) {
        "cli.exe"
    } else {
        "cli"
    }
}

pub fn sha256_file(path: &Path) -> Result<String> {
    let bytes = std::fs::read(path).map_err(|e| KernelError::io(path, e))?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok(hex::encode(hasher.finalize()))
}

fn eq_ignore_case(a: &str, b: &str) -> bool {
    a.trim().eq_ignore_ascii_case(b.trim())
}

fn copy_executable(src: &Path, dst: &Path) -> Result<()> {
    std::fs::copy(src, dst).map_err(|e| KernelError::io(dst, e))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = std::fs::metadata(dst)
            .map_err(|e| KernelError::io(dst, e))?
            .permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(dst, perms).map_err(|e| KernelError::io(dst, e))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_store() -> (KernelStore, PathBuf) {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQ: AtomicU64 = AtomicU64::new(0);
        let n = SEQ.fetch_add(1, Ordering::Relaxed);
        let root = std::env::temp_dir().join(format!(
            "bintier-kstore-{}-{}",
            std::process::id(),
            n
        ));
        std::fs::create_dir_all(&root).unwrap();
        (KernelStore::new(&root), root)
    }

    #[test]
    fn empty_store_lists_nothing() {
        let (s, root) = temp_store();
        assert!(s.list().unwrap().is_empty());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn missing_kernel_is_not_installed() {
        let (s, root) = temp_store();
        let v = KernelVersion::parse("2.6.4").unwrap();
        assert!(!s.is_installed(&v));
        assert!(matches!(s.install(&v), Err(KernelError::NotFound(_))));
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn import_local_computes_digests_and_limits() {
        let (s, root) = temp_store();
        let src_dir = root.join("src");
        std::fs::create_dir_all(&src_dir).unwrap();
        let core = src_dir.join(if cfg!(windows) { "easytier-core.exe" } else { "easytier-core" });
        let cli = src_dir.join(if cfg!(windows) { "easytier-cli.exe" } else { "easytier-cli" });
        std::fs::write(&core, b"core-binary").unwrap();
        std::fs::write(&cli, b"cli-binary").unwrap();

        let v = KernelVersion::parse("2.6.4").unwrap();
        let install = s
            .import_local(&v, KernelChannel::Stable, &core, &cli)
            .unwrap();

        assert!(install.core_path().exists());
        assert_eq!(install.manifest.sha256.core, sha256_file(&install.core_path()).unwrap());
        assert!(!install.manifest.is_stable(), "local import must not be stable");
        assert!(install.manifest.limits.iter().any(|l| l == "local-import"));

        let report = s.verify(&v).unwrap();
        assert!(report.is_ok());

        // 列表能读到，并按版本倒序
        let all = s.list().unwrap();
        assert_eq!(all.len(), 1);

        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn tampered_binary_fails_verify() {
        let (s, root) = temp_store();
        let src_dir = root.join("src2");
        std::fs::create_dir_all(&src_dir).unwrap();
        let core = src_dir.join("core.bin");
        let cli = src_dir.join("cli.bin");
        std::fs::write(&core, b"core-binary").unwrap();
        std::fs::write(&cli, b"cli-binary").unwrap();

        let v = KernelVersion::parse("2.7.1").unwrap();
        let install = s.import_local(&v, KernelChannel::Prerelease, &core, &cli).unwrap();

        std::fs::write(install.core_path(), b"tampered").unwrap();
        let report = s.verify(&v).unwrap();
        assert!(!report.is_ok());
        assert!(matches!(
            s.require_verified(&v),
            Err(KernelError::Corrupted { .. })
        ));

        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn import_refuses_existing_version() {
        let (s, root) = temp_store();
        let src_dir = root.join("src3");
        std::fs::create_dir_all(&src_dir).unwrap();
        let core = src_dir.join("core.bin");
        let cli = src_dir.join("cli.bin");
        std::fs::write(&core, b"c").unwrap();
        std::fs::write(&cli, b"d").unwrap();

        let v = KernelVersion::parse("2.6.4").unwrap();
        s.import_local(&v, KernelChannel::Stable, &core, &cli).unwrap();
        assert!(s.import_local(&v, KernelChannel::Stable, &core, &cli).is_err());

        let _ = std::fs::remove_dir_all(root);
    }
}
