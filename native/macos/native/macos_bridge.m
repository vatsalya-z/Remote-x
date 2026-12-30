#import "macos_bridge.h"

#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#import <Foundation/Foundation.h>
#import <IOSurface/IOSurface.h>
#import <VideoToolbox/VideoToolbox.h>
#import <dispatch/dispatch.h>
#import <dlfcn.h>
#import <mach/mach.h>
#import <mach/mach_time.h>
#import <math.h>
#import <pthread.h>
#import <stdatomic.h>
#import <stdio.h>
#import <stdlib.h>
#import <string.h>
#import <sys/resource.h>
#import <sys/sysctl.h>

static uint64_t rx_now_us(void) {
    static mach_timebase_info_data_t tb = {0, 0};
    if (tb.denom == 0) {
        mach_timebase_info(&tb);
    }
    uint64_t t = mach_absolute_time();
    return (uint64_t)(((double)t * (double)tb.numer / (double)tb.denom) / 1000.0);
}

static void rx_write_err(char *buf, uint32_t buf_len, const char *msg) {
    if (!buf || buf_len == 0) return;
    if (!msg) {
        buf[0] = '\0';
        return;
    }
    snprintf(buf, buf_len, "%s", msg);
}

static void rx_sysctl_str(const char *name, char *out, size_t out_len) {
    if (!out || out_len == 0) return;
    out[0] = '\0';
    size_t sz = out_len - 1;
    if (sysctlbyname(name, out, &sz, NULL, 0) != 0) {
        snprintf(out, out_len, "unknown");
    } else {
        out[sz < out_len ? sz : out_len - 1] = '\0';
    }
}

void rx_macos_query_hardware_profile(RxMacHardwareProfile *out_profile) {
    if (!out_profile) return;
    memset(out_profile, 0, sizeof(*out_profile));
    rx_sysctl_str("machdep.cpu.brand_string", out_profile->chip, sizeof(out_profile->chip));
    rx_sysctl_str("hw.model", out_profile->model, sizeof(out_profile->model));
    rx_sysctl_str("kern.osproductversion", out_profile->os_version, sizeof(out_profile->os_version));
    rx_sysctl_str("kern.osversion", out_profile->os_build, sizeof(out_profile->os_build));
    uint64_t mem = 0;
    size_t mem_sz = sizeof(mem);
    if (sysctlbyname("hw.memsize", &mem, &mem_sz, NULL, 0) == 0) {
        out_profile->total_ram_bytes = mem;
    }
}

void rx_macos_query_process_usage(double *out_rss_mb, double *out_cpu_time_ms) {
    if (out_rss_mb) {
        struct mach_task_basic_info info;
        mach_msg_type_number_t count = MACH_TASK_BASIC_INFO_COUNT;
        if (task_info(mach_task_self(), MACH_TASK_BASIC_INFO, (task_info_t)&info, &count) == KERN_SUCCESS) {
            *out_rss_mb = (double)info.resident_size / (1024.0 * 1024.0);
        } else {
            *out_rss_mb = 0.0;
        }
    }
    if (out_cpu_time_ms) {
        struct rusage ru;
        if (getrusage(RUSAGE_SELF, &ru) == 0) {
            *out_cpu_time_ms = ((double)ru.ru_utime.tv_sec * 1000.0 + (double)ru.ru_utime.tv_usec / 1000.0)
                + ((double)ru.ru_stime.tv_sec * 1000.0 + (double)ru.ru_stime.tv_usec / 1000.0);
        } else {
            *out_cpu_time_ms = 0.0;
        }
    }
}

/* =========================================================================
 * TCC Permissions (Never bypassed)
 * ========================================================================= */

bool rx_macos_preflight_screen_capture(void) {
    if (@available(macOS 10.15, *)) {
        return CGPreflightScreenCaptureAccess();
    }
    return true;
}

bool rx_macos_request_screen_capture(void) {
    if (@available(macOS 10.15, *)) {
        return CGRequestScreenCaptureAccess();
    }
    return true;
}

bool rx_macos_is_accessibility_trusted(bool prompt) {
    if (!prompt) {
        return AXIsProcessTrusted();
    }
    NSDictionary *opts = @{(__bridge NSString *)kAXTrustedCheckOptionPrompt: @YES};
    return AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)opts);
}

/* =========================================================================
 * Displays & Hotplug Counter
 * ========================================================================= */

static _Atomic uint64_t g_display_reconfig_gen = 0;
static pthread_once_t g_reconfig_once = PTHREAD_ONCE_INIT;

static void rx_display_reconfig_cb(
    CGDirectDisplayID display,
    CGDisplayChangeSummaryFlags flags,
    void *user_info
) {
    (void)display;
    (void)flags;
    (void)user_info;
    atomic_fetch_add(&g_display_reconfig_gen, 1);
}

static void rx_register_reconfig_once(void) {
    CGDisplayRegisterReconfigurationCallback(rx_display_reconfig_cb, NULL);
}

uint64_t rx_macos_display_reconfig_generation(void) {
    pthread_once(&g_reconfig_once, rx_register_reconfig_once);
    return atomic_load(&g_display_reconfig_gen);
}

int32_t rx_macos_list_displays(
    RxMacDisplayInfo *out_displays,
    uint32_t max_count,
    uint32_t *out_count
) {
    pthread_once(&g_reconfig_once, rx_register_reconfig_once);
    if (!out_count) return -1;
    *out_count = 0;

    uint32_t count = 0;
    CGError err = CGGetActiveDisplayList(0, NULL, &count);
    if (err != kCGErrorSuccess) {
        return (int32_t)err;
    }
    if (count == 0 || !out_displays || max_count == 0) {
        *out_count = count;
        return 0;
    }

    uint32_t cap = count < max_count ? count : max_count;
    CGDirectDisplayID *ids = (CGDirectDisplayID *)calloc(cap, sizeof(CGDirectDisplayID));
    if (!ids) return -2;

    err = CGGetActiveDisplayList(cap, ids, &count);
    if (err != kCGErrorSuccess) {
        free(ids);
        return (int32_t)err;
    }

    CGDirectDisplayID main_id = CGMainDisplayID();
    for (uint32_t i = 0; i < count; i++) {
        CGDirectDisplayID did = ids[i];
        CGRect bounds = CGDisplayBounds(did);
        uint32_t lw = (uint32_t)bounds.size.width;
        uint32_t lh = (uint32_t)bounds.size.height;
        uint32_t pw = lw;
        uint32_t ph = lh;

        CGDisplayModeRef mode = CGDisplayCopyDisplayMode(did);
        if (mode != NULL) {
            pw = (uint32_t)CGDisplayModeGetPixelWidth(mode);
            ph = (uint32_t)CGDisplayModeGetPixelHeight(mode);
            CGDisplayModeRelease(mode);
        }

        double scale = lw > 0 ? ((double)pw / (double)lw) : 1.0;
        if (scale < 0.5) scale = 1.0;

        RxMacDisplayInfo *info = &out_displays[i];
        memset(info, 0, sizeof(*info));
        info->display_id = (uint32_t)did;
        info->is_primary = (did == main_id);
        info->origin_x = (int32_t)bounds.origin.x;
        info->origin_y = (int32_t)bounds.origin.y;
        info->logical_width = lw;
        info->logical_height = lh;
        info->physical_width = pw;
        info->physical_height = ph;
        info->scale_factor = scale;
        if (info->is_primary) {
            snprintf(info->name, sizeof(info->name), "Display %u (Primary)", did);
        } else {
            snprintf(info->name, sizeof(info->name), "Display %u", did);
        }
    }

    free(ids);
    *out_count = count;
    return 0;
}

/* =========================================================================
 * Dynamic ScreenCaptureKit (macOS 12.3+) + CGDisplayStream (10.15–12.2)
 * ========================================================================= */

/* Local-only Objective-C protocols so ARC method calls are type-checked without
 * emitting any link-time dependency on ScreenCaptureKit.framework (12.3+). */
@protocol RxSCDisplay <NSObject>
@property (nonatomic, readonly) CGDirectDisplayID displayID;
@property (nonatomic, readonly) NSInteger width;
@property (nonatomic, readonly) NSInteger height;
@end

