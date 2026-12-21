//! Live macOS TCC permission checks. Never bypasses macOS privacy controls.

pub fn preflight_screen_recording() -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        Some(unsafe { crate::ffi::rx_macos_preflight_screen_capture() })
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

pub fn request_screen_recording() -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        Some(unsafe { crate::ffi::rx_macos_request_screen_capture() })
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

pub fn check_accessibility(prompt: bool) -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        Some(unsafe { crate::ffi::rx_macos_is_accessibility_trusted(prompt) })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = prompt;
        None
    }
}
