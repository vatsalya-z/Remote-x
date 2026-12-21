#import "macos_media_shim.h"

#import <CoreGraphics/CoreGraphics.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#import <Foundation/Foundation.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <VideoToolbox/VideoToolbox.h>
#import <mach/mach.h>
#import <mach/mach_time.h>
#import <pthread.h>
#import <sys/resource.h>
#import <stdatomic.h>
#import <stdlib.h>
#import <string.h>
#import <unistd.h>

static double rx_now_ms(void) {
    static mach_timebase_info_data_t tb = {0, 0};
    if (tb.denom == 0) {
        mach_timebase_info(&tb);
    }
    uint64_t t = mach_absolute_time();
    return ((double)t * (double)tb.numer / (double)tb.denom) / 1e6;
}

static double rx_current_rss_mb(void) {
    struct mach_task_basic_info info;
    mach_msg_type_number_t count = MACH_TASK_BASIC_INFO_COUNT;
    if (task_info(mach_task_self(), MACH_TASK_BASIC_INFO, (task_info_t)&info, &count) == KERN_SUCCESS) {
        return (double)info.resident_size / (1024.0 * 1024.0);
    }
    return 0.0;
}

static double rx_cpu_time_ms(void) {
    struct rusage ru;
    if (getrusage(RUSAGE_SELF, &ru) == 0) {
        double user_ms = (double)ru.ru_utime.tv_sec * 1000.0 + (double)ru.ru_utime.tv_usec / 1000.0;
        double sys_ms = (double)ru.ru_stime.tv_sec * 1000.0 + (double)ru.ru_stime.tv_usec / 1000.0;
        return user_ms + sys_ms;
    }
    return 0.0;
}

static int rx_cmp_double(const void *a, const void *b) {
    double da = *(const double *)a;
    double db = *(const double *)b;
    return (da > db) - (da < db);
}

static double rx_percentile_95(double *samples, size_t count) {
    if (count == 0) return 0.0;
    qsort(samples, count, sizeof(double), rx_cmp_double);
    size_t idx = (size_t)((double)(count - 1) * 0.95);
    return samples[idx];
}

typedef struct {
    VTCompressionSessionRef enc_session;
    VTDecompressionSessionRef dec_session;
    bool also_decode;
    bool hardware_encoder;
    bool hardware_decoder;

    _Atomic uint64_t frames_in;
    _Atomic uint64_t frames_encoded;
    _Atomic uint64_t frames_decoded;
    _Atomic uint64_t frames_dropped;
    _Atomic uint64_t keyframes;
    _Atomic uint64_t total_bytes;

    double *encode_samples;
    size_t encode_cap;
    _Atomic size_t encode_count;
    double encode_sum_ms;
    double encode_max_ms;

    double *decode_samples;
    size_t decode_cap;
    _Atomic size_t decode_count;
    double decode_sum_ms;

    double capture_sum_ms;
    double last_capture_ms;
    double rss_peak_mb;

    pthread_mutex_t lock;
} RxPipelineCtx;

static void rx_record_rss(RxPipelineCtx *ctx) {
    double rss = rx_current_rss_mb();
    pthread_mutex_lock(&ctx->lock);
    if (rss > ctx->rss_peak_mb) {
        ctx->rss_peak_mb = rss;
    }
    pthread_mutex_unlock(&ctx->lock);
}

static void rx_decompression_callback(
    void *decompressionOutputRefCon,
    void *sourceFrameRefCon,
    OSStatus status,
    VTDecodeInfoFlags infoFlags,
    CVImageBufferRef imageBuffer,
    CMTime presentationTimeStamp,
    CMTime presentationDuration
) {
    (void)infoFlags;
    (void)presentationTimeStamp;
    (void)presentationDuration;
    RxPipelineCtx *ctx = (RxPipelineCtx *)decompressionOutputRefCon;
    double submit_ms = sourceFrameRefCon ? *(double *)sourceFrameRefCon : 0.0;
    free(sourceFrameRefCon);

    if (status == noErr && imageBuffer != NULL) {
        double dt = rx_now_ms() - submit_ms;
        atomic_fetch_add(&ctx->frames_decoded, 1);
        pthread_mutex_lock(&ctx->lock);
        ctx->decode_sum_ms += dt;
        size_t idx = atomic_load(&ctx->decode_count);
        if (idx < ctx->decode_cap) {
            ctx->decode_samples[idx] = dt;
            atomic_store(&ctx->decode_count, idx + 1);
        }
        pthread_mutex_unlock(&ctx->lock);
    }
}