@protocol RxSCShareableContent <NSObject>
@property (nonatomic, readonly) NSArray<id<RxSCDisplay>> *displays;
+ (void)getShareableContentWithCompletionHandler:(void (^)(id shareableContent, NSError *error))completionHandler;
@end

@protocol RxSCContentFilter <NSObject>
- (instancetype)initWithDisplay:(id)display excludingWindows:(NSArray *)windows;
@end

@protocol RxSCStreamConfiguration <NSObject>
@property (nonatomic, assign) size_t width;
@property (nonatomic, assign) size_t height;
@property (nonatomic, assign) OSType pixelFormat;
@property (nonatomic, assign) CMTime minimumFrameInterval;
@property (nonatomic, assign) NSInteger queueDepth;
@property (nonatomic, assign) BOOL showsCursor;
@end

@protocol RxSCStream <NSObject>
- (instancetype)initWithFilter:(id)contentFilter configuration:(id)streamConfig delegate:(id)delegate;
- (BOOL)addStreamOutput:(id)output type:(NSInteger)type sampleHandlerQueue:(dispatch_queue_t)sampleHandlerQueue error:(NSError **)error;
- (void)startCaptureWithCompletionHandler:(void (^)(NSError *error))completionHandler;
- (void)stopCaptureWithCompletionHandler:(void (^)(NSError *error))completionHandler;
@end

static bool rx_ensure_sck_loaded(void) {
    static dispatch_once_t once;
    static bool loaded = false;
    dispatch_once(&once, ^{
        void *h = dlopen("/System/Library/Frameworks/ScreenCaptureKit.framework/ScreenCaptureKit", RTLD_LAZY | RTLD_LOCAL);
        loaded = (h != NULL)
            && (NSClassFromString(@"SCShareableContent") != nil)
            && (NSClassFromString(@"SCContentFilter") != nil)
            && (NSClassFromString(@"SCStreamConfiguration") != nil)
            && (NSClassFromString(@"SCStream") != nil);
    });
    return loaded;
}

static void rx_compute_capture_size(CGDirectDisplayID did, uint32_t fallback_w, uint32_t fallback_h, uint32_t *out_w, uint32_t *out_h) {
    uint32_t cap_w = fallback_w;
    uint32_t cap_h = fallback_h;
    CGDisplayModeRef dmode = CGDisplayCopyDisplayMode(did);
    if (dmode != NULL) {
        uint32_t pw = (uint32_t)CGDisplayModeGetPixelWidth(dmode);
        uint32_t ph = (uint32_t)CGDisplayModeGetPixelHeight(dmode);
        CGDisplayModeRelease(dmode);
        if (pw > 0 && ph > 0) {
            cap_w = pw;
            cap_h = ph;
        }
    }
    // Cap Retina capture width to 1920 for crisp native 1080p HD while keeping memory bounded on 8 GB Macs.
    if (cap_w > 1920 && cap_h > 0) {
        cap_h = (uint32_t)(((double)cap_h * 1920.0) / (double)cap_w);
        cap_w = 1920;
    }
    cap_w &= ~1u;
    cap_h &= ~1u;
    *out_w = cap_w > 0 ? cap_w : 1280;
    *out_h = cap_h > 0 ? cap_h : 720;
}

@interface RxMacStreamBridge : NSObject
@property (nonatomic, assign) uint32_t displayId;
@property (nonatomic, assign) RxMacFrameCallback frameCb;
@property (nonatomic, assign) RxMacCaptureErrorCallback errorCb;
@property (nonatomic, assign) void *userData;
@property (nonatomic, assign) uint64_t sequence;
@end

@implementation RxMacStreamBridge

- (void)stream:(id)stream
didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
        ofType:(NSInteger)type {
    (void)stream;
    // SCStreamOutputTypeScreen == 0
    if (type != 0 || !self.frameCb) return;
    if (!CMSampleBufferDataIsReady(sampleBuffer)) return;

    uint64_t cb_start_us = rx_now_us();
    CVImageBufferRef img = CMSampleBufferGetImageBuffer(sampleBuffer);
    if (!img) return;

    CVPixelBufferLockBaseAddress(img, kCVPixelBufferLock_ReadOnly);
    size_t plane_count = CVPixelBufferGetPlaneCount(img);
    uint32_t w = (uint32_t)CVPixelBufferGetWidth(img);
    uint32_t h = (uint32_t)CVPixelBufferGetHeight(img);

    if (plane_count >= 2 && w > 0 && h > 0) {
        const uint8_t *y_ptr = (const uint8_t *)CVPixelBufferGetBaseAddressOfPlane(img, 0);
        const uint8_t *uv_ptr = (const uint8_t *)CVPixelBufferGetBaseAddressOfPlane(img, 1);
        size_t y_stride = CVPixelBufferGetBytesPerRowOfPlane(img, 0);
        size_t uv_stride = CVPixelBufferGetBytesPerRowOfPlane(img, 1);
        size_t y_h = CVPixelBufferGetHeightOfPlane(img, 0);
        size_t uv_h = CVPixelBufferGetHeightOfPlane(img, 1);

        if (y_ptr && uv_ptr) {
            uint32_t packed_y_stride = w;
            uint32_t packed_uv_stride = w;
            size_t total_len = (size_t)packed_y_stride * y_h + (size_t)packed_uv_stride * uv_h;
            uint8_t *packed = (uint8_t *)malloc(total_len);
            if (packed) {
                for (size_t row = 0; row < y_h; row++) {
                    memcpy(packed + row * packed_y_stride, y_ptr + row * y_stride, packed_y_stride);
                }
                uint8_t *dst_uv = packed + (size_t)packed_y_stride * y_h;
                for (size_t row = 0; row < uv_h; row++) {
                    memcpy(dst_uv + row * packed_uv_stride, uv_ptr + row * uv_stride, packed_uv_stride);
                }

                CMTime pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer);
                uint64_t ts_us = CMTIME_IS_VALID(pts) ? (uint64_t)(CMTimeGetSeconds(pts) * 1e6) : cb_start_us;
                uint64_t seq = ++self.sequence;
                uint64_t cap_lat = rx_now_us() - cb_start_us;

                self.frameCb(
                    self.userData,
                    self.displayId,
                    w,
                    h,
                    packed,
                    (uint32_t)total_len,
                    packed_y_stride,
                    packed_uv_stride,
                    ts_us,
                    seq,
                    cap_lat
                );
                free(packed);
            }
        }
    } else if (plane_count == 0 && w > 0 && h > 0 && CVPixelBufferGetPixelFormatType(img) == kCVPixelFormatType_32BGRA) {
        const uint8_t *bgra_ptr = (const uint8_t *)CVPixelBufferGetBaseAddress(img);
        size_t src_stride = CVPixelBufferGetBytesPerRow(img);
        if (bgra_ptr) {
            uint32_t packed_stride = w * 4;
            size_t total_len = (size_t)packed_stride * h;
            uint8_t *packed = (uint8_t *)malloc(total_len);
            if (packed) {
                for (size_t row = 0; row < h; row++) {
                    memcpy(packed + row * packed_stride, bgra_ptr + row * src_stride, packed_stride);
                }
                CMTime pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer);
                uint64_t ts_us = CMTIME_IS_VALID(pts) ? (uint64_t)(CMTimeGetSeconds(pts) * 1e6) : cb_start_us;
                uint64_t seq = ++self.sequence;
                uint64_t cap_lat = rx_now_us() - cb_start_us;
                // stride_uv == 0 signals packed BGRA8 to Rust callback
                self.frameCb(
                    self.userData,
                    self.displayId,
                    w,
                    h,
                    packed,
                    (uint32_t)total_len,
                    packed_stride,
                    0,
                    ts_us,
                    seq,
                    cap_lat
                );
                free(packed);
            }
        }
    }

    CVPixelBufferUnlockBaseAddress(img, kCVPixelBufferLock_ReadOnly);
}

- (void)stream:(id)stream didStopWithError:(NSError *)error {
    (void)stream;
    if (self.errorCb && error != nil) {
        self.errorCb(self.userData, error.localizedDescription.UTF8String);
    }
}

@end

