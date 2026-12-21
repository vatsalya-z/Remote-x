use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

pub const APP_NAME: &str = "RemoteX";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OsKind {
    Windows,
    Macos,
    Linux,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CpuArch {
    X86_64,
    Arm64,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DisplayServerKind {
    WindowsDesktop,
    MacosQuartz,
    LinuxWayland,
    LinuxX11,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BuildMetadata {
    pub app_name: String,
    pub version: String,
    pub os: OsKind,
    pub arch: CpuArch,
    pub generated_at: DateTime<Utc>,
}

impl BuildMetadata {
    pub fn current(os: OsKind, arch: CpuArch) -> Self {
        Self {
            app_name: APP_NAME.to_string(),
            version: APP_VERSION.to_string(),
            os,
            arch,
            generated_at: Utc::now(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_metadata_contains_app_name_and_version() {
        let meta = BuildMetadata::current(OsKind::Macos, CpuArch::Arm64);
        assert_eq!(meta.app_name, "RemoteX");
        assert!(!meta.version.is_empty());
        assert_eq!(meta.os, OsKind::Macos);
    }
}
