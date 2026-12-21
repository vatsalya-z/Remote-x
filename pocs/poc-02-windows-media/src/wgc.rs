//! Windows Graphics Capture (`Windows.Graphics.Capture`) probe & fallback contract.
//! Note: WGC handles DPI/HDR/windowed/hybrid-GPU composition gracefully on Windows 10 1903+,
//! whereas DXGI Desktop Duplication offers lowest-latency full-desktop capture on matching adapters.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct WgcCapabilitySummary {
    pub is_supported_os_api: bool,
    pub notes: &'static str,
}

#[cfg(windows)]
pub fn probe_wgc_support() -> WgcCapabilitySummary {
    let supported = windows::Graphics::Capture::GraphicsCaptureSession::IsSupported().unwrap_or(false);
    WgcCapabilitySummary {
        is_supported_os_api: supported,
        notes: "Windows.Graphics.Capture checked via GraphicsCaptureSession::IsSupported()",
    }
}

#[cfg(not(windows))]
pub fn probe_wgc_support() -> WgcCapabilitySummary {
    WgcCapabilitySummary {
        is_supported_os_api: false,
        notes: "BLOCKED on non-Windows host",
    }
}