typedef void (^RxCGDSFrameHandler)(int32_t status, uint64_t displayTime, IOSurfaceRef frameSurface, const void *updateRef);
typedef CFTypeRef (*RxCGDSCreateFn)(CGDirectDisplayID display, size_t outputWidth, size_t outputHeight, int32_t pixelFormat, CFDictionaryRef properties, dispatch_queue_t queue, RxCGDSFrameHandler handler);
typedef CGError (*RxCGDSStartFn)(CFTypeRef displayStream);
typedef CGError (*RxCGDSStopFn)(CFTypeRef displayStream);

struct RxMacCapturerHandle {
    id stream;                   // SCStream on macOS 12.3+
    RxMacStreamBridge *bridge;
    CFTypeRef cg_stream;         // CGDisplayStreamRef on macOS 10.15–12.2
    dispatch_queue_t sample_queue;
    _Atomic bool stopped;
    _Atomic uint64_t cg_sequence;
};

static RxMacCapturerHandle *rx_macos_capturer_start_cgds(
    uint32_t display_id,
    uint32_t target_fps,
    bool include_cursor,
    RxMacFrameCallback frame_cb,
    RxMacCaptureErrorCallback error_cb,
    void *user_data,
    char *err_buf,
    uint32_t err_buf_len
) {
    (void)error_cb;
    RxCGDSCreateFn fn_create = (RxCGDSCreateFn)dlsym(RTLD_DEFAULT, "CGDisplayStreamCreateWithDispatchQueue");
    RxCGDSStartFn fn_start = (RxCGDSStartFn)dlsym(RTLD_DEFAULT, "CGDisplayStreamStart");
    RxCGDSStopFn fn_stop = (RxCGDSStopFn)dlsym(RTLD_DEFAULT, "CGDisplayStreamStop");
    if (!fn_create || !fn_start || !fn_stop) {
        rx_write_err(err_buf, err_buf_len, "Neither ScreenCaptureKit nor CGDisplayStream is available on this macOS version");
        return NULL;
    }

    CGDirectDisplayID target_did = CGMainDisplayID();
    if (display_id != 0) {
        uint32_t count = 0;
        if (CGGetActiveDisplayList(0, NULL, &count) == kCGErrorSuccess && count > 0) {
            CGDirectDisplayID *ids = (CGDirectDisplayID *)calloc(count, sizeof(CGDirectDisplayID));
            if (ids) {
                if (CGGetActiveDisplayList(count, ids, &count) == kCGErrorSuccess) {
                    for (uint32_t i = 0; i < count; i++) {
                        if ((uint32_t)ids[i] == display_id) {
                            target_did = ids[i];
                            break;
                        }
                    }
                }
                free(ids);
            }
        }
    }

    CGRect bounds = CGDisplayBounds(target_did);
    uint32_t cap_w = 0, cap_h = 0;
    rx_compute_capture_size(target_did, (uint32_t)bounds.size.width, (uint32_t)bounds.size.height, &cap_w, &cap_h);

    NSMutableDictionary *props = [NSMutableDictionary dictionary];
    CFStringRef *k_min_time = (CFStringRef *)dlsym(RTLD_DEFAULT, "kCGDisplayStreamMinimumFrameTime");
    CFStringRef *k_cursor = (CFStringRef *)dlsym(RTLD_DEFAULT, "kCGDisplayStreamShowCursor");
    CFStringRef *k_qdepth = (CFStringRef *)dlsym(RTLD_DEFAULT, "kCGDisplayStreamQueueDepth");
    CFStringRef *k_aspect = (CFStringRef *)dlsym(RTLD_DEFAULT, "kCGDisplayStreamPreserveAspectRatio");
    double fps = target_fps > 0 ? (double)target_fps : 60.0;
    if (k_min_time && *k_min_time) props[(__bridge NSString *)*k_min_time] = @(1.0 / fps);
    if (k_cursor && *k_cursor) props[(__bridge NSString *)*k_cursor] = @(include_cursor);
    if (k_qdepth && *k_qdepth) props[(__bridge NSString *)*k_qdepth] = @2;
    if (k_aspect && *k_aspect) props[(__bridge NSString *)*k_aspect] = @YES;

    RxMacCapturerHandle *handle = (RxMacCapturerHandle *)calloc(1, sizeof(RxMacCapturerHandle));
    if (!handle) {
        rx_write_err(err_buf, err_buf_len, "Out of memory allocating capturer handle");
        return NULL;
    }
    atomic_init(&handle->stopped, false);
    atomic_init(&handle->cg_sequence, 0);
    dispatch_queue_t q = dispatch_queue_create("io.remotex.capture.cgds", DISPATCH_QUEUE_SERIAL);
    handle->sample_queue = q;
    uint32_t resolved_did = (uint32_t)target_did;

    CFTypeRef cg_stream = fn_create(
        target_did,
        cap_w,
        cap_h,
        (int32_t)kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
        (__bridge CFDictionaryRef)props,
        q,
        ^(int32_t status, uint64_t displayTime, IOSurfaceRef frameSurface, const void *updateRef) {
            (void)displayTime;
            (void)updateRef;
            // kCGDisplayStreamFrameStatusFrameComplete == 0
            if (status != 0 || frameSurface == NULL || !frame_cb) return;
            if (atomic_load(&handle->stopped)) return;

            uint64_t cb_start_us = rx_now_us();
            if (IOSurfaceLock(frameSurface, kIOSurfaceLockReadOnly, NULL) != kIOReturnSuccess) return;

            size_t plane_count = IOSurfaceGetPlaneCount(frameSurface);
            uint32_t w = (uint32_t)IOSurfaceGetWidth(frameSurface);
            uint32_t h = (uint32_t)IOSurfaceGetHeight(frameSurface);
            if (plane_count >= 2 && w > 0 && h > 0) {
                const uint8_t *y_ptr = (const uint8_t *)IOSurfaceGetBaseAddressOfPlane(frameSurface, 0);
                const uint8_t *uv_ptr = (const uint8_t *)IOSurfaceGetBaseAddressOfPlane(frameSurface, 1);
                size_t y_stride = IOSurfaceGetBytesPerRowOfPlane(frameSurface, 0);
                size_t uv_stride = IOSurfaceGetBytesPerRowOfPlane(frameSurface, 1);
                size_t y_h = IOSurfaceGetHeightOfPlane(frameSurface, 0);
                size_t uv_h = IOSurfaceGetHeightOfPlane(frameSurface, 1);

                if (y_ptr && uv_ptr) {
                    uint32_t packed_y_stride = w;
                    uint32_t packed_uv_stride = w;
                    size_t total_len = (size_t)packed_y_stride * y_h + (size_t)packed_uv_stride * uv_h;
                    uint8_t *packed = (uint8_t *)malloc(total_len);
                    if (packed) {
                        for (size_t row = 0; row < y_h; row++) {
                            memcpy(packed + row * packed_y_stride, y_ptr + row * y_stride, packed_y_stride);
                        }
                        uint8_t *dst_uv = packed + (size_t)packed_y_stride * y_h;
                        for (size_t row = 0; row < uv_h; row++) {
                            memcpy(dst_uv + row * packed_uv_stride, uv_ptr + row * uv_stride, packed_uv_stride);
                        }
                        uint64_t ts_us = cb_start_us;
                        uint64_t seq = atomic_fetch_add(&handle->cg_sequence, 1) + 1;
                        uint64_t cap_lat = rx_now_us() - cb_start_us;
                        frame_cb(
                            user_data,
                            resolved_did,
                            w,
                            h,
                            packed,
                            (uint32_t)total_len,
                            packed_y_stride,
                            packed_uv_stride,
                            ts_us,
                            seq,
                            cap_lat
                        );
                        free(packed);
                    }
                }
            }
            IOSurfaceUnlock(frameSurface, kIOSurfaceLockReadOnly, NULL);
        }
    );

    if (!cg_stream) {
        free(handle);
        rx_write_err(err_buf, err_buf_len, "CGDisplayStreamCreateWithDispatchQueue returned NULL");
        return NULL;
    }

    CGError start_err = fn_start(cg_stream);
    if (start_err != kCGErrorSuccess) {
        atomic_store(&handle->stopped, true);
        fn_stop(cg_stream);
        dispatch_sync(q, ^{});
        CFRelease(cg_stream);
        free(handle);
        char msg[128];
        snprintf(msg, sizeof(msg), "CGDisplayStreamStart failed with CGError %d", (int)start_err);
        rx_write_err(err_buf, err_buf_len, msg);
        return NULL;
    }

    handle->cg_stream = cg_stream;
    return handle;
}