static void rx_compression_callback(
    void *outputCallbackRefCon,
    void *sourceFrameRefCon,
    OSStatus status,
    VTEncodeInfoFlags infoFlags,
    CMSampleBufferRef sampleBuffer
) {
    RxPipelineCtx *ctx = (RxPipelineCtx *)outputCallbackRefCon;
    double submit_ms = sourceFrameRefCon ? *(double *)sourceFrameRefCon : 0.0;
    free(sourceFrameRefCon);

    if (status != noErr || sampleBuffer == NULL || (infoFlags & kVTEncodeInfo_FrameDropped)) {
        atomic_fetch_add(&ctx->frames_dropped, 1);
        return;
    }

    double dt = rx_now_ms() - submit_ms;
    size_t sample_len = CMSampleBufferGetTotalSampleSize(sampleBuffer);

    BOOL is_keyframe = NO;
    CFArrayRef attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, false);
    if (attachments != NULL && CFArrayGetCount(attachments) > 0) {
        CFDictionaryRef dict = (CFDictionaryRef)CFArrayGetValueAtIndex(attachments, 0);
        is_keyframe = !CFDictionaryContainsKey(dict, kCMSampleAttachmentKey_NotSync);
    }

    atomic_fetch_add(&ctx->frames_encoded, 1);
    atomic_fetch_add(&ctx->total_bytes, (uint64_t)sample_len);
    if (is_keyframe) {
        atomic_fetch_add(&ctx->keyframes, 1);
    }

    pthread_mutex_lock(&ctx->lock);
    ctx->encode_sum_ms += dt;
    if (dt > ctx->encode_max_ms) {
        ctx->encode_max_ms = dt;
    }
    size_t idx = atomic_load(&ctx->encode_count);
    if (idx < ctx->encode_cap) {
        ctx->encode_samples[idx] = dt;
        atomic_store(&ctx->encode_count, idx + 1);
    }

    if (ctx->also_decode && ctx->dec_session == NULL) {
        CMFormatDescriptionRef fmt = CMSampleBufferGetFormatDescription(sampleBuffer);
        if (fmt != NULL) {
            VTDecompressionOutputCallbackRecord dec_cb = {
                .decompressionOutputCallback = rx_decompression_callback,
                .decompressionOutputRefCon = ctx
            };
            CFDictionaryRef dec_spec = (__bridge CFDictionaryRef)@{
                (__bridge NSString *)kVTVideoDecoderSpecification_EnableHardwareAcceleratedVideoDecoder: @YES
            };
            CFDictionaryRef buf_attrs = (__bridge CFDictionaryRef)@{
                (__bridge NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)
            };
            VTDecompressionSessionRef dec = NULL;
            if (VTDecompressionSessionCreate(NULL, fmt, dec_spec, buf_attrs, &dec_cb, &dec) == noErr) {
                ctx->dec_session = dec;
                CFBooleanRef using_hw = NULL;
                if (VTSessionCopyProperty(dec, kVTDecompressionPropertyKey_UsingHardwareAcceleratedVideoDecoder, NULL, &using_hw) == noErr && using_hw != NULL) {
                    ctx->hardware_decoder = CFBooleanGetValue(using_hw);
                    CFRelease(using_hw);
                }
            }
        }
    }
    VTDecompressionSessionRef dec = ctx->dec_session;
    pthread_mutex_unlock(&ctx->lock);

    if (ctx->also_decode && dec != NULL) {
        double *dec_ts = (double *)malloc(sizeof(double));
        *dec_ts = rx_now_ms();
        VTDecodeInfoFlags flags_out = 0;
        VTDecompressionSessionDecodeFrame(dec, sampleBuffer, kVTDecodeFrame_1xRealTimePlayback, dec_ts, &flags_out);
    }
}

