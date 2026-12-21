//! Linux codec availability probe (VA-API via `vainfo`, NVIDIA NVENC via `nvidia-smi` / `/dev/nvidia*`, OpenH264 licensing check).

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct LinuxCodecProbe {
    pub vainfo_found: bool,
    pub vaapi_h264_encode_reported: bool,
    pub nvidia_gpu_found: bool,
    pub dri_render_nodes: Vec<String>,
    pub openh264_bsd_fallback_policy: &'static str,
}

#[cfg(target_os = "linux")]
pub fn probe_codecs() -> LinuxCodecProbe {
    use std::process::Command;

    let dri_render_nodes = std::fs::read_dir("/dev/dri")
        .ok()
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .map(|e| e.path().display().to_string())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let vainfo_out = Command::new("vainfo").output().ok();
    let vainfo_found = vainfo_out.as_ref().map(|o| o.status.success()).unwrap_or(false);
    let vaapi_h264_encode_reported = vainfo_out
        .as_ref()
        .map(|o| {
            let text = String::from_utf8_lossy(&o.stdout);
            text.contains("VAProfileH264") && text.contains("VAEntrypointEncSlice")
        })
        .unwrap_or(false);

    let nvidia_gpu_found = std::path::Path::new("/dev/nvidia0").exists()
        || Command::new("nvidia-smi")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);

    LinuxCodecProbe {
        vainfo_found,
        vaapi_h264_encode_reported,
        nvidia_gpu_found,
        dri_render_nodes,
        openh264_bsd_fallback_policy: "BSD-2-Clause Cisco OpenH264 permitted for fallback; commercial royalty cap thresholds must be verified by legal review if bundled directly vs Cisco prebuilt download",
    }
}

#[cfg(not(target_os = "linux"))]
pub fn probe_codecs_blocked() -> LinuxCodecProbe {
    LinuxCodecProbe {
        vainfo_found: false,
        vaapi_h264_encode_reported: false,
        nvidia_gpu_found: false,
        dri_render_nodes: Vec::new(),
        openh264_bsd_fallback_policy: "BLOCKED on non-Linux host",
    }
}
