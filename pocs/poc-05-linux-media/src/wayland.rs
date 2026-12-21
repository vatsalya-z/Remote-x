//! Wayland portal + PipeWire + libei probe & implementation scaffold.
//! Evaluates XDG Desktop Portal ScreenCast, RemoteDesktop, Clipboard portals,
//! PipeWire DMA-BUF vs MemFd buffer types, and `reis` (libei) authorized input.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct WaylandCapabilities {
    pub session_type: String,
    pub desktop_env: String,
    pub screencast_portal_checked: bool,
    pub remote_desktop_portal_checked: bool,
    pub clipboard_portal_checked: bool,
    pub libei_supported: bool,
    pub pipewire_socket_present: bool,
    pub notes: Vec<String>,
}

#[cfg(target_os = "linux")]
pub async fn probe_wayland() -> WaylandCapabilities {
    let session_type = std::env::var("XDG_SESSION_TYPE").unwrap_or_default();
    let desktop_env = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
    let runtime_dir = std::env::var("XDG_RUNTIME_DIR").unwrap_or_default();
    let pw_sock = !runtime_dir.is_empty()
        && std::path::Path::new(&format!("{runtime_dir}/pipewire-0")).exists();

    let mut notes = Vec::new();
    let screencast_ok = ashpd::desktop::screencast::Screencast::new().await.is_ok();
    let remote_desktop_ok = ashpd::desktop::remote_desktop::RemoteDesktop::new().await.is_ok();
    let clipboard_ok = ashpd::desktop::clipboard::Clipboard::new().await.is_ok();

    if desktop_env.to_uppercase().contains("KDE") {
        notes.push("KDE Plasma KWin: validate RemoteDesktop ConnectToEIS vs D-Bus input fallback and fractional scale logical coordinates".into());
    } else if desktop_env.to_uppercase().contains("GNOME") {
        notes.push("GNOME Mutter: verify ScreenCast + RemoteDesktop restore_token persistence and libei ConnectToEIS handshake".into());
    }

    WaylandCapabilities {
        session_type,
        desktop_env,
        screencast_portal_checked: screencast_ok,
        remote_desktop_portal_checked: remote_desktop_ok,
        clipboard_portal_checked: clipboard_ok,
        libei_supported: remote_desktop_ok,
        pipewire_socket_present: pw_sock,
        notes,
    }
}

#[cfg(not(target_os = "linux"))]
pub fn probe_wayland_blocked() -> WaylandCapabilities {
    WaylandCapabilities {
        session_type: "non-linux".into(),
        desktop_env: "n/a".into(),
        screencast_portal_checked: false,
        remote_desktop_portal_checked: false,
        clipboard_portal_checked: false,
        libei_supported: false,
        pipewire_socket_present: false,
        notes: vec!["BLOCKED: Linux Wayland/Portal runtime not available on host OS.".into()],
    }
}
