//! macOS multi-display enumeration (`CGGetActiveDisplayList`) and `ScreenCaptureKit`
//! stateful screen capture pushing planar NV12 frames into `BoundedFrameQueue`.

use remotex_capture::{
    BoundedFrameQueue, CaptureConfig, CaptureStatus, CapturedFrame, DisplayDescriptor,
    ScreenCapturer, DEFAULT_FRAME_QUEUE_CAPACITY,
};
#[cfg(target_os = "macos")]
use remotex_capture::{ColorSpace, PixelFormat};
use remotex_core::{CoreError, CoreResult};
use std::time::Duration;

#[cfg(target_os = "macos")]
use crate::ffi::{
    c_buf_to_string, rx_macos_capturer_start, rx_macos_capturer_stop,
    rx_macos_display_reconfig_generation, rx_macos_list_displays, RxMacCapturerHandle,
    RxMacDisplayInfo,
};
#[cfg(target_os = "macos")]
use std::ffi::{c_char, c_void, CStr};

pub fn display_reconfig_generation() -> u64 {
    #[cfg(target_os = "macos")]
    {
        unsafe { rx_macos_display_reconfig_generation() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        0
    }
}

pub fn enumerate_macos_displays() -> CoreResult<Vec<DisplayDescriptor>> {
    #[cfg(target_os = "macos")]
    {
        let mut raw = [RxMacDisplayInfo {
            display_id: 0,
            is_primary: false,
            origin_x: 0,
            origin_y: 0,
            logical_width: 0,
            logical_height: 0,
            physical_width: 0,
            physical_height: 0,
            scale_factor: 1.0,
            name: [0; 128],
        }; 16];
        let mut count: u32 = 0;
        let rc = unsafe { rx_macos_list_displays(raw.as_mut_ptr(), raw.len() as u32, &mut count) };
        if rc != 0 {
            return Err(CoreError::Internal(format!(
                "CGGetActiveDisplayList failed with CGError {rc}"
            )));
        }
        let mut out = Vec::with_capacity(count as usize);
        for info in raw.iter().take(count as usize) {
            out.push(DisplayDescriptor {
                id: info.display_id,
                name: c_buf_to_string(&info.name),
                is_primary: info.is_primary,
                origin_x: info.origin_x,
                origin_y: info.origin_y,
                logical_width: info.logical_width,
                logical_height: info.logical_height,
                physical_width: info.physical_width,
                physical_height: info.physical_height,
                scale_factor: info.scale_factor,
            });
        }
        Ok(out)
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err(CoreError::CapabilityUnavailable(
            "macOS display enumeration is only available on macOS targets".to_string(),
        ))
    }
}

#[cfg(target_os = "macos")]
struct CallbackBox {
    queue: BoundedFrameQueue,
}

#[cfg(target_os = "macos")]
extern "C" fn on_sck_frame(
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
) {
    if user_data.is_null() || nv12_bytes.is_null() || nv12_len == 0 {
        return;
    }
    let ctx = unsafe { &*(user_data as *const CallbackBox) };
    let slice = unsafe { std::slice::from_raw_parts(nv12_bytes, nv12_len as usize) };
    let (pixel_format, color_space) = if stride_uv == 0 {
        (PixelFormat::Bgra8, ColorSpace::Srgb)
    } else {
        (PixelFormat::Nv12, ColorSpace::Bt709)
    };
    let _ = ctx.queue.push_frame(CapturedFrame {
        display_id,
        width,
        height,
        pixel_format,
        color_space,
        stride_y_or_bgra: stride_y as usize,
        stride_uv: stride_uv as usize,
        data: slice.to_vec(),
        timestamp_us,
        sequence,
        rotation_degrees: 0,
        capture_latency_us,
    });
}

#[cfg(target_os = "macos")]
extern "C" fn on_sck_error(user_data: *mut c_void, message: *const c_char) {
    if user_data.is_null() {
        return;
    }
    let ctx = unsafe { &*(user_data as *const CallbackBox) };
    let msg = if message.is_null() {
        "ScreenCaptureKit stream stopped unexpectedly".to_string()
    } else {
        unsafe { CStr::from_ptr(message) }
            .to_string_lossy()
            .into_owned()
    };
    ctx.queue.set_error(msg);
}

pub struct MacOsScreenCapturer {
    queue: BoundedFrameQueue,
    active_display_id: Option<u32>,
    #[cfg(target_os = "macos")]
    handle: *mut RxMacCapturerHandle,
    #[cfg(target_os = "macos")]
    cb_box: Option<Box<CallbackBox>>,
}

unsafe impl Send for MacOsScreenCapturer {}
unsafe impl Sync for MacOsScreenCapturer {}

impl Default for MacOsScreenCapturer {
    fn default() -> Self {
        Self::new(DEFAULT_FRAME_QUEUE_CAPACITY)
    }
}

impl MacOsScreenCapturer {
    pub fn new(queue_capacity: usize) -> Self {
        Self {
            queue: BoundedFrameQueue::new(queue_capacity),
            active_display_id: None,
            #[cfg(target_os = "macos")]
            handle: std::ptr::null_mut(),
            #[cfg(target_os = "macos")]
            cb_box: None,
        }
    }

    pub fn queue(&self) -> BoundedFrameQueue {
        self.queue.clone()
    }
}

impl ScreenCapturer for MacOsScreenCapturer {
    fn list_displays(&self) -> CoreResult<Vec<DisplayDescriptor>> {
        enumerate_macos_displays()
    }

    fn start(&mut self, config: CaptureConfig) -> CoreResult<()> {
        #[cfg(target_os = "macos")]
        {
            self.stop()?;
            if crate::permissions::preflight_screen_recording() != Some(true) {
                return Err(CoreError::PermissionDenied(
                    "macOS Screen Recording (TCC) permission is not granted. Enable RemoteX in System Settings → Privacy & Security → Screen Recording.".to_string(),
                ));
            }
            self.queue.reopen();
            let mut cb_box = Box::new(CallbackBox {
                queue: self.queue.clone(),
            });
            let mut err_buf = [0 as c_char; 512];
            let handle = unsafe {
                rx_macos_capturer_start(
                    config.display_id,
                    config.target_fps,
                    config.include_cursor,
                    on_sck_frame,
                    on_sck_error,
                    (&mut *cb_box as *mut CallbackBox).cast::<c_void>(),
                    err_buf.as_mut_ptr(),
                    err_buf.len() as u32,
                )
            };
            if handle.is_null() {
                let err_msg = c_buf_to_string(&err_buf);
                self.queue.set_error(&err_msg);
                return Err(CoreError::PermissionDenied(format!(
                    "ScreenCaptureKit failed to start: {err_msg}"
                )));
            }
            self.handle = handle;
            self.cb_box = Some(cb_box);
            self.active_display_id = Some(config.display_id);
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = config;
            Err(CoreError::CapabilityUnavailable(
                "ScreenCaptureKit is only available on macOS".to_string(),
            ))
        }
    }

    fn next_frame(&mut self, timeout: Duration) -> CoreResult<Option<CapturedFrame>> {
        self.queue.pop_latest_timeout(timeout)
    }

    fn status(&self) -> CaptureStatus {
        #[cfg(target_os = "macos")]
        let active = !self.handle.is_null();
        #[cfg(not(target_os = "macos"))]
        let active = false;
        self.queue.status(active, self.active_display_id)
    }

    fn stop(&mut self) -> CoreResult<()> {
        self.queue.close();
        #[cfg(target_os = "macos")]
        {
            if !self.handle.is_null() {
                unsafe { rx_macos_capturer_stop(self.handle) };
                self.handle = std::ptr::null_mut();
            }
            self.cb_box = None;
        }
        self.active_display_id = None;
        Ok(())
    }
}

impl Drop for MacOsScreenCapturer {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}
