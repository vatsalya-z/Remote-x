use serde::Serialize;
use std::ffi::CStr;
use std::os::raw::c_char;

#[repr(C)]
struct RxMacMediaReport {
    hardware_encoder_active: bool,
    hardware_decoder_active: bool,
    permission_granted: bool,
    width: u32,
    height: u32,
    target_fps: u32,
    duration_secs: f64,
    frames_captured_or_generated: u64,
    frames_encoded: u64,
    frames_decoded: u64,
    frames_dropped: u64,
    keyframes_emitted: u64,
    total_h264_bytes: u64,
    avg_capture_ms: f64,
    avg_encode_ms: f64,
    p95_encode_ms: f64,
    max_encode_ms: f64,
    avg_decode_ms: f64,
    p95_decode_ms: f64,
    cpu_usage_percent: f64,
    rss_start_mb: f64,
    rss_peak_mb: f64,
    rss_end_mb: f64,
    encoder_name: [c_char; 128],
    error_message: [c_char; 512],
}

impl Default for RxMacMediaReport {
    fn default() -> Self {
        Self {
            hardware_encoder_active: false,
            hardware_decoder_active: false,
            permission_granted: false,
            width: 0,
            height: 0,
            target_fps: 0,
            duration_secs: 0.0,
            frames_captured_or_generated: 0,
            frames_encoded: 0,
            frames_decoded: 0,
            frames_dropped: 0,
            keyframes_emitted: 0,
            total_h264_bytes: 0,
            avg_capture_ms: 0.0,
            avg_encode_ms: 0.0,
            p95_encode_ms: 0.0,
            max_encode_ms: 0.0,
            avg_decode_ms: 0.0,
            p95_decode_ms: 0.0,
            cpu_usage_percent: 0.0,
            rss_start_mb: 0.0,
            rss_peak_mb: 0.0,
            rss_end_mb: 0.0,
            encoder_name: [0; 128],
            error_message: [0; 512],
        }
    }
}

#[cfg(target_os = "macos")]
extern "C" {
    fn rx_poc_preflight_screen_capture() -> bool;
    fn rx_poc_request_screen_capture() -> bool;
    fn rx_poc_run_live_capture_encode(
        width: u32,
        height: u32,
        fps: u32,
        bitrate_bps: u32,
        duration_secs: f64,
        out_report: *mut RxMacMediaReport,
    ) -> i32;
    fn rx_poc_run_synthetic_vt_benchmark(
        width: u32,
        height: u32,
        fps: u32,
        bitrate_bps: u32,
        duration_secs: f64,
        also_decode: bool,
        out_report: *mut RxMacMediaReport,
    ) -> i32;
}

#[derive(Debug, Clone, Serialize)]
pub struct MacMediaBenchmarkReport {
    pub mode: String,
    pub exit_code: i32,
    pub hardware_encoder_active: bool,
    pub hardware_decoder_active: bool,
    pub permission_granted: bool,
    pub width: u32,
    pub height: u32,
    pub target_fps: u32,
    pub actual_fps: f64,
    pub duration_secs: f64,
    pub frames_in: u64,
    pub frames_encoded: u64,
    pub frames_decoded: u64,
    pub frames_dropped: u64,
    pub keyframes_emitted: u64,
    pub total_h264_bytes: u64,
    pub avg_bitrate_kbps: f64,
    pub avg_capture_ms: f64,
    pub avg_encode_ms: f64,
    pub p95_encode_ms: f64,
    pub max_encode_ms: f64,
    pub avg_decode_ms: f64,
    pub p95_decode_ms: f64,
    pub cpu_usage_percent: f64,
    pub rss_start_mb: f64,
    pub rss_peak_mb: f64,
    pub rss_end_mb: f64,
    pub encoder_name: String,
    pub error_message: String,
}