RxMacCapturerHandle *rx_macos_capturer_start(
    uint32_t display_id,
    uint32_t target_fps,
    bool include_cursor,
    RxMacFrameCallback frame_cb,
    RxMacCaptureErrorCallback error_cb,
    void *user_data,
    char *err_buf,
    uint32_t err_buf_len
) {
    if (!rx_macos_preflight_screen_capture()) {
        rx_write_err(err_buf, err_buf_len, "macOS Screen Recording TCC permission not granted");
        return NULL;
    }

    if (@available(macOS 12.3, *)) {
        if (rx_ensure_sck_loaded()) {
            Class scContentCls = NSClassFromString(@"SCShareableContent");
            Class scFilterCls = NSClassFromString(@"SCContentFilter");
            Class scConfigCls = NSClassFromString(@"SCStreamConfiguration");
            Class scStreamCls = NSClassFromString(@"SCStream");

            __block id<RxSCShareableContent> content = nil;
            __block NSError *content_err = nil;
            dispatch_semaphore_t sem = dispatch_semaphore_create(0);
            [(Class<RxSCShareableContent>)scContentCls getShareableContentWithCompletionHandler:^(id sc, NSError *err) {
                content = sc;
                content_err = err;
                dispatch_semaphore_signal(sem);
            }];
            dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5 * NSEC_PER_SEC)));

            if (!content || content.displays.count == 0) {
                const char *msg = content_err ? content_err.localizedDescription.UTF8String : "No shareable SCDisplay available";
                rx_write_err(err_buf, err_buf_len, msg);
                return NULL;
            }

            id<RxSCDisplay> target = nil;
            if (display_id != 0) {
                for (id<RxSCDisplay> d in content.displays) {
                    if ((uint32_t)d.displayID == display_id) {
                        target = d;
                        break;
                    }
                }
            }
            if (!target) {
                CGDirectDisplayID main_id = CGMainDisplayID();
                for (id<RxSCDisplay> d in content.displays) {
                    if (d.displayID == main_id) {
                        target = d;
                        break;
                    }
                }
            }
            if (!target) {
                target = content.displays.firstObject;
            }

            id filter = [(id<RxSCContentFilter>)[scFilterCls alloc] initWithDisplay:target excludingWindows:@[]];
            id<RxSCStreamConfiguration> cfg = [[scConfigCls alloc] init];
            uint32_t cap_w = 0, cap_h = 0;
            rx_compute_capture_size(target.displayID, (uint32_t)target.width, (uint32_t)target.height, &cap_w, &cap_h);
            cfg.width = cap_w;
            cfg.height = cap_h;
            cfg.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange;
            cfg.minimumFrameInterval = CMTimeMake(1, target_fps > 0 ? (int32_t)target_fps : 60);
            cfg.queueDepth = 2;
            cfg.showsCursor = include_cursor;

            RxMacStreamBridge *bridge = [[RxMacStreamBridge alloc] init];
            bridge.displayId = (uint32_t)target.displayID;
            bridge.frameCb = frame_cb;
            bridge.errorCb = error_cb;
            bridge.userData = user_data;
            bridge.sequence = 0;

            id<RxSCStream> stream = [(id<RxSCStream>)[scStreamCls alloc] initWithFilter:filter configuration:cfg delegate:bridge];
            dispatch_queue_t q = dispatch_queue_create("io.remotex.capture.sck", DISPATCH_QUEUE_SERIAL);
            NSError *add_err = nil;
            if (![stream addStreamOutput:bridge type:0 sampleHandlerQueue:q error:&add_err]) {
                rx_write_err(err_buf, err_buf_len, add_err ? add_err.localizedDescription.UTF8String : "SCStream addStreamOutput failed");
                return NULL;
            }

            __block NSError *start_err = nil;
            dispatch_semaphore_t start_sem = dispatch_semaphore_create(0);
            [stream startCaptureWithCompletionHandler:^(NSError *err) {
                start_err = err;
                dispatch_semaphore_signal(start_sem);
            }];
            dispatch_semaphore_wait(start_sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(5 * NSEC_PER_SEC)));

            if (start_err != nil) {
                rx_write_err(err_buf, err_buf_len, start_err.localizedDescription.UTF8String);
                return NULL;
            }

            RxMacCapturerHandle *handle = (RxMacCapturerHandle *)calloc(1, sizeof(RxMacCapturerHandle));
            atomic_init(&handle->stopped, false);
            handle->stream = stream;
            handle->bridge = bridge;
            handle->sample_queue = q;
            return handle;
        }
    }

    return rx_macos_capturer_start_cgds(
        display_id,
        target_fps,
        include_cursor,
        frame_cb,
        error_cb,
        user_data,
        err_buf,
        err_buf_len
    );
}

void rx_macos_capturer_stop(RxMacCapturerHandle *handle) {
    if (!handle) return;
    atomic_store(&handle->stopped, true);
    if (handle->stream) {
        dispatch_semaphore_t sem = dispatch_semaphore_create(0);
        [(id<RxSCStream>)handle->stream stopCaptureWithCompletionHandler:^(NSError *err) {
            (void)err;
            dispatch_semaphore_signal(sem);
        }];
        dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(3 * NSEC_PER_SEC)));
        handle->stream = nil;
    }
    if (handle->cg_stream) {
        RxCGDSStopFn fn_stop = (RxCGDSStopFn)dlsym(RTLD_DEFAULT, "CGDisplayStreamStop");
        if (fn_stop) {
            fn_stop(handle->cg_stream);
        }
        if (handle->sample_queue) {
            dispatch_sync(handle->sample_queue, ^{});
        }
        CFRelease(handle->cg_stream);
        handle->cg_stream = NULL;
    }
    handle->bridge = nil;
    handle->sample_queue = nil;
    free(handle);
}

/* =========================================================================
 * Stateful VideoToolbox H.264 Hardware Encoder
 * ========================================================================= */

typedef struct {
    dispatch_semaphore_t done;
    uint64_t submit_us;
    RxMacEncodedOutput output;
    OSStatus status;
} RxEncFrameCtx;

struct RxMacVtEncoderHandle {
    VTCompressionSessionRef session;
    uint32_t width;
    uint32_t height;
    bool hardware_accelerated;
};

static void rx_vt_apply_bitrate_limits(VTCompressionSessionRef session, uint32_t bitrate_bps) {
    uint32_t clamped = bitrate_bps > 100000 ? bitrate_bps : 100000;
    VTSessionSetProperty(session, kVTCompressionPropertyKey_AverageBitRate, (__bridge CFNumberRef)@(clamped));
    uint32_t bytes_per_sec = (uint32_t)(((uint64_t)clamped * 12ULL) / 80ULL);
    if (bytes_per_sec < 16384U) bytes_per_sec = 16384U;
    CFArrayRef limits = (__bridge CFArrayRef)@[ @(bytes_per_sec), @(1.0) ];
    VTSessionSetProperty(session, kVTCompressionPropertyKey_DataRateLimits, limits);
}

static void rx_append_annexb_nalu(uint8_t **buf, size_t *len, size_t *cap, const uint8_t *nalu, size_t nalu_len) {
    size_t needed = *len + 4 + nalu_len;
    if (needed > *cap) {
        size_t next_cap = (*cap == 0 ? 4096 : *cap * 2);
        while (next_cap < needed) next_cap *= 2;
        uint8_t *next_buf = (uint8_t *)realloc(*buf, next_cap);
        if (!next_buf) return;
        *buf = next_buf;
        *cap = next_cap;
    }
    uint8_t *p = *buf + *len;
    p[0] = 0; p[1] = 0; p[2] = 0; p[3] = 1;
    memcpy(p + 4, nalu, nalu_len);
    *len += 4 + nalu_len;
}

