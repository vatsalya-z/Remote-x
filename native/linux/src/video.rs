//! Linux VA-API (`/dev/dri/renderD*`) and NVENC (`libnvidia-encode.so.1`) runtime probes.
//! Never claims hardware encoding acceleration unless verified on real Linux GPU hardware.

use remotex_capture::CapturedFrame;
use remotex_core::{CoreError, CoreResult};
use remotex_video::{
    EncodedPacket, EncoderConfig, VideoCodecBackendInfo, VideoEncoder, OPENH264_FALLBACK_POLICY,
};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinuxVideoHardwareProbe {
    pub vaapi_render_node_present: bool,
    pub nvenc_library_present: bool,
}

pub fn probe_linux_video_hardware() -> LinuxVideoHardwareProbe {
    #[cfg(target_os = "linux")]
    {
        let vaapi = Path::new("/dev/dri/renderD128").exists();
        let nvenc = Path::new("/usr/lib/x86_64-linux-gnu/libnvidia-encode.so.1").exists()
            || Path::new("/usr/lib64/libnvidia-encode.so.1").exists();
        LinuxVideoHardwareProbe {
            vaapi_render_node_present: vaapi,
            nvenc_library_present: nvenc,
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = Path::new("/");
        LinuxVideoHardwareProbe {
            vaapi_render_node_present: false,
            nvenc_library_present: false,
        }
    }
}

pub struct LinuxVideoEncoder {
    probe: LinuxVideoHardwareProbe,
}

impl LinuxVideoEncoder {
    pub fn new(_config: &EncoderConfig) -> CoreResult<Self> {
        #[cfg(target_os = "linux")]
        {
            Ok(Self {
                probe: probe_linux_video_hardware(),
            })
        }
        #[cfg(not(target_os = "linux"))]
        {
            Err(CoreError::CapabilityUnavailable(
                "Linux VA-API/NVENC encoder is only available on Linux".to_string(),
            ))
        }
    }
}

impl VideoEncoder for LinuxVideoEncoder {
    fn backend_info(&self) -> VideoCodecBackendInfo {
        VideoCodecBackendInfo {
            backend_name: format!(
                "Linux VA-API (present={}) / NVENC (present={})",
                self.probe.vaapi_render_node_present, self.probe.nvenc_library_present
            ),
            hardware_accelerated: self.probe.vaapi_render_node_present
                || self.probe.nvenc_library_present,
            verified_on_hardware: false,
            licensing_note: OPENH264_FALLBACK_POLICY.to_string(),
        }
    }

    fn encode(&mut self, _frame: &CapturedFrame) -> CoreResult<Option<EncodedPacket>> {
        Err(CoreError::NotImplemented(
            "Linux VA-API/NVENC frame encoding awaits physical Linux GPU HIL validation"
                .to_string(),
        ))
    }

    fn set_bitrate_bps(&mut self, _bitrate_bps: u32) -> CoreResult<()> {
        Err(CoreError::NotImplemented(
            "Linux VA-API/NVENC dynamic bitrate awaits physical Linux GPU validation".to_string(),
        ))
    }

    fn request_keyframe(&mut self) -> CoreResult<()> {
        Err(CoreError::NotImplemented(
            "Linux VA-API/NVENC keyframe request awaits physical Linux GPU validation".to_string(),
        ))
    }

    fn flush(&mut self) -> CoreResult<Vec<EncodedPacket>> {
        Ok(Vec::new())
    }
}
