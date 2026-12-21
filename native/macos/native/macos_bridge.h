#ifndef REMOTEX_MACOS_BRIDGE_H
#define REMOTEX_MACOS_BRIDGE_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* ---- Hardware Profile & Process Telemetry ---- */
typedef struct {
    char chip[128];
    char model[64];
    char os_version[64];
    char os_build[32];
    uint64_t total_ram_bytes;
} RxMacHardwareProfile;

void rx_macos_query_hardware_profile(RxMacHardwareProfile *out_profile);
void rx_macos_query_process_usage(double *out_rss_mb, double *out_cpu_time_ms);

/* ---- TCC Permissions ---- */
bool rx_macos_preflight_screen_capture(void);
bool rx_macos_request_screen_capture(void);
bool rx_macos_is_accessibility_trusted(bool prompt);

/* ---- Displays & Hotplug ---- */
typedef struct {
    uint32_t display_id;
    bool is_primary;
    int32_t origin_x;
    int32_t origin_y;
    uint32_t logical_width;
    uint32_t logical_height;
    uint32_t physical_width;
    uint32_t physical_height;
    double scale_factor;
    char name[128];
} RxMacDisplayInfo;

int32_t rx_macos_list_displays(
    RxMacDisplayInfo *out_displays,
    uint32_t max_count,
    uint32_t *out_count
);
uint64_t rx_macos_display_reconfig_generation(void);

/* ---- Stateful ScreenCaptureKit Capturer ---- */
typedef void (*RxMacFrameCallback)(
    void *user_data,
    uint32_t display_id,
    uint32_t width,
    uint32_t height,
    const uint8_t *nv12_bytes,
    uint32_t nv12_len,
    uint32_t stride_y,
    uint32_t stride_uv,
    uint64_t timestamp_us,
    uint64_t sequence,
    uint64_t capture_latency_us
);

typedef void (*RxMacCaptureErrorCallback)(void *user_data, const char *message);

typedef struct RxMacCapturerHandle RxMacCapturerHandle;

RxMacCapturerHandle *rx_macos_capturer_start(
    uint32_t display_id,
    uint32_t target_fps,
    bool include_cursor,
    RxMacFrameCallback frame_cb,
    RxMacCaptureErrorCallback error_cb,
    void *user_data,
    char *err_buf,
    uint32_t err_buf_len
);
void rx_macos_capturer_stop(RxMacCapturerHandle *handle);

/* ---- Stateful VideoToolbox H.264 Hardware Encoder ---- */
typedef struct RxMacVtEncoderHandle RxMacVtEncoderHandle;

typedef struct {
    uint8_t *annexb_data;
    uint32_t annexb_len;
    uint8_t *sps_data;
    uint32_t sps_len;
    uint8_t *pps_data;
    uint32_t pps_len;
    bool is_keyframe;
    bool hardware_accelerated;
    uint64_t encode_latency_us;
} RxMacEncodedOutput;

RxMacVtEncoderHandle *rx_macos_vt_encoder_create(
    uint32_t width,
    uint32_t height,
    uint32_t target_fps,
    uint32_t bitrate_bps,
    uint32_t keyframe_interval_frames,
    bool *out_hardware_accelerated,
    char *err_buf,
    uint32_t err_buf_len
);
int32_t rx_macos_vt_encoder_encode_nv12(
    RxMacVtEncoderHandle *handle,
    const uint8_t *nv12_bytes,
    uint32_t nv12_len,
    uint32_t width,
    uint32_t height,
    uint32_t stride_y,
    uint32_t stride_uv,
    uint64_t timestamp_us,
    bool force_keyframe,
    RxMacEncodedOutput *out_pkt,
    char *err_buf,
    uint32_t err_buf_len
);
int32_t rx_macos_vt_encoder_set_bitrate(RxMacVtEncoderHandle *handle, uint32_t bitrate_bps);
void rx_macos_vt_encoded_output_free(RxMacEncodedOutput *pkt);
void rx_macos_vt_encoder_destroy(RxMacVtEncoderHandle *handle);

/* ---- Stateful VideoToolbox H.264 Hardware Decoder ---- */
typedef struct RxMacVtDecoderHandle RxMacVtDecoderHandle;

typedef struct {
    uint8_t *nv12_data;
    uint32_t nv12_len;
    uint32_t width;
    uint32_t height;
    uint32_t stride_y;
    uint32_t stride_uv;
    bool hardware_accelerated;
    uint64_t decode_latency_us;
} RxMacDecodedOutput;

RxMacVtDecoderHandle *rx_macos_vt_decoder_create(void);
int32_t rx_macos_vt_decoder_decode_annexb(
    RxMacVtDecoderHandle *handle,
    const uint8_t *annexb_bytes,
    uint32_t annexb_len,
    uint64_t timestamp_us,
    RxMacDecodedOutput *out_frame,
    char *err_buf,
    uint32_t err_buf_len
);
bool rx_macos_vt_decoder_is_hardware(RxMacVtDecoderHandle *handle);
void rx_macos_vt_decoded_output_free(RxMacDecodedOutput *frame);
void rx_macos_vt_decoder_destroy(RxMacVtDecoderHandle *handle);

/* ---- CoreGraphics Input Injection ---- */
/* event_kind: 0 = move, 1 = down, 2 = up; button: 0 = left, 1 = right, 2 = middle, 3 = back, 4 = forward */
int32_t rx_macos_post_mouse(double gx, double gy, int32_t event_kind, int32_t button);
int32_t rx_macos_post_scroll(int32_t delta_y_px, int32_t delta_x_px);
/* mod_mask bits: 1 = Shift, 2 = Control, 4 = Option/Alt, 8 = Command/Meta */
int32_t rx_macos_post_key(uint16_t mac_keycode, bool key_down, uint32_t mod_mask);

/* ---- NSPasteboard Clipboard Sync ---- */
int64_t rx_macos_clipboard_change_count(void);
/* Returns 0 on UTF-8 read, 1 if empty/non-text, -2 if buffer too small, -1 on error. */
int32_t rx_macos_clipboard_read_utf8(
    uint8_t *out_buf,
    uint32_t out_buf_len,
    uint32_t *out_written
);
/* Returns 0 on success and writes updated changeCount to out_new_change_count. */
int32_t rx_macos_clipboard_write_utf8(
    const uint8_t *utf8_bytes,
    uint32_t utf8_len,
    int64_t *out_new_change_count
);

#ifdef __cplusplus
}
#endif

#endif