static void rx_vt_encode_cb(
    void *output_ref,
    void *source_ref,
    OSStatus status,
    VTEncodeInfoFlags info_flags,
    CMSampleBufferRef sample_buffer
) {
    RxMacVtEncoderHandle *handle = (RxMacVtEncoderHandle *)output_ref;
    RxEncFrameCtx *fctx = (RxEncFrameCtx *)source_ref;
    if (!fctx) return;

    fctx->status = status;
    fctx->output.hardware_accelerated = handle ? handle->hardware_accelerated : false;
    fctx->output.encode_latency_us = rx_now_us() - fctx->submit_us;

    if (status != noErr || sample_buffer == NULL || (info_flags & kVTEncodeInfo_FrameDropped)) {
        dispatch_semaphore_signal(fctx->done);
        return;
    }

    bool is_keyframe = false;
    CFArrayRef attachments = CMSampleBufferGetSampleAttachmentsArray(sample_buffer, false);
    if (attachments != NULL && CFArrayGetCount(attachments) > 0) {
        CFDictionaryRef dict = (CFDictionaryRef)CFArrayGetValueAtIndex(attachments, 0);
        is_keyframe = !CFDictionaryContainsKey(dict, kCMSampleAttachmentKey_NotSync);
    }
    fctx->output.is_keyframe = is_keyframe;

    uint8_t *annexb = NULL;
    size_t annexb_len = 0;
    size_t annexb_cap = 0;

    CMFormatDescriptionRef fmt = CMSampleBufferGetFormatDescription(sample_buffer);
    if (is_keyframe && fmt != NULL) {
        const uint8_t *sps = NULL;
        size_t sps_len = 0;
        const uint8_t *pps = NULL;
        size_t pps_len = 0;
        int nal_hdr_len = 4;

        if (CMVideoFormatDescriptionGetH264ParameterSetAtIndex(fmt, 0, &sps, &sps_len, NULL, &nal_hdr_len) == noErr && sps && sps_len > 0) {
            fctx->output.sps_data = (uint8_t *)malloc(sps_len);
            if (fctx->output.sps_data) {
                memcpy(fctx->output.sps_data, sps, sps_len);
                fctx->output.sps_len = (uint32_t)sps_len;
            }
            rx_append_annexb_nalu(&annexb, &annexb_len, &annexb_cap, sps, sps_len);
        }
        if (CMVideoFormatDescriptionGetH264ParameterSetAtIndex(fmt, 1, &pps, &pps_len, NULL, &nal_hdr_len) == noErr && pps && pps_len > 0) {
            fctx->output.pps_data = (uint8_t *)malloc(pps_len);
            if (fctx->output.pps_data) {
                memcpy(fctx->output.pps_data, pps, pps_len);
                fctx->output.pps_len = (uint32_t)pps_len;
            }
            rx_append_annexb_nalu(&annexb, &annexb_len, &annexb_cap, pps, pps_len);
        }
    }

    CMBlockBufferRef block = CMSampleBufferGetDataBuffer(sample_buffer);
    if (block != NULL) {
        size_t total_len = 0;
        char *data_ptr = NULL;
        if (CMBlockBufferGetDataPointer(block, 0, NULL, &total_len, &data_ptr) == noErr && data_ptr && total_len > 0) {
            size_t offset = 0;
            while (offset + 4 <= total_len) {
                uint32_t nal_len =
                    ((uint32_t)(uint8_t)data_ptr[offset] << 24) |
                    ((uint32_t)(uint8_t)data_ptr[offset + 1] << 16) |
                    ((uint32_t)(uint8_t)data_ptr[offset + 2] << 8) |
                    (uint32_t)(uint8_t)data_ptr[offset + 3];
                offset += 4;
                if (nal_len == 0 || offset + nal_len > total_len) break;
                rx_append_annexb_nalu(&annexb, &annexb_len, &annexb_cap, (const uint8_t *)(data_ptr + offset), nal_len);
                offset += nal_len;
            }
        }
    }

    fctx->output.annexb_data = annexb;
    fctx->output.annexb_len = (uint32_t)annexb_len;
    dispatch_semaphore_signal(fctx->done);
}

RxMacVtEncoderHandle *rx_macos_vt_encoder_create(
    uint32_t width,
    uint32_t height,
    uint32_t target_fps,
    uint32_t bitrate_bps,
    uint32_t keyframe_interval_frames,
    bool *out_hardware_accelerated,
    char *err_buf,
    uint32_t err_buf_len
) {
    if (out_hardware_accelerated) *out_hardware_accelerated = false;
    if (width == 0 || height == 0) {
        rx_write_err(err_buf, err_buf_len, "Invalid VideoToolbox encoder dimensions");
        return NULL;
    }

    RxMacVtEncoderHandle *handle = (RxMacVtEncoderHandle *)calloc(1, sizeof(RxMacVtEncoderHandle));
    if (!handle) return NULL;
    handle->width = width;
    handle->height = height;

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
        rx_vt_encode_cb,
        handle,
        &handle->session
    );
    if (status != noErr || !handle->session) {
        char msg[128];
        snprintf(msg, sizeof(msg), "VTCompressionSessionCreate failed with OSStatus %d", (int)status);
        rx_write_err(err_buf, err_buf_len, msg);
        free(handle);
        return NULL;
    }

    VTSessionSetProperty(handle->session, kVTCompressionPropertyKey_RealTime, kCFBooleanTrue);
    VTSessionSetProperty(handle->session, kVTCompressionPropertyKey_AllowFrameReordering, kCFBooleanFalse);
    if (@available(macOS 11.0, *)) {
        if (&kVTCompressionPropertyKey_PrioritizeEncodingSpeedOverQuality != NULL) {
            VTSessionSetProperty(handle->session, kVTCompressionPropertyKey_PrioritizeEncodingSpeedOverQuality, kCFBooleanTrue);
        }
    }
    VTSessionSetProperty(handle->session, kVTCompressionPropertyKey_MaxFrameDelayCount, (__bridge CFNumberRef)@0);
    VTSessionSetProperty(handle->session, kVTCompressionPropertyKey_ProfileLevel, kVTProfileLevel_H264_Main_AutoLevel);
    rx_vt_apply_bitrate_limits(handle->session, bitrate_bps);
    VTSessionSetProperty(handle->session, kVTCompressionPropertyKey_ExpectedFrameRate, (__bridge CFNumberRef)@(target_fps > 0 ? target_fps : 60));
    VTSessionSetProperty(handle->session, kVTCompressionPropertyKey_MaxKeyFrameInterval, (__bridge CFNumberRef)@(keyframe_interval_frames > 0 ? keyframe_interval_frames : 120));

    CFBooleanRef using_hw = NULL;
    if (VTSessionCopyProperty(handle->session, kVTCompressionPropertyKey_UsingHardwareAcceleratedVideoEncoder, NULL, &using_hw) == noErr && using_hw != NULL) {
        handle->hardware_accelerated = CFBooleanGetValue(using_hw);
        CFRelease(using_hw);
    }
    if (out_hardware_accelerated) {
        *out_hardware_accelerated = handle->hardware_accelerated;
    }

    status = VTCompressionSessionPrepareToEncodeFrames(handle->session);
    if (status != noErr) {
        char msg[128];
        snprintf(msg, sizeof(msg), "VTCompressionSessionPrepareToEncodeFrames failed: %d", (int)status);
        rx_write_err(err_buf, err_buf_len, msg);
        VTCompressionSessionInvalidate(handle->session);
        CFRelease(handle->session);
        free(handle);
        return NULL;
    }

    return handle;
}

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
) {
    if (!handle || !handle->session || !nv12_bytes || !out_pkt) {
        rx_write_err(err_buf, err_buf_len, "Invalid arguments to rx_macos_vt_encoder_encode_nv12");
        return -1;
    }
    memset(out_pkt, 0, sizeof(*out_pkt));

    size_t min_y = (size_t)stride_y * height;
    size_t min_uv = (size_t)stride_uv * (height / 2);
    if (nv12_len < min_y + min_uv) {
        rx_write_err(err_buf, err_buf_len, "NV12 input buffer too small for dimensions");
        return -2;
    }

    CVPixelBufferRef pb = NULL;
    CVPixelBufferPoolRef pool = VTCompressionSessionGetPixelBufferPool(handle->session);
    CVReturn cv_ret = pool ? CVPixelBufferPoolCreatePixelBuffer(NULL, pool, &pb) : kCVReturnError;
    if (cv_ret != kCVReturnSuccess || !pb) {
        NSDictionary *attrs = @{
            (__bridge NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange),
            (__bridge NSString *)kCVPixelBufferWidthKey: @(width),
            (__bridge NSString *)kCVPixelBufferHeightKey: @(height),
            (__bridge NSString *)kCVPixelBufferIOSurfacePropertiesKey: @{}
        };
        cv_ret = CVPixelBufferCreate(NULL, width, height, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, (__bridge CFDictionaryRef)attrs, &pb);
    }
    if (cv_ret != kCVReturnSuccess || !pb) {
        rx_write_err(err_buf, err_buf_len, "Failed to allocate IOSurface CVPixelBuffer");
        return -3;
    }

    CVPixelBufferLockBaseAddress(pb, 0);
    uint8_t *dst_y = (uint8_t *)CVPixelBufferGetBaseAddressOfPlane(pb, 0);
    size_t dst_y_stride = CVPixelBufferGetBytesPerRowOfPlane(pb, 0);
    for (uint32_t row = 0; row < height; row++) {
        memcpy(dst_y + row * dst_y_stride, nv12_bytes + row * stride_y, width);
    }
    uint8_t *dst_uv = (uint8_t *)CVPixelBufferGetBaseAddressOfPlane(pb, 1);
    size_t dst_uv_stride = CVPixelBufferGetBytesPerRowOfPlane(pb, 1);
    const uint8_t *src_uv = nv12_bytes + min_y;
    for (uint32_t row = 0; row < height / 2; row++) {
        memcpy(dst_uv + row * dst_uv_stride, src_uv + row * stride_uv, width);
    }
    CVPixelBufferUnlockBaseAddress(pb, 0);

    RxEncFrameCtx fctx = {0};
    fctx.done = dispatch_semaphore_create(0);
    fctx.submit_us = rx_now_us();

    NSDictionary *frame_props = force_keyframe
        ? @{(__bridge NSString *)kVTEncodeFrameOptionKey_ForceKeyFrame: @YES}
        : nil;
    CMTime pts = CMTimeMake((int64_t)timestamp_us, 1000000);
    VTEncodeInfoFlags flags_out = 0;
    OSStatus status = VTCompressionSessionEncodeFrame(
        handle->session,
        pb,
        pts,
        kCMTimeInvalid,
        (__bridge CFDictionaryRef)frame_props,
        &fctx,
        &flags_out
    );
    CFRelease(pb);

    if (status != noErr) {
        char msg[128];
        snprintf(msg, sizeof(msg), "VTCompressionSessionEncodeFrame failed: %d", (int)status);
        rx_write_err(err_buf, err_buf_len, msg);
        return (int32_t)status;
    }

    // Complete immediately so low-latency real-time frames return deterministically to Rust.
    long waited = dispatch_semaphore_wait(fctx.done, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2 * NSEC_PER_SEC)));
    if (waited != 0) {
        rx_write_err(err_buf, err_buf_len, "Timed out waiting for VideoToolbox encode callback");
        return -4;
    }

    if (fctx.status != noErr) {
        char msg[128];
        snprintf(msg, sizeof(msg), "VideoToolbox encode callback OSStatus %d", (int)fctx.status);
        rx_write_err(err_buf, err_buf_len, msg);
        rx_macos_vt_encoded_output_free(&fctx.output);
        return (int32_t)fctx.status;
    }

    *out_pkt = fctx.output;
    return 0;
}