static OSStatus rx_create_encoder(RxPipelineCtx *ctx, uint32_t width, uint32_t height, uint32_t fps, uint32_t bitrate_bps) {
    CFDictionaryRef enc_spec = (__bridge CFDictionaryRef)@{
        (__bridge NSString *)kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder: @YES
    };
    CFDictionaryRef src_attrs = (__bridge CFDictionaryRef)@{
        (__bridge NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange),
        (__bridge NSString *)kCVPixelBufferWidthKey: @(width),
        (__bridge NSString *)kCVPixelBufferHeightKey: @(height),
        (__bridge NSString *)kCVPixelBufferIOSurfacePropertiesKey: @{}
    };

    OSStatus status = VTCompressionSessionCreate(
        NULL,
        (int32_t)width,
        (int32_t)height,
        kCMVideoCodecType_H264,
        enc_spec,
        src_attrs,
        NULL,
        rx_compression_callback,
        ctx,
        &ctx->enc_session
    );
    if (status != noErr) {
        return status;
    }

    VTSessionSetProperty(ctx->enc_session, kVTCompressionPropertyKey_RealTime, kCFBooleanTrue);
    VTSessionSetProperty(ctx->enc_session, kVTCompressionPropertyKey_AllowFrameReordering, kCFBooleanFalse);
    VTSessionSetProperty(ctx->enc_session, kVTCompressionPropertyKey_ProfileLevel, kVTProfileLevel_H264_Main_AutoLevel);
    VTSessionSetProperty(ctx->enc_session, kVTCompressionPropertyKey_AverageBitRate, (__bridge CFNumberRef)@(bitrate_bps));
    VTSessionSetProperty(ctx->enc_session, kVTCompressionPropertyKey_ExpectedFrameRate, (__bridge CFNumberRef)@(fps));
    VTSessionSetProperty(ctx->enc_session, kVTCompressionPropertyKey_MaxKeyFrameInterval, (__bridge CFNumberRef)@(fps * 2));

    CFBooleanRef using_hw = NULL;
    if (VTSessionCopyProperty(ctx->enc_session, kVTCompressionPropertyKey_UsingHardwareAcceleratedVideoEncoder, NULL, &using_hw) == noErr && using_hw != NULL) {
        ctx->hardware_encoder = CFBooleanGetValue(using_hw);
        CFRelease(using_hw);
    }

    return VTCompressionSessionPrepareToEncodeFrames(ctx->enc_session);
}

static void rx_init_ctx(RxPipelineCtx *ctx, size_t max_samples, bool also_decode) {
    memset(ctx, 0, sizeof(*ctx));
    pthread_mutex_init(&ctx->lock, NULL);
    ctx->also_decode = also_decode;
    ctx->encode_cap = max_samples;
    ctx->encode_samples = (double *)calloc(max_samples > 0 ? max_samples : 1, sizeof(double));
    ctx->decode_cap = max_samples;
    ctx->decode_samples = (double *)calloc(max_samples > 0 ? max_samples : 1, sizeof(double));
    ctx->rss_peak_mb = rx_current_rss_mb();
}

static void rx_destroy_ctx(RxPipelineCtx *ctx) {
    if (ctx->enc_session) {
        VTCompressionSessionCompleteFrames(ctx->enc_session, kCMTimeInvalid);
        VTCompressionSessionInvalidate(ctx->enc_session);
        CFRelease(ctx->enc_session);
    }
    if (ctx->dec_session) {
        VTDecompressionSessionWaitForAsynchronousFrames(ctx->dec_session);
        VTDecompressionSessionInvalidate(ctx->dec_session);
        CFRelease(ctx->dec_session);
    }
    free(ctx->encode_samples);
    free(ctx->decode_samples);
    pthread_mutex_destroy(&ctx->lock);
}

