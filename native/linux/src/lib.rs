//! Isolated Linux native platform adapter separating Wayland (`ashpd` XDG Portal,
//! PipeWire, `reis`/`libei`) from X11 (`x11rb` `XRandR`, `MIT-SHM`, `XTest`),
//! plus Freedesktop Secret Service (`oo7` D-Bus).

pub mod capture;
pub mod input;
pub mod keystore;
pub mod video;
pub mod wayland;
pub mod x11;

pub use capture::LinuxScreenCapturer;
pub use input::LinuxInputController;
pub use keystore::LinuxKeyStore;
pub use video::{probe_linux_video_hardware, LinuxVideoEncoder, LinuxVideoHardwareProbe};

use remotex_common::{DisplayServerKind, OsKind};
use remotex_platform::{
    CapabilityItem, CapabilityKey, CapabilityState, PermissionRequirement, PlatformAdapter,
    PlatformCapabilities,
};
use std::env;

#[derive(Debug, Default)]
pub struct LinuxPlatformAdapter;

impl LinuxPlatformAdapter {
    pub fn detect_display_server_from_env() -> DisplayServerKind {
        let session_type = env::var("XDG_SESSION_TYPE")
            .unwrap_or_default()
            .to_ascii_lowercase();
        if session_type == "wayland" || env::var_os("WAYLAND_DISPLAY").is_some() {
            DisplayServerKind::LinuxWayland
        } else if session_type == "x11" || env::var_os("DISPLAY").is_some() {
            DisplayServerKind::LinuxX11
        } else {
            DisplayServerKind::Unknown
        }
    }
}

impl PlatformAdapter for LinuxPlatformAdapter {
    fn adapter_name(&self) -> &'static str {
        "remotex-native-linux (Wayland Portal/PipeWire/libei + X11 x11rb + oo7)"
    }

    fn os(&self) -> OsKind {
        OsKind::Linux
    }

    fn display_server(&self) -> DisplayServerKind {
        Self::detect_display_server_from_env()
    }

    fn capabilities(&self) -> PlatformCapabilities {
        let display_server = self.display_server();
        let is_wayland = display_server == DisplayServerKind::LinuxWayland;
        let hw = probe_linux_video_hardware();

        let capture_detail = if is_wayland {
            format!(
                "Wayland: XDG Portal ScreenCast + PipeWire (VA-API={}, NVENC={}; awaits Linux HIL).",
                hw.vaapi_render_node_present, hw.nvenc_library_present
            )
        } else {
            format!(
                "X11: x11rb MIT-SHM/get_image + XRandR (VA-API={}, NVENC={}; awaits Linux HIL).",
                hw.vaapi_render_node_present, hw.nvenc_library_present
            )
        };

        let input_detail = if is_wayland {
            "Wayland: RemoteDesktop Portal + libei/reis (D-Bus fallback on older portals). Never /dev/uinput."
        } else {
            "X11: x11rb XTest (requires XTEST extension; awaits Linux HIL)."
        };

        PlatformCapabilities {
            adapter_name: self.adapter_name().to_string(),
            os: self.os(),
            display_server,
            capabilities: vec![
                CapabilityItem {
                    key: CapabilityKey::ScreenCapture,
                    label: "Screen Capture".to_string(),
                    state: if cfg!(target_os = "linux") {
                        CapabilityState::Experimental
                    } else {
                        CapabilityState::Unavailable
                    },
                    detail: capture_detail,
                },
                CapabilityItem {
                    key: CapabilityKey::RemoteInput,
                    label: "Remote Input".to_string(),
                    state: if cfg!(target_os = "linux") {
                        if is_wayland {
                            CapabilityState::PermissionRequired
                        } else {
                            CapabilityState::Experimental
                        }
                    } else {
                        CapabilityState::Unavailable
                    },
                    detail: input_detail.to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::MultiMonitor,
                    label: "Multi-Monitor".to_string(),
                    state: if cfg!(target_os = "linux") {
                        CapabilityState::Experimental
                    } else {
                        CapabilityState::Unavailable
                    },
                    detail: "PipeWire per-monitor streams (Wayland) / XRandR (X11).".to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::Clipboard,
                    label: "Clipboard Sync".to_string(),
                    state: CapabilityState::NotImplemented,
                    detail: "Portal Clipboard (Wayland) / XFixes (X11) planned separately."
                        .to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::AudioCapture,
                    label: "Audio Capture".to_string(),
                    state: CapabilityState::Unavailable,
                    detail: "Deferred to Post-MVP (PipeWire audio).".to_string(),
                },
            ],
            permissions_required: vec![
                PermissionRequirement {
                    id: "linux_xdg_portal_screencast".to_string(),
                    label: "XDG Desktop Portal ScreenCast (Wayland)".to_string(),
                    granted: if cfg!(target_os = "linux") && is_wayland {
                        Some(false)
                    } else {
                        None
                    },
                    detail: "GNOME and KDE Plasma require interactive Portal user approval on Wayland."
                        .to_string(),
                },
                PermissionRequirement {
                    id: "linux_xdg_portal_remotedesktop".to_string(),
                    label: "XDG Desktop Portal RemoteDesktop / libei (Wayland)".to_string(),
                    granted: if cfg!(target_os = "linux") && is_wayland {
                        Some(false)
                    } else {
                        None
                    },
                    detail: "Required for authorized pointer/keyboard input on Wayland without root."
                        .to_string(),
                },
            ],
            integration_notes: vec![
                "Wayland and X11 use completely separate capture, input, and clipboard pipelines."
                    .to_string(),
                "Freedesktop Secret Service (oo7 D-Bus) prohibits plaintext file fallback."
                    .to_string(),
                "Physical Ubuntu/Debian/Fedora GNOME & KDE Wayland/X11 HIL testing required before release."
                    .to_string(),
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(not(target_os = "linux"))]
    use remotex_core::CoreError;
    #[cfg(not(target_os = "linux"))]
    use remotex_crypto::SecureKeyStore;

    #[test]
    fn linux_adapter_documents_wayland_vs_x11_separation() {
        let adapter = LinuxPlatformAdapter;
        let caps = adapter.capabilities();
        assert_eq!(caps.os, OsKind::Linux);
        assert!(caps
            .integration_notes
            .iter()
            .any(|n| n.contains("Wayland") && n.contains("X11")));
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn non_linux_host_fails_closed_honestly() {
        let store = LinuxKeyStore;
        assert!(matches!(
            store.store_secret("svc", "acc", b"secret"),
            Err(CoreError::KeyringUnavailable(_))
        ));
        assert!(!store.is_os_backed());
    }
}