int32_t rx_macos_vt_encoder_set_bitrate(RxMacVtEncoderHandle *handle, uint32_t bitrate_bps) {
    if (!handle || !handle->session) return -1;
    rx_vt_apply_bitrate_limits(handle->session, bitrate_bps);
    return 0;
}

void rx_macos_vt_encoded_output_free(RxMacEncodedOutput *pkt) {
    if (!pkt) return;
    free(pkt->annexb_data);
    free(pkt->sps_data);
    free(pkt->pps_data);
    memset(pkt, 0, sizeof(*pkt));
}

void rx_macos_vt_encoder_destroy(RxMacVtEncoderHandle *handle) {
    if (!handle) return;
    if (handle->session) {
        VTCompressionSessionCompleteFrames(handle->session, kCMTimeInvalid);
        VTCompressionSessionInvalidate(handle->session);
        CFRelease(handle->session);
        handle->session = NULL;
    }
    free(handle);
}

/* =========================================================================
 * Stateful VideoToolbox H.264 Hardware Decoder
 * ========================================================================= */

typedef struct {
    dispatch_semaphore_t done;
    uint64_t submit_us;
    RxMacDecodedOutput output;
    OSStatus status;
} RxDecFrameCtx;

struct RxMacVtDecoderHandle {
    VTDecompressionSessionRef session;
    CMVideoFormatDescriptionRef format_desc;
    uint8_t *sps;
    size_t sps_len;
    uint8_t *pps;
    size_t pps_len;
    bool hardware_accelerated;
};

static void rx_vt_decode_cb(
    void *dec_ref,
    void *src_ref,
    OSStatus status,
    VTDecodeInfoFlags info_flags,
    CVImageBufferRef img,
    CMTime pts,
    CMTime dur
) {
    (void)info_flags;
    (void)pts;
    (void)dur;
    RxMacVtDecoderHandle *handle = (RxMacVtDecoderHandle *)dec_ref;
    RxDecFrameCtx *fctx = (RxDecFrameCtx *)src_ref;
    if (!fctx) return;

    fctx->status = status;
    fctx->output.hardware_accelerated = handle ? handle->hardware_accelerated : false;
    fctx->output.decode_latency_us = rx_now_us() - fctx->submit_us;

    if (status == noErr && img != NULL) {
        CVPixelBufferLockBaseAddress(img, kCVPixelBufferLock_ReadOnly);
        uint32_t w = (uint32_t)CVPixelBufferGetWidth(img);
        uint32_t h = (uint32_t)CVPixelBufferGetHeight(img);
        size_t planes = CVPixelBufferGetPlaneCount(img);
        if (planes >= 2 && w > 0 && h > 0) {
            const uint8_t *y_ptr = (const uint8_t *)CVPixelBufferGetBaseAddressOfPlane(img, 0);
            const uint8_t *uv_ptr = (const uint8_t *)CVPixelBufferGetBaseAddressOfPlane(img, 1);
            size_t y_stride = CVPixelBufferGetBytesPerRowOfPlane(img, 0);
            size_t uv_stride = CVPixelBufferGetBytesPerRowOfPlane(img, 1);
            size_t y_h = CVPixelBufferGetHeightOfPlane(img, 0);
            size_t uv_h = CVPixelBufferGetHeightOfPlane(img, 1);
            size_t total = (size_t)w * y_h + (size_t)w * uv_h;
            uint8_t *packed = (uint8_t *)malloc(total);
            if (packed) {
                for (size_t r = 0; r < y_h; r++) {
                    memcpy(packed + r * w, y_ptr + r * y_stride, w);
                }
                uint8_t *dst_uv = packed + (size_t)w * y_h;
                for (size_t r = 0; r < uv_h; r++) {
                    memcpy(dst_uv + r * w, uv_ptr + r * uv_stride, w);
                }
                fctx->output.nv12_data = packed;
                fctx->output.nv12_len = (uint32_t)total;
                fctx->output.width = w;
                fctx->output.height = h;
                fctx->output.stride_y = w;
                fctx->output.stride_uv = w;
            }
        }
        CVPixelBufferUnlockBaseAddress(img, kCVPixelBufferLock_ReadOnly);
    }

    dispatch_semaphore_signal(fctx->done);
}

RxMacVtDecoderHandle *rx_macos_vt_decoder_create(void) {
    return (RxMacVtDecoderHandle *)calloc(1, sizeof(RxMacVtDecoderHandle));
}

static bool rx_find_start_code(const uint8_t *data, size_t len, size_t from, size_t *out_pos, size_t *out_sc_len) {
    for (size_t i = from; i + 3 <= len; i++) {
        if (i + 4 <= len && data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) {
            *out_pos = i;
            *out_sc_len = 4;
            return true;
        }
        if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1) {
            *out_pos = i;
            *out_sc_len = 3;
            return true;
        }
    }
    return false;
}

