//! Wayland-specific XDG Desktop Portal (`ScreenCast` + `RemoteDesktop` + `restore_token`),
//! PipeWire remote FD negotiation, and `libei`/`reis` remote input boundary.
//! Completely isolated from X11 APIs.

use remotex_capture::{CaptureConfig, DisplayDescriptor};
use remotex_core::{CoreError, CoreResult};

#[derive(Debug, Clone, Default)]
pub struct WaylandPortalState {
    pub screencast_node_id: Option<u32>,
    pub pipewire_fd: Option<i32>,
    pub restore_token: Option<String>,
    pub eis_available: bool,
}

#[cfg(target_os = "linux")]
pub async fn open_wayland_screencast_session(
    config: &CaptureConfig,
    restore_token: Option<String>,
) -> CoreResult<WaylandPortalState> {
    use ashpd::desktop::screencast::{CursorMode, Screencast, SourceType};
    use ashpd::desktop::PersistMode;
    use std::os::fd::IntoRawFd;

    let proxy = Screencast::new().await.map_err(|e| {
        CoreError::PermissionDenied(format!("XDG ScreenCast portal unavailable: {e}"))
    })?;
    let session = proxy
        .create_session()
        .await
        .map_err(|e| CoreError::PermissionDenied(format!("Portal create_session failed: {e}")))?;

    let cursor_mode = if config.include_cursor {
        CursorMode::Embedded
    } else {
        CursorMode::Hidden
    };

    proxy
        .select_sources(
            &session,
            cursor_mode,
            SourceType::Monitor.into(),
            false,
            restore_token.as_deref(),
            PersistMode::ExplicitlyRevoked,
        )
        .await
        .map_err(|e| CoreError::PermissionDenied(format!("Portal select_sources failed: {e}")))?;

    let response = proxy
        .start(&session, &ashpd::WindowIdentifier::default())
        .await
        .map_err(|e| CoreError::PermissionDenied(format!("Portal start failed/cancelled: {e}")))?
        .response()
        .map_err(|e| CoreError::PermissionDenied(format!("User denied ScreenCast portal: {e}")))?;

    let stream = response.streams().first().ok_or_else(|| {
        CoreError::PermissionDenied("Portal returned zero PipeWire streams".to_string())
    })?;
    let fd = proxy
        .open_pipe_wire_remote(&session)
        .await
        .map_err(|e| CoreError::Internal(format!("open_pipe_wire_remote failed: {e}")))?;

    Ok(WaylandPortalState {
        screencast_node_id: Some(stream.pipe_wire_node_id()),
        pipewire_fd: Some(fd.into_raw_fd()),
        restore_token: response.restore_token().map(str::to_string),
        eis_available: false,
    })
}

#[cfg(not(target_os = "linux"))]
pub async fn open_wayland_screencast_session(
    _config: &CaptureConfig,
    _restore_token: Option<String>,
) -> CoreResult<WaylandPortalState> {
    Err(CoreError::CapabilityUnavailable(
        "Wayland XDG Desktop Portal is only available on Linux".to_string(),
    ))
}

pub fn list_wayland_displays_note() -> CoreResult<Vec<DisplayDescriptor>> {
    Err(CoreError::PermissionDenied(
        "On Wayland, display selection is brokered interactively by XDG Desktop Portal ScreenCast (no global display enumeration without permission)."
            .to_string(),
    ))
}
