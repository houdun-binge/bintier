#[derive(Debug, thiserror::Error)]
pub enum PlatformError {
    #[error("this operation requires administrator privileges (E5001)")]
    PermissionRequired,

    #[error("job object error: {0}")]
    JobObject(String),

    #[error("unsupported on this platform: {0}")]
    NotSupported(&'static str),
}

pub type Result<T> = std::result::Result<T, PlatformError>;