static OSStatus rx_decoder_reconfigure(RxMacVtDecoderHandle *handle, const uint8_t *sps, size_t sps_len, const uint8_t *pps, size_t pps_len) {
    if (handle->session) {
        VTDecompressionSessionInvalidate(handle->session);
        CFRelease(handle->session);
        handle->session = NULL;
    }
    if (handle->format_desc) {
        CFRelease(handle->format_desc);
        handle->format_desc = NULL;
    }
    handle->hardware_accelerated = false;

    const uint8_t *const param_ptrs[2] = { sps, pps };
    const size_t param_sizes[2] = { sps_len, pps_len };
    OSStatus status = CMVideoFormatDescriptionCreateFromH264ParameterSets(
        NULL, 2, param_ptrs, param_sizes, 4, &handle->format_desc
    );
    if (status != noErr || !handle->format_desc) {
        return status;
    }

    VTDecompressionOutputCallbackRecord cb = {
        .decompressionOutputCallback = rx_vt_decode_cb,
        .decompressionOutputRefCon = handle
    };
    CFDictionaryRef dec_spec = (__bridge CFDictionaryRef)@{
        (__bridge NSString *)kVTVideoDecoderSpecification_EnableHardwareAcceleratedVideoDecoder: @YES
    };
    CFDictionaryRef buf_attrs = (__bridge CFDictionaryRef)@{
        (__bridge NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)
    };
    status = VTDecompressionSessionCreate(NULL, handle->format_desc, dec_spec, buf_attrs, &cb, &handle->session);
    if (status != noErr || !handle->session) {
        return status;
    }

    CFBooleanRef using_hw = NULL;
    if (VTSessionCopyProperty(handle->session, kVTDecompressionPropertyKey_UsingHardwareAcceleratedVideoDecoder, NULL, &using_hw) == noErr && using_hw != NULL) {
        handle->hardware_accelerated = CFBooleanGetValue(using_hw);
        CFRelease(using_hw);
    }

    free(handle->sps);
    free(handle->pps);
    handle->sps = (uint8_t *)malloc(sps_len);
    handle->pps = (uint8_t *)malloc(pps_len);
    if (handle->sps) memcpy(handle->sps, sps, sps_len);
    if (handle->pps) memcpy(handle->pps, pps, pps_len);
    handle->sps_len = sps_len;
    handle->pps_len = pps_len;
    return noErr;
}

int32_t rx_macos_vt_decoder_decode_annexb(
    RxMacVtDecoderHandle *handle,
    const uint8_t *annexb_bytes,
    uint32_t annexb_len,
    uint64_t timestamp_us,
    RxMacDecodedOutput *out_frame,
    char *err_buf,
    uint32_t err_buf_len
) {
    if (!handle || !annexb_bytes || annexb_len == 0 || !out_frame) {
        rx_write_err(err_buf, err_buf_len, "Invalid arguments to rx_macos_vt_decoder_decode_annexb");
        return -1;
    }
    memset(out_frame, 0, sizeof(*out_frame));

    const uint8_t *sps = NULL; size_t sps_len = 0;
    const uint8_t *pps = NULL; size_t pps_len = 0;

    uint8_t *avcc_buf = (uint8_t *)malloc((size_t)annexb_len + 64);
    if (!avcc_buf) return -2;
    size_t avcc_len = 0;

    size_t pos = 0, sc_len = 0;
    bool has_vcl = false;
    while (rx_find_start_code(annexb_bytes, annexb_len, pos, &pos, &sc_len)) {
        size_t nalu_start = pos + sc_len;
        size_t next_pos = 0, next_sc = 0;
        size_t nalu_end = rx_find_start_code(annexb_bytes, annexb_len, nalu_start, &next_pos, &next_sc)
            ? next_pos
            : (size_t)annexb_len;
        pos = nalu_end;
        if (nalu_end <= nalu_start) continue;

        const uint8_t *nalu = annexb_bytes + nalu_start;
        size_t nlen = nalu_end - nalu_start;
        uint8_t ntype = nalu[0] & 0x1F;
        if (ntype == 7) {
            sps = nalu; sps_len = nlen;
        } else if (ntype == 8) {
            pps = nalu; pps_len = nlen;
        } else if (ntype >= 1 && ntype <= 5) {
            has_vcl = true;
            uint32_t be_len = (uint32_t)nlen;
            avcc_buf[avcc_len++] = (uint8_t)((be_len >> 24) & 0xFF);
            avcc_buf[avcc_len++] = (uint8_t)((be_len >> 16) & 0xFF);
            avcc_buf[avcc_len++] = (uint8_t)((be_len >> 8) & 0xFF);
            avcc_buf[avcc_len++] = (uint8_t)(be_len & 0xFF);
            memcpy(avcc_buf + avcc_len, nalu, nlen);
            avcc_len += nlen;
        }
    }

    if (sps && pps) {
        bool changed = !handle->session ||
            handle->sps_len != sps_len || handle->pps_len != pps_len ||
            memcmp(handle->sps, sps, sps_len) != 0 ||
            memcmp(handle->pps, pps, pps_len) != 0;
        if (changed) {
            OSStatus cfg_st = rx_decoder_reconfigure(handle, sps, sps_len, pps, pps_len);
            if (cfg_st != noErr) {
                free(avcc_buf);
                char msg[128];
                snprintf(msg, sizeof(msg), "VideoToolbox decoder configure failed: %d", (int)cfg_st);
                rx_write_err(err_buf, err_buf_len, msg);
                return (int32_t)cfg_st;
            }
        }
    }

    if (!has_vcl || !handle->session || !handle->format_desc) {
        free(avcc_buf);
        return 0; // Parameter-set-only packet or waiting for initial SPS/PPS
    }

    CMBlockBufferRef block = NULL;
    OSStatus status = CMBlockBufferCreateWithMemoryBlock(
        NULL, avcc_buf, avcc_len, kCFAllocatorNull, NULL, 0, avcc_len, 0, &block
    );
    if (status != noErr || !block) {
        free(avcc_buf);
        rx_write_err(err_buf, err_buf_len, "CMBlockBufferCreateWithMemoryBlock failed");
        return (int32_t)status;
    }

    CMSampleBufferRef sample = NULL;
    const size_t sample_size = avcc_len;
    CMSampleTimingInfo timing = {
        .duration = kCMTimeInvalid,
        .presentationTimeStamp = CMTimeMake((int64_t)timestamp_us, 1000000),
        .decodeTimeStamp = kCMTimeInvalid
    };
    status = CMSampleBufferCreateReady(NULL, block, handle->format_desc, 1, 1, &timing, 1, &sample_size, &sample);
    if (status != noErr || !sample) {
        CFRelease(block);
        free(avcc_buf);
        rx_write_err(err_buf, err_buf_len, "CMSampleBufferCreateReady failed");
        return (int32_t)status;
    }

    RxDecFrameCtx fctx = {0};
    fctx.done = dispatch_semaphore_create(0);
    fctx.submit_us = rx_now_us();

    VTDecodeInfoFlags flags_out = 0;
    status = VTDecompressionSessionDecodeFrame(handle->session, sample, kVTDecodeFrame_1xRealTimePlayback, &fctx, &flags_out);
    CFRelease(sample);
    CFRelease(block);
    free(avcc_buf);

    if (status != noErr) {
        char msg[128];
        snprintf(msg, sizeof(msg), "VTDecompressionSessionDecodeFrame failed: %d", (int)status);
        rx_write_err(err_buf, err_buf_len, msg);
        return (int32_t)status;
    }

    long waited = dispatch_semaphore_wait(fctx.done, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2 * NSEC_PER_SEC)));
    if (waited != 0) {
        rx_write_err(err_buf, err_buf_len, "Timed out waiting for VideoToolbox decode callback");
        return -4;
    }
    if (fctx.status != noErr) {
        char msg[128];
        snprintf(msg, sizeof(msg), "VideoToolbox decode callback OSStatus %d", (int)fctx.status);
        rx_write_err(err_buf, err_buf_len, msg);
        rx_macos_vt_decoded_output_free(&fctx.output);
        return (int32_t)fctx.status;
    }

    *out_frame = fctx.output;
    return 0;
}

bool rx_macos_vt_decoder_is_hardware(RxMacVtDecoderHandle *handle) {
    return handle ? handle->hardware_accelerated : false;
}

void rx_macos_vt_decoded_output_free(RxMacDecodedOutput *frame) {
    if (!frame) return;
    free(frame->nv12_data);
    memset(frame, 0, sizeof(*frame));
}

