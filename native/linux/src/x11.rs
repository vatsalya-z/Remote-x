//! X11-specific backend using `x11rb` (`XRandR` multi-monitor enumeration,
//! root image capture into `BoundedFrameQueue`, and `XTest` input injection).
//! Completely isolated from Wayland XDG Desktop Portal / PipeWire APIs.

use remotex_capture::{BoundedFrameQueue, CaptureConfig, DisplayDescriptor};
use remotex_core::{CoreError, CoreResult};
use remotex_input::{InputPermissionStatus, KeyboardEvent, NormalizedPointerEvent, ScrollDelta};

pub fn enumerate_x11_displays() -> CoreResult<Vec<DisplayDescriptor>> {
    #[cfg(target_os = "linux")]
    {
        use x11rb::connection::Connection;
        use x11rb::protocol::randr::ConnectionExt as RandrExt;

        let (conn, screen_num) = x11rb::connect(None)
            .map_err(|e| CoreError::CapabilityUnavailable(format!("X11 connect failed: {e}")))?;
        let screen = &conn.setup().roots[screen_num];
        let monitors = conn
            .randr_get_monitors(screen.root, true)
            .map_err(|e| CoreError::Internal(format!("XRandR get_monitors request failed: {e}")))?
            .reply()
            .map_err(|e| CoreError::Internal(format!("XRandR get_monitors reply failed: {e}")))?;

        let mut displays = Vec::with_capacity(monitors.monitors.len());
        for (idx, m) in monitors.monitors.iter().enumerate() {
            displays.push(DisplayDescriptor {
                id: (idx + 1) as u32,
                name: format!("X11 Monitor {}", idx + 1),
                is_primary: m.primary,
                origin_x: i32::from(m.x),
                origin_y: i32::from(m.y),
                logical_width: u32::from(m.width),
                logical_height: u32::from(m.height),
                physical_width: u32::from(m.width),
                physical_height: u32::from(m.height),
                scale_factor: 1.0,
            });
        }
        Ok(displays)
    }
    #[cfg(not(target_os = "linux"))]
    {
        Err(CoreError::CapabilityUnavailable(
            "X11 XRandR enumeration is only available on Linux X11 sessions".to_string(),
        ))
    }
}

pub fn check_x11_xtest_permission() -> InputPermissionStatus {
    #[cfg(target_os = "linux")]
    {
        use x11rb::connection::RequestConnection;
        match x11rb::connect(None) {
            Ok((conn, _)) => {
                match conn.extension_information(x11rb::protocol::xtest::X11_EXTENSION_NAME) {
                    Ok(Some(_)) => InputPermissionStatus::Granted,
                    _ => InputPermissionStatus::RequiredNotGranted,
                }
            }
            Err(_) => InputPermissionStatus::Unknown,
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        InputPermissionStatus::Unknown
    }
}

#[cfg(target_os = "linux")]
pub fn capture_x11_single_frame(
    config: &CaptureConfig,
    queue: &BoundedFrameQueue,
) -> CoreResult<()> {
    use remotex_capture::{CapturedFrame, ColorSpace, PixelFormat};
    use std::time::{Instant, SystemTime, UNIX_EPOCH};
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{ConnectionExt as XProtoExt, ImageFormat};

    let (conn, screen_num) = x11rb::connect(None)
        .map_err(|e| CoreError::CapabilityUnavailable(format!("X11 connect failed: {e}")))?;
    let screen = &conn.setup().roots[screen_num];
    let t0 = Instant::now();
    let img = conn
        .get_image(
            ImageFormat::Z_PIXMAP,
            screen.root,
            0,
            0,
            screen.width_in_pixels,
            screen.height_in_pixels,
            !0,
        )
        .map_err(|e| CoreError::Internal(format!("X11 get_image request failed: {e}")))?
        .reply()
        .map_err(|e| CoreError::Internal(format!("X11 get_image reply failed: {e}")))?;
    let w = u32::from(screen.width_in_pixels);
    let h = u32::from(screen.height_in_pixels);
    let ts_us = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_micros() as u64)
        .unwrap_or(0);
    queue.push_frame(CapturedFrame {
        display_id: config.display_id,
        width: w,
        height: h,
        pixel_format: PixelFormat::Bgra8,
        color_space: ColorSpace::Srgb,
        stride_y_or_bgra: (w * 4) as usize,
        stride_uv: 0,
        data: img.data,
        timestamp_us: ts_us,
        sequence: 1,
        rotation_degrees: 0,
        capture_latency_us: t0.elapsed().as_micros() as u64,
    });
    Ok(())
}

