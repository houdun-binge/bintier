#[derive(Debug, thiserror::Error)]
pub enum PlatformError {
    #[error("this operation requires administrator privileges (E5001)")]
    PermissionRequired,

    #[error("job object error: {0}")]
    JobObject(String),

    /// 开机自启写入 / 删除失败，`String` 是 `reg.exe` 的原样输出。
    #[error("autostart error: {0}")]
    Autostart(String),

    #[error("unsupported on this platform: {0}")]
    NotSupported(&'static str),
}

pub type Result<T> = std::result::Result<T, PlatformError>;
