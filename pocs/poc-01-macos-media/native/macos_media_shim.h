#ifndef REMOTEX_MACOS_MEDIA_SHIM_H
#define REMOTEX_MACOS_MEDIA_SHIM_H

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    bool hardware_encoder_active;
    bool hardware_decoder_active;
    bool permission_granted;
    uint32_t width;
    uint32_t height;
    uint32_t target_fps;
    double duration_secs;
    uint64_t frames_captured_or_generated;
    uint64_t frames_encoded;
    uint64_t frames_decoded;
    uint64_t frames_dropped;
    uint64_t keyframes_emitted;
    uint64_t total_h264_bytes;
    double avg_capture_ms;
    double avg_encode_ms;
    double p95_encode_ms;
    double max_encode_ms;
    double avg_decode_ms;
    double p95_decode_ms;
    double cpu_usage_percent;
    double rss_start_mb;
    double rss_peak_mb;
    double rss_end_mb;
    char encoder_name[128];
    char error_message[512];
} RxMacMediaReport;

bool rx_poc_preflight_screen_capture(void);
bool rx_poc_request_screen_capture(void);

int32_t rx_poc_run_live_capture_encode(
    uint32_t width,
    uint32_t height,
    uint32_t fps,
    uint32_t bitrate_bps,
    double duration_secs,
    RxMacMediaReport *out_report
);

int32_t rx_poc_run_synthetic_vt_benchmark(
    uint32_t width,
    uint32_t height,
    uint32_t fps,
    uint32_t bitrate_bps,
    double duration_secs,
    bool also_decode,
    RxMacMediaReport *out_report
);

#ifdef __cplusplus
}
#endif

#endif
