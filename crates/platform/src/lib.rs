use remotex_common::{CpuArch, DisplayServerKind, OsKind};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CapabilityState {
    NotImplemented,
    PermissionRequired,
    Unavailable,
    Experimental,
    Supported,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CapabilityKey {
    ScreenCapture,
    RemoteInput,
    MultiMonitor,
    Clipboard,
    AudioCapture,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CapabilityItem {
    pub key: CapabilityKey,
    pub label: String,
    pub state: CapabilityState,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PermissionRequirement {
    pub id: String,
    pub label: String,
    /// `None` when not probed or not applicable without active OS session query.
    pub granted: Option<bool>,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformCapabilities {
    pub adapter_name: String,
    pub os: OsKind,
    pub display_server: DisplayServerKind,
    pub capabilities: Vec<CapabilityItem>,
    pub permissions_required: Vec<PermissionRequirement>,
    pub integration_notes: Vec<String>,
}

/// Platform adapter contract implemented separately inside `native/{windows,macos,linux}`.
pub trait PlatformAdapter: Send + Sync {
    fn adapter_name(&self) -> &'static str;
    fn os(&self) -> OsKind;
    fn display_server(&self) -> DisplayServerKind;
    fn capabilities(&self) -> PlatformCapabilities;
}

/// Compile-time target OS detection without pulling OS-specific dependencies.
pub fn detect_host_os() -> OsKind {
    if cfg!(target_os = "windows") {
        OsKind::Windows
    } else if cfg!(target_os = "macos") {
        OsKind::Macos
    } else if cfg!(target_os = "linux") {
        OsKind::Linux
    } else {
        OsKind::Unknown
    }
}

pub fn detect_cpu_arch() -> CpuArch {
    if cfg!(target_arch = "x86_64") {
        CpuArch::X86_64
    } else if cfg!(target_arch = "aarch64") {
        CpuArch::Arm64
    } else {
        CpuArch::Unknown
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_known_target_os_and_arch() {
        let os = detect_host_os();
        let arch = detect_cpu_arch();
        assert_ne!(os, OsKind::Unknown);
        assert_ne!(arch, CpuArch::Unknown);
    }
}
