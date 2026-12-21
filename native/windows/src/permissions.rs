//! Windows PerMonitorV2 DPI awareness and UIPI / Secure Desktop boundary probes.

/// Attempts to opt the current process into `PerMonitorV2` DPI awareness.
pub fn ensure_per_monitor_v2_dpi() -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::HiDpi::{
            SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
        };
        unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2).is_ok() }
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

/// Probes whether the active input desktop is reachable (returns `Some(false)` when
/// Windows UAC / Winlogon Secure Desktop blocks standard user processes).
pub fn is_input_desktop_accessible() -> Option<bool> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::System::StationsAndDesktops::{
            CloseDesktop, OpenInputDesktop, DESKTOP_ACCESS_FLAGS, DESKTOP_CONTROL_FLAGS,
        };
        unsafe {
            match OpenInputDesktop(
                DESKTOP_CONTROL_FLAGS(0),
                false,
                DESKTOP_ACCESS_FLAGS(0x0100),
            ) {
                Ok(hdesk) => {
                    let _ = CloseDesktop(hdesk);
                    Some(true)
                }
                Err(_) => Some(false),
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

/// Checks whether Windows Graphics Capture (WGC) APIs report OS support.
pub fn is_wgc_supported() -> Option<bool> {
    #[cfg(target_os = "windows")]
    {
        use windows::Graphics::Capture::GraphicsCaptureSession;
        Some(GraphicsCaptureSession::IsSupported().unwrap_or(false))
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}