static void rx_fill_report(
    RxPipelineCtx *ctx,
    uint32_t width,
    uint32_t height,
    uint32_t fps,
    double elapsed_secs,
    double cpu_ms_delta,
    double rss_start_mb,
    bool perm_granted,
    RxMacMediaReport *out
) {
    out->hardware_encoder_active = ctx->hardware_encoder;
    out->hardware_decoder_active = ctx->hardware_decoder;
    out->permission_granted = perm_granted;
    out->width = width;
    out->height = height;
    out->target_fps = fps;
    out->duration_secs = elapsed_secs;
    out->frames_captured_or_generated = atomic_load(&ctx->frames_in);
    out->frames_encoded = atomic_load(&ctx->frames_encoded);
    out->frames_decoded = atomic_load(&ctx->frames_decoded);
    out->frames_dropped = atomic_load(&ctx->frames_dropped);
    out->keyframes_emitted = atomic_load(&ctx->keyframes);
    out->total_h264_bytes = atomic_load(&ctx->total_bytes);

    out->avg_capture_ms = out->frames_captured_or_generated > 0
        ? ctx->capture_sum_ms / (double)out->frames_captured_or_generated
        : 0.0;

    size_t enc_n = atomic_load(&ctx->encode_count);
    out->avg_encode_ms = out->frames_encoded > 0 ? ctx->encode_sum_ms / (double)out->frames_encoded : 0.0;
    out->p95_encode_ms = rx_percentile_95(ctx->encode_samples, enc_n);
    out->max_encode_ms = ctx->encode_max_ms;

    size_t dec_n = atomic_load(&ctx->decode_count);
    out->avg_decode_ms = out->frames_decoded > 0 ? ctx->decode_sum_ms / (double)out->frames_decoded : 0.0;
    out->p95_decode_ms = rx_percentile_95(ctx->decode_samples, dec_n);

    out->cpu_usage_percent = elapsed_secs > 0.0 ? (cpu_ms_delta / (elapsed_secs * 1000.0)) * 100.0 : 0.0;
    out->rss_start_mb = rss_start_mb;
    out->rss_peak_mb = ctx->rss_peak_mb;
    out->rss_end_mb = rx_current_rss_mb();

    snprintf(
        out->encoder_name,
        sizeof(out->encoder_name),
        "%s",
        ctx->hardware_encoder ? "VideoToolbox H.264 (Apple Hardware)" : "VideoToolbox H.264 (Software)"
    );
}

bool rx_poc_preflight_screen_capture(void) {
    return CGPreflightScreenCaptureAccess();
}

bool rx_poc_request_screen_capture(void) {
    return CGRequestScreenCaptureAccess();
}

@interface RxStreamDelegate : NSObject <SCStreamOutput, SCStreamDelegate>
@property (nonatomic, assign) RxPipelineCtx *ctx;
@property (nonatomic, assign) uint32_t expectedWidth;
@property (nonatomic, assign) uint32_t expectedHeight;
@property (nonatomic, strong) dispatch_semaphore_t stopSem;
@end

@implementation RxStreamDelegate
- (void)stream:(SCStream *)stream
didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
        ofType:(SCStreamOutputType)type {
    (void)stream;
    if (type != SCStreamOutputTypeScreen || !CMSampleBufferIsValid(sampleBuffer)) {
        return;
    }
    CVImageBufferRef pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer);
    if (pixelBuffer == NULL) {
        return;
    }

    double t_now = rx_now_ms();
    if (self.ctx->last_capture_ms > 0.0) {
        self.ctx->capture_sum_ms += (t_now - self.ctx->last_capture_ms);
    }
    self.ctx->last_capture_ms = t_now;

    size_t w = CVPixelBufferGetWidth(pixelBuffer);
    size_t h = CVPixelBufferGetHeight(pixelBuffer);
    if (w == 0 || h == 0) {
        atomic_fetch_add(&self.ctx->frames_dropped, 1);
        return;
    }
    atomic_fetch_add(&self.ctx->frames_in, 1);

    CMTime pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer);
    CMTime dur = CMSampleBufferGetDuration(sampleBuffer);

    double *ts = (double *)malloc(sizeof(double));
    *ts = rx_now_ms();
    OSStatus err = VTCompressionSessionEncodeFrame(
        self.ctx->enc_session,
        pixelBuffer,
        pts,
        dur,
        NULL,
        ts,
        NULL
    );
    if (err != noErr) {
        free(ts);
        atomic_fetch_add(&self.ctx->frames_dropped, 1);
    }
    rx_record_rss(self.ctx);
}

- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error {
    (void)stream;
    (void)error;
    if (self.stopSem) {
        dispatch_semaphore_signal(self.stopSem);
    }
}
@end

