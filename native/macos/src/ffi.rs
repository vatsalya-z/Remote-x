#[cfg(target_os = "macos")]
use std::ffi::{c_char, c_void, CStr};

#[cfg(target_os = "macos")]
#[repr(C)]
#[derive(Clone, Copy)]
pub struct RxMacDisplayInfo {
    pub display_id: u32,
    pub is_primary: bool,
    pub origin_x: i32,
    pub origin_y: i32,
    pub logical_width: u32,
    pub logical_height: u32,
    pub physical_width: u32,
    pub physical_height: u32,
    pub scale_factor: f64,
    pub name: [c_char; 128],
}

#[cfg(target_os = "macos")]
#[repr(C)]
pub struct RxMacEncodedOutput {
    pub annexb_data: *mut u8,
    pub annexb_len: u32,
    pub sps_data: *mut u8,
    pub sps_len: u32,
    pub pps_data: *mut u8,
    pub pps_len: u32,
    pub is_keyframe: bool,
    pub hardware_accelerated: bool,
    pub encode_latency_us: u64,
}

#[cfg(target_os = "macos")]
#[repr(C)]
pub struct RxMacDecodedOutput {
    pub nv12_data: *mut u8,
    pub nv12_len: u32,
    pub width: u32,
    pub height: u32,
    pub stride_y: u32,
    pub stride_uv: u32,
    pub hardware_accelerated: bool,
    pub decode_latency_us: u64,
}

#[cfg(target_os = "macos")]
pub type RxMacCapturerHandle = c_void;
#[cfg(target_os = "macos")]
pub type RxMacVtEncoderHandle = c_void;
#[cfg(target_os = "macos")]
pub type RxMacVtDecoderHandle = c_void;

#[cfg(target_os = "macos")]
pub type RxMacFrameCallback = extern "C" fn(
    user_data: *mut c_void,
    display_id: u32,
    width: u32,
    height: u32,
    nv12_bytes: *const u8,
    nv12_len: u32,
    stride_y: u32,
    stride_uv: u32,
    timestamp_us: u64,
    sequence: u64,
    capture_latency_us: u64,
);

#[cfg(target_os = "macos")]
pub type RxMacCaptureErrorCallback = extern "C" fn(user_data: *mut c_void, message: *const c_char);

#[cfg(target_os = "macos")]
#[repr(C)]
#[derive(Clone, Copy)]
pub struct RxMacHardwareProfile {
    pub chip: [c_char; 128],
    pub model: [c_char; 64],
    pub os_version: [c_char; 64],
    pub os_build: [c_char; 32],
    pub total_ram_bytes: u64,
}

#[cfg(target_os = "macos")]
extern "C" {
    pub fn rx_macos_query_hardware_profile(out_profile: *mut RxMacHardwareProfile);
    pub fn rx_macos_query_process_usage(out_rss_mb: *mut f64, out_cpu_time_ms: *mut f64);
    pub fn rx_macos_preflight_screen_capture() -> bool;
    pub fn rx_macos_request_screen_capture() -> bool;
    pub fn rx_macos_is_accessibility_trusted(prompt: bool) -> bool;

    pub fn rx_macos_list_displays(
        out_displays: *mut RxMacDisplayInfo,
        max_count: u32,
        out_count: *mut u32,
    ) -> i32;
    pub fn rx_macos_display_reconfig_generation() -> u64;

    pub fn rx_macos_capturer_start(
        display_id: u32,
        target_fps: u32,
        include_cursor: bool,
        frame_cb: RxMacFrameCallback,
        error_cb: RxMacCaptureErrorCallback,
        user_data: *mut c_void,
        err_buf: *mut c_char,
        err_buf_len: u32,
    ) -> *mut RxMacCapturerHandle;
    pub fn rx_macos_capturer_stop(handle: *mut RxMacCapturerHandle);

    pub fn rx_macos_vt_encoder_create(
        width: u32,
        height: u32,
        target_fps: u32,
        bitrate_bps: u32,
        keyframe_interval_frames: u32,
        out_hardware_accelerated: *mut bool,
        err_buf: *mut c_char,
        err_buf_len: u32,
    ) -> *mut RxMacVtEncoderHandle;
    pub fn rx_macos_vt_encoder_encode_nv12(
        handle: *mut RxMacVtEncoderHandle,
        nv12_bytes: *const u8,
        nv12_len: u32,
        width: u32,
        height: u32,
        stride_y: u32,
        stride_uv: u32,
        timestamp_us: u64,
        force_keyframe: bool,
        out_pkt: *mut RxMacEncodedOutput,
        err_buf: *mut c_char,
        err_buf_len: u32,
    ) -> i32;
    pub fn rx_macos_vt_encoder_set_bitrate(
        handle: *mut RxMacVtEncoderHandle,
        bitrate_bps: u32,
    ) -> i32;
    pub fn rx_macos_vt_encoded_output_free(pkt: *mut RxMacEncodedOutput);
    pub fn rx_macos_vt_encoder_destroy(handle: *mut RxMacVtEncoderHandle);

    pub fn rx_macos_vt_decoder_create() -> *mut RxMacVtDecoderHandle;
    pub fn rx_macos_vt_decoder_decode_annexb(
        handle: *mut RxMacVtDecoderHandle,
        annexb_bytes: *const u8,
        annexb_len: u32,
        timestamp_us: u64,
        out_frame: *mut RxMacDecodedOutput,
        err_buf: *mut c_char,
        err_buf_len: u32,
    ) -> i32;
    pub fn rx_macos_vt_decoder_is_hardware(handle: *mut RxMacVtDecoderHandle) -> bool;
    pub fn rx_macos_vt_decoded_output_free(frame: *mut RxMacDecodedOutput);
    pub fn rx_macos_vt_decoder_destroy(handle: *mut RxMacVtDecoderHandle);

    pub fn rx_macos_post_mouse(gx: f64, gy: f64, event_kind: i32, button: i32) -> i32;
    pub fn rx_macos_post_scroll(delta_y_px: i32, delta_x_px: i32) -> i32;
    pub fn rx_macos_post_key(mac_keycode: u16, key_down: bool, mod_mask: u32) -> i32;

    pub fn rx_macos_clipboard_change_count() -> i64;
    pub fn rx_macos_clipboard_read_utf8(
        out_buf: *mut u8,
        out_buf_len: u32,
        out_written: *mut u32,
    ) -> i32;
    pub fn rx_macos_clipboard_write_utf8(
        utf8_bytes: *const u8,
        utf8_len: u32,
        out_new_change_count: *mut i64,
    ) -> i32;
}

#[cfg(target_os = "macos")]
pub fn c_buf_to_string(buf: &[c_char]) -> String {
    let ptr = buf.as_ptr();
    unsafe { CStr::from_ptr(ptr) }
        .to_string_lossy()
        .trim_end_matches('\0')
        .to_string()
}