void rx_macos_vt_decoder_destroy(RxMacVtDecoderHandle *handle) {
    if (!handle) return;
    if (handle->session) {
        VTDecompressionSessionWaitForAsynchronousFrames(handle->session);
        VTDecompressionSessionInvalidate(handle->session);
        CFRelease(handle->session);
    }
    if (handle->format_desc) {
        CFRelease(handle->format_desc);
    }
    free(handle->sps);
    free(handle->pps);
    free(handle);
}

/* =========================================================================
 * CoreGraphics Input Injection (Always gated by Accessibility TCC in Rust)
 * ========================================================================= */

static pthread_mutex_t g_input_state_lock = PTHREAD_MUTEX_INITIALIZER;
static bool g_left_down = false;
static bool g_right_down = false;
static bool g_other_down = false;
static int32_t g_last_click_btn = -1;
static uint64_t g_last_click_us = 0;
static double g_last_click_x = 0.0;
static double g_last_click_y = 0.0;
static int64_t g_click_count = 0;
static CGEventFlags g_active_mod_flags = 0;

static CGEventFlags rx_mod_mask_to_cg_flags(uint32_t mod_mask) {
    CGEventFlags flags = 0;
    if (mod_mask & 1u) flags |= kCGEventFlagMaskShift;
    if (mod_mask & 2u) flags |= kCGEventFlagMaskControl;
    if (mod_mask & 4u) flags |= kCGEventFlagMaskAlternate;
    if (mod_mask & 8u) flags |= kCGEventFlagMaskCommand;
    return flags;
}

int32_t rx_macos_post_mouse(double gx, double gy, int32_t event_kind, int32_t button) {
    if (!rx_macos_is_accessibility_trusted(false)) {
        return -10;
    }
    CGPoint pt = CGPointMake(gx, gy);
    CGMouseButton cg_btn = kCGMouseButtonLeft;
    CGEventType cg_type = kCGEventMouseMoved;
    int64_t click_state = 0;
    CGEventFlags mod_flags = 0;

    pthread_mutex_lock(&g_input_state_lock);
    mod_flags = g_active_mod_flags;

    if (event_kind == 1) {
        uint64_t now_us = rx_now_us();
        if (button == g_last_click_btn &&
            g_last_click_us > 0 &&
            (now_us - g_last_click_us) <= 500000ULL &&
            fabs(gx - g_last_click_x) <= 5.0 &&
            fabs(gy - g_last_click_y) <= 5.0) {
            g_click_count = g_click_count < 3 ? (g_click_count + 1) : 3;
        } else {
            g_click_count = 1;
        }
        g_last_click_btn = button;
        g_last_click_us = now_us;
        g_last_click_x = gx;
        g_last_click_y = gy;
        click_state = g_click_count;

        if (button == 1) {
            g_right_down = true;
            cg_btn = kCGMouseButtonRight;
            cg_type = kCGEventRightMouseDown;
        } else if (button == 2 || button == 3 || button == 4) {
            g_other_down = true;
            cg_btn = kCGMouseButtonCenter;
            cg_type = kCGEventOtherMouseDown;
        } else {
            g_left_down = true;
            cg_btn = kCGMouseButtonLeft;
            cg_type = kCGEventLeftMouseDown;
        }
    } else if (event_kind == 2) {
        click_state = (button == g_last_click_btn && g_click_count > 0) ? g_click_count : 1;
        if (button == 1) {
            g_right_down = false;
            cg_btn = kCGMouseButtonRight;
            cg_type = kCGEventRightMouseUp;
        } else if (button == 2 || button == 3 || button == 4) {
            g_other_down = false;
            cg_btn = kCGMouseButtonCenter;
            cg_type = kCGEventOtherMouseUp;
        } else {
            g_left_down = false;
            cg_btn = kCGMouseButtonLeft;
            cg_type = kCGEventLeftMouseUp;
        }
    } else {
        if (g_left_down) {
            cg_btn = kCGMouseButtonLeft;
            cg_type = kCGEventLeftMouseDragged;
        } else if (g_right_down) {
            cg_btn = kCGMouseButtonRight;
            cg_type = kCGEventRightMouseDragged;
        } else if (g_other_down) {
            cg_btn = kCGMouseButtonCenter;
            cg_type = kCGEventOtherMouseDragged;
        } else {
            cg_btn = kCGMouseButtonLeft;
            cg_type = kCGEventMouseMoved;
        }
    }
    pthread_mutex_unlock(&g_input_state_lock);

    CGEventRef ev = CGEventCreateMouseEvent(NULL, cg_type, pt, cg_btn);
    if (!ev) return -1;
    if (click_state > 0) {
        CGEventSetIntegerValueField(ev, kCGMouseEventClickState, click_state);
    }
    if (button == 3 || button == 4) {
        CGEventSetIntegerValueField(ev, kCGMouseEventButtonNumber, button);
    }
    if (mod_flags != 0) {
        CGEventSetFlags(ev, mod_flags);
    }
    CGEventPost(kCGHIDEventTap, ev);
    CFRelease(ev);
    return 0;
}

int32_t rx_macos_post_scroll(int32_t delta_y_px, int32_t delta_x_px) {
    if (!rx_macos_is_accessibility_trusted(false)) {
        return -10;
    }
    pthread_mutex_lock(&g_input_state_lock);
    CGEventFlags mod_flags = g_active_mod_flags;
    pthread_mutex_unlock(&g_input_state_lock);

    CGEventRef ev = CGEventCreateScrollWheelEvent2(NULL, kCGScrollEventUnitPixel, 2, delta_y_px, delta_x_px, 0);
    if (!ev) return -1;
    if (mod_flags != 0) {
        CGEventSetFlags(ev, mod_flags);
    }
    CGEventPost(kCGHIDEventTap, ev);
    CFRelease(ev);
    return 0;
}

int32_t rx_macos_post_key(uint16_t mac_keycode, bool key_down, uint32_t mod_mask) {
    if (!rx_macos_is_accessibility_trusted(false)) {
        return -10;
    }
    CGEventFlags flags = rx_mod_mask_to_cg_flags(mod_mask);
    pthread_mutex_lock(&g_input_state_lock);
    g_active_mod_flags = flags;
    pthread_mutex_unlock(&g_input_state_lock);

    CGEventRef ev = CGEventCreateKeyboardEvent(NULL, (CGKeyCode)mac_keycode, key_down);
    if (!ev) return -1;
    CGEventSetFlags(ev, flags);
    CGEventPost(kCGHIDEventTap, ev);
    CFRelease(ev);
    return 0;
}

/* =========================================================================
 * NSPasteboard UTF-8 Clipboard Sync
 * ========================================================================= */

int64_t rx_macos_clipboard_change_count(void) {
    @autoreleasepool {
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        if (!pb) return -1;
        return (int64_t)[pb changeCount];
    }
}

int32_t rx_macos_clipboard_read_utf8(
    uint8_t *out_buf,
    uint32_t out_buf_len,
    uint32_t *out_written
) {
    if (out_written) *out_written = 0;
    if (!out_buf || out_buf_len == 0 || !out_written) return -1;
    @autoreleasepool {
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        if (!pb) return -1;
        NSString *text = [pb stringForType:NSPasteboardTypeString];
        if (!text || [text length] == 0) return 1;
        NSData *utf8 = [text dataUsingEncoding:NSUTF8StringEncoding];
        if (!utf8 || [utf8 length] == 0) return 1;
        if ([utf8 length] > (NSUInteger)out_buf_len) return -2;
        memcpy(out_buf, [utf8 bytes], [utf8 length]);
        *out_written = (uint32_t)[utf8 length];
        return 0;
    }
}

int32_t rx_macos_clipboard_write_utf8(
    const uint8_t *utf8_bytes,
    uint32_t utf8_len,
    int64_t *out_new_change_count
) {
    if (out_new_change_count) *out_new_change_count = -1;
    if (!utf8_bytes && utf8_len > 0) return -1;
    @autoreleasepool {
        NSString *text = utf8_len == 0
            ? @""
            : [[NSString alloc] initWithBytes:utf8_bytes length:(NSUInteger)utf8_len encoding:NSUTF8StringEncoding];
        if (!text) return -1;
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        if (!pb) return -1;
        [pb clearContents];
        BOOL ok = [pb setString:text forType:NSPasteboardTypeString];
        if (!ok) return -1;
        if (out_new_change_count) {
            *out_new_change_count = (int64_t)[pb changeCount];
        }
        return 0;
    }
}