int32_t rx_poc_run_live_capture_encode(
    uint32_t width,
    uint32_t height,
    uint32_t fps,
    uint32_t bitrate_bps,
    double duration_secs,
    RxMacMediaReport *out_report
) {
    memset(out_report, 0, sizeof(*out_report));
    bool has_perm = CGPreflightScreenCaptureAccess();
    out_report->permission_granted = has_perm;
    if (!has_perm) {
        snprintf(
            out_report->error_message,
            sizeof(out_report->error_message),
            "Screen Recording TCC permission is NOT granted for this process (CGPreflightScreenCaptureAccess() == false)."
        );
        return -10;
    }

    __block SCShareableContent *content = nil;
    __block NSError *contentErr = nil;
    dispatch_semaphore_t sem = dispatch_semaphore_create(0);
    [SCShareableContent getShareableContentWithCompletionHandler:^(SCShareableContent *sc, NSError *err) {
        content = sc;
        contentErr = err;
        dispatch_semaphore_signal(sem);
    }];
    dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5 * NSEC_PER_SEC)));

    if (content == nil || content.displays.count == 0) {
        snprintf(
            out_report->error_message,
            sizeof(out_report->error_message),
            "SCShareableContent failed or returned 0 displays: %s",
            contentErr ? contentErr.localizedDescription.UTF8String : "unknown"
        );
        return -11;
    }

    SCDisplay *display = content.displays.firstObject;
    uint32_t cap_w = width > 0 ? width : (uint32_t)display.width;
    uint32_t cap_h = height > 0 ? height : (uint32_t)display.height;

    RxPipelineCtx ctx;
    size_t max_samples = (size_t)(fps * (uint32_t)duration_secs) + 128;
    rx_init_ctx(&ctx, max_samples, false);

    OSStatus enc_status = rx_create_encoder(&ctx, cap_w, cap_h, fps, bitrate_bps);
    if (enc_status != noErr) {
        snprintf(out_report->error_message, sizeof(out_report->error_message), "VTCompressionSessionCreate failed: %d", (int)enc_status);
        rx_destroy_ctx(&ctx);
        return -12;
    }

    SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:display excludingWindows:@[]];
    SCStreamConfiguration *cfg = [[SCStreamConfiguration alloc] init];
    cfg.width = cap_w;
    cfg.height = cap_h;
    cfg.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange;
    cfg.minimumFrameInterval = CMTimeMake(1, (int32_t)fps);
    cfg.queueDepth = 4;
    cfg.showsCursor = YES;

    RxStreamDelegate *delegate = [[RxStreamDelegate alloc] init];
    delegate.ctx = &ctx;
    delegate.expectedWidth = cap_w;
    delegate.expectedHeight = cap_h;
    delegate.stopSem = dispatch_semaphore_create(0);

    NSError *streamErr = nil;
    SCStream *stream = [[SCStream alloc] initWithFilter:filter configuration:cfg delegate:delegate];
    dispatch_queue_t queue = dispatch_queue_create("io.remotex.poc.capture", DISPATCH_QUEUE_SERIAL);
    if (![stream addStreamOutput:delegate type:SCStreamOutputTypeScreen sampleHandlerQueue:queue error:&streamErr]) {
        snprintf(out_report->error_message, sizeof(out_report->error_message), "addStreamOutput failed: %s", streamErr.localizedDescription.UTF8String);
        rx_destroy_ctx(&ctx);
        return -13;
    }

    dispatch_semaphore_t startSem = dispatch_semaphore_create(0);
    __block NSError *startErr = nil;
    [stream startCaptureWithCompletionHandler:^(NSError *err) {
        startErr = err;
        dispatch_semaphore_signal(startSem);
    }];
    dispatch_semaphore_wait(startSem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5 * NSEC_PER_SEC)));
    if (startErr != nil) {
        snprintf(out_report->error_message, sizeof(out_report->error_message), "startCapture failed: %s", startErr.localizedDescription.UTF8String);
        rx_destroy_ctx(&ctx);
        return -14;
    }

    double rss_start = rx_current_rss_mb();
    double cpu_start = rx_cpu_time_ms();
    double t_start = rx_now_ms();

    [NSThread sleepForTimeInterval:duration_secs];

    dispatch_semaphore_t endSem = dispatch_semaphore_create(0);
    [stream stopCaptureWithCompletionHandler:^(NSError *err) {
        (void)err;
        dispatch_semaphore_signal(endSem);
    }];
    dispatch_semaphore_wait(endSem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5 * NSEC_PER_SEC)));

    double elapsed_secs = (rx_now_ms() - t_start) / 1000.0;
    double cpu_delta = rx_cpu_time_ms() - cpu_start;
    VTCompressionSessionCompleteFrames(ctx.enc_session, kCMTimeInvalid);

    rx_fill_report(&ctx, cap_w, cap_h, fps, elapsed_secs, cpu_delta, rss_start, true, out_report);
    rx_destroy_ctx(&ctx);
    return 0;
}