fn cstr_to_string(buf: &[c_char]) -> String {
    unsafe { CStr::from_ptr(buf.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}

fn to_public(mode: &str, code: i32, raw: RxMacMediaReport) -> MacMediaBenchmarkReport {
    let actual_fps = if raw.duration_secs > 0.0 {
        raw.frames_encoded as f64 / raw.duration_secs
    } else {
        0.0
    };
    let avg_bitrate_kbps = if raw.duration_secs > 0.0 {
        (raw.total_h264_bytes as f64 * 8.0) / (raw.duration_secs * 1000.0)
    } else {
        0.0
    };
    MacMediaBenchmarkReport {
        mode: mode.to_string(),
        exit_code: code,
        hardware_encoder_active: raw.hardware_encoder_active,
        hardware_decoder_active: raw.hardware_decoder_active,
        permission_granted: raw.permission_granted,
        width: raw.width,
        height: raw.height,
        target_fps: raw.target_fps,
        actual_fps,
        duration_secs: raw.duration_secs,
        frames_in: raw.frames_captured_or_generated,
        frames_encoded: raw.frames_encoded,
        frames_decoded: raw.frames_decoded,
        frames_dropped: raw.frames_dropped,
        keyframes_emitted: raw.keyframes_emitted,
        total_h264_bytes: raw.total_h264_bytes,
        avg_bitrate_kbps,
        avg_capture_ms: raw.avg_capture_ms,
        avg_encode_ms: raw.avg_encode_ms,
        p95_encode_ms: raw.p95_encode_ms,
        max_encode_ms: raw.max_encode_ms,
        avg_decode_ms: raw.avg_decode_ms,
        p95_decode_ms: raw.p95_decode_ms,
        cpu_usage_percent: raw.cpu_usage_percent,
        rss_start_mb: raw.rss_start_mb,
        rss_peak_mb: raw.rss_peak_mb,
        rss_end_mb: raw.rss_end_mb,
        encoder_name: cstr_to_string(&raw.encoder_name),
        error_message: cstr_to_string(&raw.error_message),
    }
}

#[cfg(target_os = "macos")]
pub fn preflight_screen_permission() -> bool {
    unsafe { rx_poc_preflight_screen_capture() }
}

#[cfg(target_os = "macos")]
pub fn request_screen_permission() -> bool {
    unsafe { rx_poc_request_screen_capture() }
}

#[cfg(target_os = "macos")]
pub fn run_live_capture_encode(
    width: u32,
    height: u32,
    fps: u32,
    bitrate_bps: u32,
    duration_secs: f64,
) -> MacMediaBenchmarkReport {
    let mut raw = RxMacMediaReport::default();
    let code = unsafe {
        rx_poc_run_live_capture_encode(width, height, fps, bitrate_bps, duration_secs, &mut raw)
    };
    to_public("live_screencapturekit_vt", code, raw)
}

#[cfg(target_os = "macos")]
pub fn run_synthetic_vt_benchmark(
    width: u32,
    height: u32,
    fps: u32,
    bitrate_bps: u32,
    duration_secs: f64,
    also_decode: bool,
) -> MacMediaBenchmarkReport {
    let mut raw = RxMacMediaReport::default();
    let code = unsafe {
        rx_poc_run_synthetic_vt_benchmark(
            width,
            height,
            fps,
            bitrate_bps,
            duration_secs,
            also_decode,
            &mut raw,
        )
    };
    to_public("synthetic_videotoolbox_hw", code, raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_os = "macos")]
    fn videotoolbox_encodes_and_decodes_1080p_frames_on_apple_hardware() {
        let rep = run_synthetic_vt_benchmark(1280, 720, 30, 3_000_000, 1.0, true);
        assert_eq!(rep.exit_code, 0, "error: {}", rep.error_message);
        assert!(rep.frames_encoded >= 20, "encoded={}", rep.frames_encoded);
        assert!(rep.frames_decoded >= 15, "decoded={}", rep.frames_decoded);
        assert!(rep.total_h264_bytes > 0);
        assert!(rep.keyframes_emitted >= 1);
    }
}
