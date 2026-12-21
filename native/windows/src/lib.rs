//! Isolated Windows native platform adapter (`DXGI`, `WGC`, `Media Foundation`,
//! `SendInput` with UIPI/Secure Desktop awareness, and `DPAPI` + Credential Manager).

pub mod capture;
pub mod clipboard;
pub mod input;
pub mod keystore;
pub mod permissions;
pub mod video;

pub use capture::{enumerate_windows_displays, WindowsScreenCapturer};
pub use clipboard::WindowsClipboard;
pub use input::{dom_code_to_win_scancode, WindowsInputController};
pub use keystore::WindowsKeyStore;
pub use permissions::{ensure_per_monitor_v2_dpi, is_input_desktop_accessible, is_wgc_supported};
pub use video::{probe_hardware_h264_mft_count, WindowsMfEncoder};

use remotex_common::{DisplayServerKind, OsKind};
use remotex_platform::{
    CapabilityItem, CapabilityKey, CapabilityState, PermissionRequirement, PlatformAdapter,
    PlatformCapabilities,
};

#[derive(Debug, Default)]
pub struct WindowsPlatformAdapter;

impl PlatformAdapter for WindowsPlatformAdapter {
    fn adapter_name(&self) -> &'static str {
        "remotex-native-windows (DXGI + WGC + MF + SendInput + DPAPI)"
    }

    fn os(&self) -> OsKind {
        OsKind::Windows
    }

    fn display_server(&self) -> DisplayServerKind {
        DisplayServerKind::WindowsDesktop
    }

    fn capabilities(&self) -> PlatformCapabilities {
        let desktop_ok = is_input_desktop_accessible();
        let wgc_ok = is_wgc_supported();
        let hw_mfts = video::probe_hardware_h264_mft_count();

        PlatformCapabilities {
            adapter_name: self.adapter_name().to_string(),
            os: self.os(),
            display_server: self.display_server(),
            capabilities: vec![
                CapabilityItem {
                    key: CapabilityKey::ScreenCapture,
                    label: "Screen Capture".to_string(),
                    state: if cfg!(target_os = "windows") {
                        CapabilityState::Experimental
                    } else {
                        CapabilityState::Unavailable
                    },
                    detail: format!(
                        "DXGI Desktop Duplication + Media Foundation H.264 encoder implemented (pending Windows GPU HIL); WGC supported={wgc_ok:?}; HW H.264 MFTs={hw_mfts:?}."
                    ),
                },
                CapabilityItem {
                    key: CapabilityKey::RemoteInput,
                    label: "Remote Input".to_string(),
                    state: match desktop_ok {
                        Some(true) => CapabilityState::Experimental,
                        Some(false) => CapabilityState::PermissionRequired,
                        None => CapabilityState::Unavailable,
                    },
                    detail: "Win32 SendInput with MOUSEEVENTF_VIRTUALDESK & scancodes (UIPI/Secure Desktop aware)."
                        .to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::MultiMonitor,
                    label: "Multi-Monitor".to_string(),
                    state: if cfg!(target_os = "windows") {
                        CapabilityState::Experimental
                    } else {
                        CapabilityState::Unavailable
                    },
                    detail: "IDXGIFactory1 EnumOutputs + GetDpiForMonitor + PerMonitorV2 DPI."
                        .to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::Clipboard,
                    label: "Clipboard Sync".to_string(),
                    state: if cfg!(target_os = "windows") {
                        CapabilityState::Experimental
                    } else {
                        CapabilityState::Unavailable
                    },
                    detail: "Win32 CF_UNICODETEXT + GetClipboardSequenceNumber (64 KiB cap; pending Windows HIL)."
                        .to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::AudioCapture,
                    label: "Audio Capture".to_string(),
                    state: CapabilityState::Unavailable,
                    detail: "Deferred to Post-MVP (WASAPI loopback).".to_string(),
                },
            ],
            permissions_required: vec![PermissionRequirement {
                id: "windows_uipi".to_string(),
                label: "UIPI / Elevated Window Boundary".to_string(),
                granted: desktop_ok,
                detail:
                    "Unelevated host processes cannot inject input into Administrator/UAC Secure Desktop windows."
                        .to_string(),
            }],
            integration_notes: vec![
                "DPAPI CryptProtectData + Windows Credential Manager implemented with zero plaintext fallback."
                    .to_string(),
                "Physical Windows 10/11 GPU hardware validation remains required before production release."
                    .to_string(),
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(not(target_os = "windows"))]
    use remotex_core::CoreError;
    #[cfg(not(target_os = "windows"))]
    use remotex_crypto::SecureKeyStore;

    #[test]
    fn windows_scancode_mapping_covers_common_keys() {
        assert_eq!(dom_code_to_win_scancode("KeyA"), Some((0x1E, false)));
        assert_eq!(dom_code_to_win_scancode("MetaLeft"), Some((0x5B, true)));
        assert_eq!(dom_code_to_win_scancode("ControlRight"), Some((0x1D, true)));
        assert_eq!(dom_code_to_win_scancode("Unknown"), None);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn non_windows_host_fails_closed_honestly() {
        let store = WindowsKeyStore;
        assert!(matches!(
            store.store_secret("svc", "acc", b"secret"),
            Err(CoreError::KeyringUnavailable(_))
        ));
        assert!(!store.is_os_backed());
        assert!(
            WindowsPlatformAdapter.capabilities().permissions_required[0]
                .granted
                .is_none()
        );
    }
}