int32_t rx_poc_run_synthetic_vt_benchmark(
    uint32_t width,
    uint32_t height,
    uint32_t fps,
    uint32_t bitrate_bps,
    double duration_secs,
    bool also_decode,
    RxMacMediaReport *out_report
) {
    memset(out_report, 0, sizeof(*out_report));
    out_report->permission_granted = CGPreflightScreenCaptureAccess();

    uint64_t total_frames = (uint64_t)(duration_secs * (double)fps);
    if (total_frames == 0) total_frames = 1;

    RxPipelineCtx ctx;
    rx_init_ctx(&ctx, (size_t)total_frames + 16, also_decode);

    OSStatus enc_status = rx_create_encoder(&ctx, width, height, fps, bitrate_bps);
    if (enc_status != noErr) {
        snprintf(out_report->error_message, sizeof(out_report->error_message), "VTCompressionSessionCreate failed: %d", (int)enc_status);
        rx_destroy_ctx(&ctx);
        return -20;
    }

    CVPixelBufferPoolRef pool = NULL;
    NSDictionary *poolAttrs = @{
        (__bridge NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange),
        (__bridge NSString *)kCVPixelBufferWidthKey: @(width),
        (__bridge NSString *)kCVPixelBufferHeightKey: @(height),
        (__bridge NSString *)kCVPixelBufferIOSurfacePropertiesKey: @{}
    };
    if (CVPixelBufferPoolCreate(NULL, NULL, (__bridge CFDictionaryRef)poolAttrs, &pool) != kCVReturnSuccess) {
        snprintf(out_report->error_message, sizeof(out_report->error_message), "CVPixelBufferPoolCreate failed");
        rx_destroy_ctx(&ctx);
        return -21;
    }

    double rss_start = rx_current_rss_mb();
    double cpu_start = rx_cpu_time_ms();
    double t_start = rx_now_ms();
    double frame_interval_ms = 1000.0 / (double)fps;

    for (uint64_t i = 0; i < total_frames; i++) {
        double gen_start = rx_now_ms();
        CVPixelBufferRef pb = NULL;
        if (CVPixelBufferPoolCreatePixelBuffer(NULL, pool, &pb) != kCVReturnSuccess || pb == NULL) {
            atomic_fetch_add(&ctx.frames_dropped, 1);
            continue;
        }

        // Write changing synthetic pattern to Y plane so encoder performs real motion/intra work
        CVPixelBufferLockBaseAddress(pb, 0);
        uint8_t *y_plane = (uint8_t *)CVPixelBufferGetBaseAddressOfPlane(pb, 0);
        size_t y_stride = CVPixelBufferGetBytesPerRowOfPlane(pb, 0);
        size_t y_rows = CVPixelBufferGetHeightOfPlane(pb, 0);
        uint8_t fill_val = (uint8_t)(16 + ((i * 3) % 200));
        if (y_plane != NULL) {
            for (size_t r = 0; r < y_rows; r += 8) {
                memset(y_plane + r * y_stride, (uint8_t)(fill_val + (r & 0x3f)), width);
            }
        }
        CVPixelBufferUnlockBaseAddress(pb, 0);
        ctx.capture_sum_ms += (rx_now_ms() - gen_start);
        atomic_fetch_add(&ctx.frames_in, 1);

        CMTime pts = CMTimeMake((int64_t)i, (int32_t)fps);
        CMTime dur = CMTimeMake(1, (int32_t)fps);
        double *ts = (double *)malloc(sizeof(double));
        *ts = rx_now_ms();

        OSStatus st = VTCompressionSessionEncodeFrame(ctx.enc_session, pb, pts, dur, NULL, ts, NULL);
        CVPixelBufferRelease(pb);
        if (st != noErr) {
            free(ts);
            atomic_fetch_add(&ctx.frames_dropped, 1);
        }

        if ((i % fps) == 0) {
            rx_record_rss(&ctx);
        }

        double target_ms = t_start + ((double)(i + 1) * frame_interval_ms);
        double now = rx_now_ms();
        if (target_ms > now) {
            usleep((useconds_t)((target_ms - now) * 1000.0));
        }
    }

    VTCompressionSessionCompleteFrames(ctx.enc_session, kCMTimeInvalid);
    if (ctx.dec_session != NULL) {
        VTDecompressionSessionWaitForAsynchronousFrames(ctx.dec_session);
    }
    CFRelease(pool);

    double elapsed_secs = (rx_now_ms() - t_start) / 1000.0;
    double cpu_delta = rx_cpu_time_ms() - cpu_start;

    rx_fill_report(&ctx, width, height, fps, elapsed_secs, cpu_delta, rss_start, out_report->permission_granted, out_report);
    rx_destroy_ctx(&ctx);
    return 0;
}