#[cfg(not(target_os = "linux"))]
pub fn capture_x11_single_frame(
    _config: &CaptureConfig,
    _queue: &BoundedFrameQueue,
) -> CoreResult<()> {
    Err(CoreError::CapabilityUnavailable(
        "X11 capture is only available on Linux".to_string(),
    ))
}

pub fn inject_x11_pointer(event: &NormalizedPointerEvent) -> CoreResult<()> {
    #[cfg(target_os = "linux")]
    {
        use remotex_capture::DisplayTopology;
        use x11rb::connection::Connection;
        use x11rb::protocol::xtest::ConnectionExt as XTestExt;

        let displays = enumerate_x11_displays()?;
        let topo = DisplayTopology::from_displays(displays)?;
        let (gx, gy) = topo.map_normalized_to_logical(event.display_id, event.nx, event.ny)?;
        let (conn, screen_num) = x11rb::connect(None)
            .map_err(|e| CoreError::CapabilityUnavailable(format!("X11 connect failed: {e}")))?;
        let root = conn.setup().roots[screen_num].root;
        conn.xtest_fake_input(
            6, /* MotionNotify */
            0,
            0,
            root,
            gx.round() as i16,
            gy.round() as i16,
            0,
        )
        .map_err(|e| CoreError::Internal(format!("XTest motion failed: {e}")))?;
        if let (Some(btn), Some(pressed)) = (event.button, event.pressed) {
            let detail = match btn {
                remotex_input::MouseButton::Left => 1,
                remotex_input::MouseButton::Middle => 2,
                remotex_input::MouseButton::Right => 3,
                remotex_input::MouseButton::Back => 8,
                remotex_input::MouseButton::Forward => 9,
            };
            let ev_type = if pressed {
                4 /* ButtonPress */
            } else {
                5 /* ButtonRelease */
            };
            conn.xtest_fake_input(ev_type, detail, 0, root, 0, 0, 0)
                .map_err(|e| CoreError::Internal(format!("XTest button failed: {e}")))?;
        }
        conn.flush()
            .map_err(|e| CoreError::Internal(format!("X11 flush failed: {e}")))?;
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = event;
        Err(CoreError::CapabilityUnavailable(
            "X11 XTest injection is only available on Linux".to_string(),
        ))
    }
}

pub fn inject_x11_scroll(delta: &ScrollDelta) -> CoreResult<()> {
    #[cfg(target_os = "linux")]
    {
        let _ = delta;
        Err(CoreError::NotImplemented(
            "X11 scroll wheel pulses await live X11 desktop validation".to_string(),
        ))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = delta;
        Err(CoreError::CapabilityUnavailable(
            "X11 XTest scroll is only available on Linux".to_string(),
        ))
    }
}

pub fn inject_x11_keyboard(event: &KeyboardEvent) -> CoreResult<()> {
    #[cfg(target_os = "linux")]
    {
        let _ = event;
        Err(CoreError::NotImplemented(
            "X11 XKB keycode mapping awaits live X11 desktop validation".to_string(),
        ))
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = event;
        Err(CoreError::CapabilityUnavailable(
            "X11 XTest keyboard is only available on Linux".to_string(),
        ))
    }
}
