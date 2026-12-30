//! Isolated macOS native platform adapter (`ScreenCaptureKit`, `VideoToolbox`,
//! `CoreGraphics` input, live TCC permissions, and Apple Keychain storage).

pub mod capture;
pub mod clipboard;
mod ffi;
pub mod input;
pub mod keychain;
pub mod permissions;
pub mod video;

pub use capture::{display_reconfig_generation, enumerate_macos_displays, MacOsScreenCapturer};
pub use clipboard::{MacOsClipboard, MAX_CLIPBOARD_UTF8_BYTES};
pub use input::{dom_code_to_mac_keycode, MacOsInputController};
pub use keychain::MacOsKeychainStore;
pub use permissions::{check_accessibility, preflight_screen_recording, request_screen_recording};
pub use video::{MacOsVideoToolboxDecoder, MacOsVideoToolboxEncoder};

use remotex_common::{DisplayServerKind, OsKind};
use remotex_platform::{
    CapabilityItem, CapabilityKey, CapabilityState, PermissionRequirement, PlatformAdapter,
    PlatformCapabilities,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MacOsHardwareProfile {
    pub chip: String,
    pub model: String,
    pub os_version: String,
    pub os_build: String,
    pub total_ram_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessResourceUsage {
    pub rss_mb: f64,
    pub cpu_time_ms: f64,
}

pub fn query_macos_hardware_profile() -> MacOsHardwareProfile {
    #[cfg(target_os = "macos")]
    {
        let mut raw = ffi::RxMacHardwareProfile {
            chip: [0; 128],
            model: [0; 64],
            os_version: [0; 64],
            os_build: [0; 32],
            total_ram_bytes: 0,
        };
        unsafe { ffi::rx_macos_query_hardware_profile(&mut raw) };
        MacOsHardwareProfile {
            chip: ffi::c_buf_to_string(&raw.chip),
            model: ffi::c_buf_to_string(&raw.model),
            os_version: ffi::c_buf_to_string(&raw.os_version),
            os_build: ffi::c_buf_to_string(&raw.os_build),
            total_ram_bytes: raw.total_ram_bytes,
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        MacOsHardwareProfile {
            chip: "non-macos".to_string(),
            model: "unknown".to_string(),
            os_version: "unknown".to_string(),
            os_build: "unknown".to_string(),
            total_ram_bytes: 0,
        }
    }
}

pub fn query_process_resource_usage() -> ProcessResourceUsage {
    #[cfg(target_os = "macos")]
    {
        let mut rss_mb = 0.0f64;
        let mut cpu_ms = 0.0f64;
        unsafe { ffi::rx_macos_query_process_usage(&mut rss_mb, &mut cpu_ms) };
        ProcessResourceUsage {
            rss_mb,
            cpu_time_ms: cpu_ms,
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        ProcessResourceUsage {
            rss_mb: 0.0,
            cpu_time_ms: 0.0,
        }
    }
}

#[derive(Debug, Default)]
pub struct MacOsPlatformAdapter;

impl PlatformAdapter for MacOsPlatformAdapter {
    fn adapter_name(&self) -> &'static str {
        "remotex-native-macos (ScreenCaptureKit + VideoToolbox + CGEvent + Keychain)"
    }

    fn os(&self) -> OsKind {
        OsKind::Macos
    }

    fn display_server(&self) -> DisplayServerKind {
        DisplayServerKind::MacosQuartz
    }

    fn capabilities(&self) -> PlatformCapabilities {
        let screen_granted = preflight_screen_recording();
        let ax_granted = check_accessibility(false);

        let screen_state = match screen_granted {
            Some(true) => CapabilityState::Supported,
            Some(false) => CapabilityState::PermissionRequired,
            None => CapabilityState::Unavailable,
        };
        let input_state = match ax_granted {
            Some(true) => CapabilityState::Supported,
            Some(false) => CapabilityState::PermissionRequired,
            None => CapabilityState::Unavailable,
        };
        let display_count = enumerate_macos_displays().map(|d| d.len()).unwrap_or(0);

        PlatformCapabilities {
            adapter_name: self.adapter_name().to_string(),
            os: self.os(),
            display_server: self.display_server(),
            capabilities: vec![
                CapabilityItem {
                    key: CapabilityKey::ScreenCapture,
                    label: "Screen Capture".to_string(),
                    state: screen_state,
                    detail: "Apple ScreenCaptureKit (12.3+) / CGDisplayStream (10.15–12.2) NV12 + VideoToolbox H.264 encode/decode.".to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::RemoteInput,
                    label: "Remote Input".to_string(),
                    state: input_state,
                    detail: "CoreGraphics CGEventPost gated by live Accessibility TCC + AuthorizedInputGate.".to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::MultiMonitor,
                    label: "Multi-Monitor".to_string(),
                    state: if display_count > 0 {
                        CapabilityState::Supported
                    } else {
                        CapabilityState::Unavailable
                    },
                    detail: format!(
                        "CGGetActiveDisplayList + Retina physical pixel scaling ({display_count} active display(s) detected)."
                    ),
                },
                CapabilityItem {
                    key: CapabilityKey::Clipboard,
                    label: "Clipboard Sync".to_string(),
                    state: CapabilityState::Supported,
                    detail: "NSPasteboard UTF-8 change-count sync over WebRTC clipboard DataChannel (gated by host consent, 64 KiB cap, echo-loop safe).".to_string(),
                },
                CapabilityItem {
                    key: CapabilityKey::AudioCapture,
                    label: "Audio Capture".to_string(),
                    state: CapabilityState::Unavailable,
                    detail: "Deferred to Post-MVP (ScreenCaptureKit audio).".to_string(),
                },
            ],
            permissions_required: vec![
                PermissionRequirement {
                    id: "macos_screen_recording".to_string(),
                    label: "macOS Screen Recording (TCC)".to_string(),
                    granted: screen_granted,
                    detail: "Probed live via CGPreflightScreenCaptureAccess(); never bypassed."
                        .to_string(),
                },
                PermissionRequirement {
                    id: "macos_accessibility".to_string(),
                    label: "macOS Accessibility (TCC)".to_string(),
                    granted: ax_granted,
                    detail: "Probed live via AXIsProcessTrusted(); required for CGEventPost."
                        .to_string(),
                },
            ],
            integration_notes: vec![
                "Minimal Objective-C ARC C-ABI bridge is strictly isolated in native/macos/native/."
                    .to_string(),
                "VideoToolbox hardware acceleration is queried dynamically via UsingHardwareAcceleratedVideoEncoder/Decoder."
                    .to_string(),
                "TCC prompts are respected and never bypassed.".to_string(),
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "macos")]
    use remotex_capture::{CapturedFrame, ColorSpace, PixelFormat};
    #[cfg(target_os = "macos")]
    use remotex_video::{EncoderConfig, VideoDecoder, VideoEncoder};

    #[test]
    fn macos_adapter_probes_live_tcc_permissions_and_displays() {
        let adapter = MacOsPlatformAdapter;
        let caps = adapter.capabilities();
        assert_eq!(caps.os, OsKind::Macos);
        assert_eq!(caps.permissions_required.len(), 2);
        #[cfg(target_os = "macos")]
        {
            assert!(caps.permissions_required[0].granted.is_some());
            assert!(caps.permissions_required[1].granted.is_some());
        }
    }

    #[test]
    fn keymap_maps_common_dom_codes() {
        assert_eq!(dom_code_to_mac_keycode("KeyA"), Some(0x00));
        assert_eq!(dom_code_to_mac_keycode("Enter"), Some(0x24));
        assert_eq!(dom_code_to_mac_keycode("MetaLeft"), Some(0x37));
        assert_eq!(dom_code_to_mac_keycode("ControlLeft"), Some(0x3B));
        assert_eq!(dom_code_to_mac_keycode("NonExistent"), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_enumerates_live_displays_with_valid_retina_geometry() {
        let displays = enumerate_macos_displays().expect("display enum");
        assert!(!displays.is_empty());
        for d in &displays {
            assert!(d.logical_width > 0 && d.logical_height > 0);
            assert!(d.physical_width > 0 && d.physical_height > 0);
            assert!(d.scale_factor >= 0.5);
        }
        let _ = display_reconfig_generation();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn videotoolbox_hardware_h264_1080p_encode_decode_roundtrip() {
        let width = 1920u32;
        let height = 1080u32;
        let cfg = EncoderConfig::new_1080p(60, 4_000_000);
        let mut enc = MacOsVideoToolboxEncoder::new(&cfg).expect("vt encoder");
        let mut dec = MacOsVideoToolboxDecoder::new().expect("vt decoder");

        let enc_info = enc.backend_info();
        #[cfg(target_arch = "aarch64")]
        assert!(
            enc_info.hardware_accelerated,
            "Expected Apple Silicon hardware H.264 encoder"
        );

        let y_size = (width * height) as usize;
        let uv_size = y_size / 2;
        let mut nv12 = vec![128u8; y_size + uv_size];
        let mut decoded_count = 0usize;
        let mut saw_keyframe = false;

        for idx in 0..15u64 {
            // Moving synthetic luma bar (never user screen content)
            let bar = ((idx * 40) as usize) % (height as usize);
            nv12[..y_size].fill(32);
            for r in bar..(bar + 24).min(height as usize) {
                let row_start = r * width as usize;
                nv12[row_start..row_start + width as usize].fill(210);
            }

            if idx == 8 {
                enc.set_bitrate_bps(2_000_000).expect("set bitrate");
                enc.request_keyframe().expect("force keyframe");
            }

            let frame = CapturedFrame {
                display_id: 0,
                width,
                height,
                pixel_format: PixelFormat::Nv12,
                color_space: ColorSpace::Bt709,
                stride_y_or_bgra: width as usize,
                stride_uv: width as usize,
                data: nv12.clone(),
                timestamp_us: idx * 16_667,
                sequence: idx,
                rotation_degrees: 0,
                capture_latency_us: 0,
            };

            let pkt = enc.encode(&frame).expect("encode").expect("packet");
            assert!(!pkt.data.is_empty());
            if idx == 0 || idx == 8 {
                assert!(pkt.is_keyframe, "frame {idx} must be an IDR keyframe");
                assert!(pkt.sps.is_some() && pkt.pps.is_some());
                saw_keyframe = true;
            }

            if let Some(decoded) = dec.decode(&pkt).expect("decode") {
                assert_eq!(decoded.width, width);
                assert_eq!(decoded.height, height);
                decoded_count += 1;
            }
        }

        assert!(saw_keyframe);
        assert!(decoded_count >= 12);
        #[cfg(target_arch = "aarch64")]
        assert!(dec.backend_info().hardware_accelerated);
    }
}
