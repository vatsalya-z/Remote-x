//! Linux `ScreenCapturer` dispatching cleanly between Wayland (XDG Portal + PipeWire)
//! and X11 (`x11rb` + `XRandR`).

use remotex_capture::{
    BoundedFrameQueue, CaptureConfig, CaptureStatus, CapturedFrame, DisplayDescriptor,
    ScreenCapturer, DEFAULT_FRAME_QUEUE_CAPACITY,
};
use remotex_common::DisplayServerKind;
use remotex_core::{CoreError, CoreResult};
use std::time::Duration;

pub struct LinuxScreenCapturer {
    display_server: DisplayServerKind,
    queue: BoundedFrameQueue,
    active_display_id: Option<u32>,
}

impl Default for LinuxScreenCapturer {
    fn default() -> Self {
        Self::new(DEFAULT_FRAME_QUEUE_CAPACITY)
    }
}

impl LinuxScreenCapturer {
    pub fn new(queue_capacity: usize) -> Self {
        Self {
            display_server: crate::LinuxPlatformAdapter::detect_display_server_from_env(),
            queue: BoundedFrameQueue::new(queue_capacity),
            active_display_id: None,
        }
    }
}

impl ScreenCapturer for LinuxScreenCapturer {
    fn list_displays(&self) -> CoreResult<Vec<DisplayDescriptor>> {
        match self.display_server {
            DisplayServerKind::LinuxWayland => crate::wayland::list_wayland_displays_note(),
            DisplayServerKind::LinuxX11 => crate::x11::enumerate_x11_displays(),
            _ => Err(CoreError::CapabilityUnavailable(
                "No Linux Wayland or X11 display server detected in environment.".to_string(),
            )),
        }
    }

    fn start(&mut self, config: CaptureConfig) -> CoreResult<()> {
        match self.display_server {
            DisplayServerKind::LinuxWayland => Err(CoreError::PermissionDenied(
                "Wayland capture requires interactive async XDG Desktop Portal approval (open_wayland_screencast_session)."
                    .to_string(),
            )),
            DisplayServerKind::LinuxX11 => {
                self.queue.reopen();
                crate::x11::capture_x11_single_frame(&config, &self.queue)?;
                self.active_display_id = Some(config.display_id);
                Ok(())
            }
            _ => Err(CoreError::CapabilityUnavailable(
                "No Linux Wayland or X11 display server detected.".to_string(),
            )),
        }
    }

    fn next_frame(&mut self, timeout: Duration) -> CoreResult<Option<CapturedFrame>> {
        self.queue.pop_frame_timeout(timeout)
    }

    fn status(&self) -> CaptureStatus {
        self.queue
            .status(self.active_display_id.is_some(), self.active_display_id)
    }

    fn stop(&mut self) -> CoreResult<()> {
        self.queue.close();
        self.active_display_id = None;
        Ok(())
    }
}
