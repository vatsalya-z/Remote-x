use remotex_core::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DisplayDescriptor {
    pub id: u32,
    pub name: String,
    pub is_primary: bool,
    pub origin_x: i32,
    pub origin_y: i32,
    pub logical_width: u32,
    pub logical_height: u32,
    pub physical_width: u32,
    pub physical_height: u32,
    pub scale_factor: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PixelFormat {
    /// Semi-planar 4:2:0 YCbCr (Y plane followed by interleaved UV plane).
    Nv12,
    /// Packed 32-bit BGRA (8 bits per channel).
    Bgra8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ColorSpace {
    Bt709,
    Srgb,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CaptureConfig {
    pub display_id: u32,
    pub target_fps: u32,
    pub include_cursor: bool,
}

impl Default for CaptureConfig {
    fn default() -> Self {
        Self {
            display_id: 0,
            target_fps: 30,
            include_cursor: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CaptureFrameMeta {
    pub width: u32,
    pub height: u32,
    pub timestamp_us: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapturedFrame {
    pub display_id: u32,
    pub width: u32,
    pub height: u32,
    pub pixel_format: PixelFormat,
    pub color_space: ColorSpace,
    pub stride_y_or_bgra: usize,
    pub stride_uv: usize,
    pub data: Vec<u8>,
    pub timestamp_us: u64,
    pub sequence: u64,
    pub rotation_degrees: u16,
    pub capture_latency_us: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CaptureStatus {
    pub active: bool,
    pub active_display_id: Option<u32>,
    pub frames_captured: u64,
    pub frames_dropped_backpressure: u64,
    pub queue_depth: usize,
    pub queue_capacity: usize,
    pub last_error: Option<String>,
}

impl Default for CaptureStatus {
    fn default() -> Self {
        Self {
            active: false,
            active_display_id: None,
            frames_captured: 0,
            frames_dropped_backpressure: 0,
            queue_depth: 0,
            queue_capacity: DEFAULT_FRAME_QUEUE_CAPACITY,
            last_error: None,
        }
    }
}

pub const DEFAULT_FRAME_QUEUE_CAPACITY: usize = 3;

#[derive(Debug)]
struct FrameQueueInner {
    frames: VecDeque<CapturedFrame>,
    capacity: usize,
    closed: bool,
    frames_captured: u64,
    frames_dropped_backpressure: u64,
    last_error: Option<String>,
}

/// Thread-safe bounded frame queue with drop-oldest backpressure so capture
/// can never grow memory unboundedly if encoding or transport stalls.
#[derive(Debug, Clone)]
pub struct BoundedFrameQueue {
    inner: Arc<(Mutex<FrameQueueInner>, Condvar)>,
}

impl BoundedFrameQueue {
    pub fn new(capacity: usize) -> Self {
        let bounded_cap = capacity.max(1);
        Self {
            inner: Arc::new((
                Mutex::new(FrameQueueInner {
                    frames: VecDeque::with_capacity(bounded_cap),
                    capacity: bounded_cap,
                    closed: false,
                    frames_captured: 0,
                    frames_dropped_backpressure: 0,
                    last_error: None,
                }),
                Condvar::new(),
            )),
        }
    }

    pub fn push_frame(&self, frame: CapturedFrame) -> bool {
        let (lock, cvar) = &*self.inner;
        let Ok(mut guard) = lock.lock() else {
            return false;
        };
        if guard.closed {
            return false;
        }
        guard.frames_captured = guard.frames_captured.saturating_add(1);
        let mut dropped = false;
        if guard.frames.len() >= guard.capacity {
            let _ = guard.frames.pop_front();
            guard.frames_dropped_backpressure = guard.frames_dropped_backpressure.saturating_add(1);
            dropped = true;
        }
        guard.frames.push_back(frame);
        cvar.notify_one();
        !dropped
    }

    pub fn pop_frame_timeout(&self, timeout: Duration) -> CoreResult<Option<CapturedFrame>> {
        let (lock, cvar) = &*self.inner;
        let mut guard = lock
            .lock()
            .map_err(|_| CoreError::Internal("BoundedFrameQueue lock poisoned".to_string()))?;
        let deadline = Instant::now() + timeout;
        loop {
            if let Some(frame) = guard.frames.pop_front() {
                return Ok(Some(frame));
            }
            if guard.closed {
                return Ok(None);
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Ok(None);
            }
            let (next_guard, wait_res) = cvar
                .wait_timeout(guard, remaining)
                .map_err(|_| CoreError::Internal("BoundedFrameQueue wait poisoned".to_string()))?;
            guard = next_guard;
            if wait_res.timed_out() && guard.frames.is_empty() {
                return Ok(None);
            }
        }
    }

    pub fn pop_latest_timeout(&self, timeout: Duration) -> CoreResult<Option<CapturedFrame>> {
        let (lock, cvar) = &*self.inner;
        let mut guard = lock
            .lock()
            .map_err(|_| CoreError::Internal("BoundedFrameQueue lock poisoned".to_string()))?;
        let deadline = Instant::now() + timeout;
        loop {
            if let Some(latest) = guard.frames.pop_back() {
                let stale = guard.frames.len() as u64;
                if stale > 0 {
                    guard.frames.clear();
                    guard.frames_dropped_backpressure =
                        guard.frames_dropped_backpressure.saturating_add(stale);
                }
                return Ok(Some(latest));
            }
            if guard.closed {
                return Ok(None);
            }
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Ok(None);
            }
            let (next_guard, wait_res) = cvar
                .wait_timeout(guard, remaining)
                .map_err(|_| CoreError::Internal("BoundedFrameQueue wait poisoned".to_string()))?;
            guard = next_guard;
            if wait_res.timed_out() && guard.frames.is_empty() {
                return Ok(None);
            }
        }
    }

    pub fn reopen(&self) {
        let (lock, _) = &*self.inner;
        if let Ok(mut guard) = lock.lock() {
            guard.frames.clear();
            guard.closed = false;
            guard.last_error = None;
        }
    }

    pub fn close(&self) {
        let (lock, cvar) = &*self.inner;
        if let Ok(mut guard) = lock.lock() {
            guard.closed = true;
            cvar.notify_all();
        }
    }

    pub fn set_error(&self, message: impl Into<String>) {
        let (lock, cvar) = &*self.inner;
        if let Ok(mut guard) = lock.lock() {
            guard.last_error = Some(message.into());
            guard.closed = true;
            cvar.notify_all();
        }
    }

    pub fn status(&self, active: bool, active_display_id: Option<u32>) -> CaptureStatus {
        let (lock, _) = &*self.inner;
        if let Ok(guard) = lock.lock() {
            CaptureStatus {
                active,
                active_display_id,
                frames_captured: guard.frames_captured,
                frames_dropped_backpressure: guard.frames_dropped_backpressure,
                queue_depth: guard.frames.len(),
                queue_capacity: guard.capacity,
                last_error: guard.last_error.clone(),
            }
        } else {
            CaptureStatus {
                active: false,
                active_display_id,
                last_error: Some("BoundedFrameQueue lock poisoned".to_string()),
                ..CaptureStatus::default()
            }
        }
    }
}

impl Default for BoundedFrameQueue {
    fn default() -> Self {
        Self::new(DEFAULT_FRAME_QUEUE_CAPACITY)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct VirtualDesktopBounds {
    pub min_x: i32,
    pub min_y: i32,
    pub max_x: i32,
    pub max_y: i32,
    pub width: u32,
    pub height: u32,
}

/// Validated multi-monitor display topology supporting signed negative coordinates,
/// mixed DPI/Retina scaling, and Win32 virtual-desktop normalization (`0..=65535`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DisplayTopology {
    displays: Vec<DisplayDescriptor>,
    bounds: VirtualDesktopBounds,
}

impl DisplayTopology {
    pub fn from_displays(displays: Vec<DisplayDescriptor>) -> CoreResult<Self> {
        if displays.is_empty() {
            return Err(CoreError::InvalidInput(
                "DisplayTopology requires at least one display".to_string(),
            ));
        }

        let mut seen = HashSet::with_capacity(displays.len());
        let mut min_x = i32::MAX;
        let mut min_y = i32::MAX;
        let mut max_x = i32::MIN;
        let mut max_y = i32::MIN;

        for d in &displays {
            if !seen.insert(d.id) {
                return Err(CoreError::InvalidInput(format!(
                    "Duplicate display ID {} in DisplayTopology",
                    d.id
                )));
            }
            if d.logical_width == 0 || d.logical_height == 0 {
                return Err(CoreError::InvalidInput(format!(
                    "Display {} has zero logical dimensions",
                    d.id
                )));
            }
            if !d.scale_factor.is_finite() || d.scale_factor <= 0.0 {
                return Err(CoreError::InvalidInput(format!(
                    "Display {} has invalid scale_factor {}",
                    d.id, d.scale_factor
                )));
            }
            let right = d.origin_x.saturating_add(d.logical_width as i32);
            let bottom = d.origin_y.saturating_add(d.logical_height as i32);
            min_x = min_x.min(d.origin_x);
            min_y = min_y.min(d.origin_y);
            max_x = max_x.max(right);
            max_y = max_y.max(bottom);
        }

        let width = (i64::from(max_x) - i64::from(min_x)).max(1) as u32;
        let height = (i64::from(max_y) - i64::from(min_y)).max(1) as u32;

        Ok(Self {
            displays,
            bounds: VirtualDesktopBounds {
                min_x,
                min_y,
                max_x,
                max_y,
                width,
                height,
            },
        })
    }

    pub fn displays(&self) -> &[DisplayDescriptor] {
        &self.displays
    }

    pub fn virtual_bounds(&self) -> VirtualDesktopBounds {
        self.bounds
    }

    /// Finds the descriptor by `display_id`, resolving `0` to the primary display (or first).
    pub fn find_display(&self, display_id: u32) -> Option<&DisplayDescriptor> {
        if display_id == 0 {
            return self
                .displays
                .iter()
                .find(|d| d.is_primary)
                .or_else(|| self.displays.first());
        }
        self.displays.iter().find(|d| d.id == display_id)
    }

    fn validate_normalized(nx: f32, ny: f32) -> CoreResult<()> {
        if !nx.is_finite()
            || !ny.is_finite()
            || !(0.0..=1.0).contains(&nx)
            || !(0.0..=1.0).contains(&ny)
        {
            return Err(CoreError::InvalidInput(
                "Normalized coordinates must be finite and within [0.0, 1.0]".to_string(),
            ));
        }
        Ok(())
    }

    /// Maps normalized `[0.0, 1.0]` coordinates on `display_id` to signed global logical points.
    pub fn map_normalized_to_logical(
        &self,
        display_id: u32,
        nx: f32,
        ny: f32,
    ) -> CoreResult<(f64, f64)> {
        Self::validate_normalized(nx, ny)?;
        let disp = self.find_display(display_id).ok_or_else(|| {
            CoreError::InvalidInput(format!("Unknown display_id {display_id} in topology"))
        })?;
        let max_dx = f64::from(disp.logical_width.saturating_sub(1));
        let max_dy = f64::from(disp.logical_height.saturating_sub(1));
        let gx = f64::from(disp.origin_x) + f64::from(nx) * max_dx;
        let gy = f64::from(disp.origin_y) + f64::from(ny) * max_dy;
        Ok((gx, gy))
    }

    /// Maps normalized `[0.0, 1.0]` coordinates on `display_id` to display-local physical pixels.
    pub fn map_normalized_to_physical(
        &self,
        display_id: u32,
        nx: f32,
        ny: f32,
    ) -> CoreResult<(i64, i64)> {
        Self::validate_normalized(nx, ny)?;
        let disp = self.find_display(display_id).ok_or_else(|| {
            CoreError::InvalidInput(format!("Unknown display_id {display_id} in topology"))
        })?;
        let phys_w = if disp.physical_width > 0 {
            f64::from(disp.physical_width)
        } else {
            f64::from(disp.logical_width) * disp.scale_factor
        };
        let phys_h = if disp.physical_height > 0 {
            f64::from(disp.physical_height)
        } else {
            f64::from(disp.logical_height) * disp.scale_factor
        };
        let px = (f64::from(nx) * (phys_w - 1.0).max(0.0)).round() as i64;
        let py = (f64::from(ny) * (phys_h - 1.0).max(0.0)).round() as i64;
        Ok((px, py))
    }

    /// Maps normalized `[0.0, 1.0]` coordinates on `display_id` across the full signed
    /// multi-monitor virtual desktop into `[0, 65535]` for Win32 `SendInput`
    /// with `MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK`.
    pub fn map_normalized_to_win32_virtual_desk(
        &self,
        display_id: u32,
        nx: f32,
        ny: f32,
    ) -> CoreResult<(i32, i32)> {
        let (gx, gy) = self.map_normalized_to_logical(display_id, nx, ny)?;
        let span_x = f64::from(self.bounds.width.saturating_sub(1)).max(1.0);
        let span_y = f64::from(self.bounds.height.saturating_sub(1)).max(1.0);
        let rel_x = ((gx - f64::from(self.bounds.min_x)) / span_x).clamp(0.0, 1.0);
        let rel_y = ((gy - f64::from(self.bounds.min_y)) / span_y).clamp(0.0, 1.0);
        Ok((
            (rel_x * 65_535.0).round() as i32,
            (rel_y * 65_535.0).round() as i32,
        ))
    }
}

/// Cross-platform screen capture contract.
pub trait ScreenCapturer: Send + Sync {
    fn list_displays(&self) -> CoreResult<Vec<DisplayDescriptor>>;
    fn start(&mut self, config: CaptureConfig) -> CoreResult<()>;
    fn next_frame(&mut self, timeout: Duration) -> CoreResult<Option<CapturedFrame>>;
    fn status(&self) -> CaptureStatus;
    fn stop(&mut self) -> CoreResult<()>;
}

/// Honest fallback stub returning `CoreError::NotImplemented`.
#[derive(Debug, Default)]
pub struct StubScreenCapturer;

impl ScreenCapturer for StubScreenCapturer {
    fn list_displays(&self) -> CoreResult<Vec<DisplayDescriptor>> {
        Err(CoreError::NotImplemented(
            "Screen capture enumeration is not implemented on this target".to_string(),
        ))
    }

    fn start(&mut self, _config: CaptureConfig) -> CoreResult<()> {
        Err(CoreError::NotImplemented(
            "Screen capture streaming is not implemented on this target".to_string(),
        ))
    }

    fn next_frame(&mut self, _timeout: Duration) -> CoreResult<Option<CapturedFrame>> {
        Err(CoreError::NotImplemented(
            "Screen capture frame delivery is not implemented on this target".to_string(),
        ))
    }

    fn status(&self) -> CaptureStatus {
        CaptureStatus {
            active: false,
            last_error: Some("StubScreenCapturer active".to_string()),
            ..CaptureStatus::default()
        }
    }

    fn stop(&mut self) -> CoreResult<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_frame(seq: u64) -> CapturedFrame {
        CapturedFrame {
            display_id: 1,
            width: 4,
            height: 4,
            pixel_format: PixelFormat::Nv12,
            color_space: ColorSpace::Bt709,
            stride_y_or_bgra: 4,
            stride_uv: 4,
            data: vec![seq as u8; 24],
            timestamp_us: seq * 16_667,
            sequence: seq,
            rotation_degrees: 0,
            capture_latency_us: 250,
        }
    }

    #[test]
    fn stub_capturer_honestly_reports_not_implemented() {
        let mut cap = StubScreenCapturer;
        assert!(matches!(
            cap.list_displays(),
            Err(CoreError::NotImplemented(_))
        ));
        assert!(matches!(
            cap.start(CaptureConfig::default()),
            Err(CoreError::NotImplemented(_))
        ));
        assert!(matches!(
            cap.next_frame(Duration::from_millis(5)),
            Err(CoreError::NotImplemented(_))
        ));
        assert!(cap.stop().is_ok());
    }

    #[test]
    fn bounded_frame_queue_drops_oldest_under_backpressure() {
        let q = BoundedFrameQueue::new(2);
        assert!(q.push_frame(sample_frame(1)));
        assert!(q.push_frame(sample_frame(2)));
        assert!(!q.push_frame(sample_frame(3))); // drops frame 1

        let status = q.status(true, Some(1));
        assert_eq!(status.frames_captured, 3);
        assert_eq!(status.frames_dropped_backpressure, 1);
        assert_eq!(status.queue_depth, 2);

        let f_a = q
            .pop_frame_timeout(Duration::from_millis(10))
            .expect("pop a")
            .expect("some a");
        let f_b = q
            .pop_frame_timeout(Duration::from_millis(10))
            .expect("pop b")
            .expect("some b");
        assert_eq!(f_a.sequence, 2);
        assert_eq!(f_b.sequence, 3);
    }

    #[test]
    fn bounded_frame_queue_pop_latest_drops_stale_frames() {
        let queue = BoundedFrameQueue::new(4);
        let mk = |seq: u64| CapturedFrame {
            display_id: 1,
            width: 2,
            height: 2,
            pixel_format: PixelFormat::Nv12,
            color_space: ColorSpace::Bt709,
            stride_y_or_bgra: 2,
            stride_uv: 2,
            data: vec![0; 6],
            timestamp_us: seq * 16_666,
            sequence: seq,
            rotation_degrees: 0,
            capture_latency_us: 100,
        };
        assert!(queue.push_frame(mk(1)));
        assert!(queue.push_frame(mk(2)));
        let latest = queue
            .pop_latest_timeout(Duration::from_millis(10))
            .expect("pop latest")
            .expect("some latest");
        assert_eq!(latest.sequence, 2);
        assert_eq!(queue.status(true, Some(1)).frames_dropped_backpressure, 1);
        assert!(queue
            .pop_latest_timeout(Duration::from_millis(5))
            .expect("empty")
            .is_none());
    }

    #[test]
    fn display_topology_handles_negative_coordinates_mixed_dpi_and_win32_virtual_desk() {
        let displays = vec![
            DisplayDescriptor {
                id: 1,
                name: "Primary Retina".to_string(),
                is_primary: true,
                origin_x: 0,
                origin_y: 0,
                logical_width: 1440,
                logical_height: 900,
                physical_width: 2880,
                physical_height: 1800,
                scale_factor: 2.0,
            },
            DisplayDescriptor {
                id: 2,
                name: "Left External".to_string(),
                is_primary: false,
                origin_x: -1920,
                origin_y: -240,
                logical_width: 1920,
                logical_height: 1080,
                physical_width: 2400,
                physical_height: 1350,
                scale_factor: 1.25,
            },
        ];
        let topo = DisplayTopology::from_displays(displays).expect("topology");
        let bounds = topo.virtual_bounds();
        assert_eq!(bounds.min_x, -1920);
        assert_eq!(bounds.min_y, -240);
        assert_eq!(bounds.max_x, 1440);
        assert_eq!(bounds.max_y, 900);
        assert_eq!(bounds.width, 3360);
        assert_eq!(bounds.height, 1140);

        let (lx, ly) = topo
            .map_normalized_to_logical(2, 0.0, 0.0)
            .expect("logical");
        assert_eq!((lx, ly), (-1920.0, -240.0));

        let (wx0, wy0) = topo
            .map_normalized_to_win32_virtual_desk(2, 0.0, 0.0)
            .expect("win32 origin");
        assert_eq!((wx0, wy0), (0, 0));

        let (wx1, wy1) = topo
            .map_normalized_to_win32_virtual_desk(0, 1.0, 1.0)
            .expect("win32 max");
        assert_eq!(wx1, 65_535); // (1439 - -1920) / 3359 * 65535
        assert_eq!(wy1, 65_535); // (899 - -240) / 1139 * 65535

        let (px, py) = topo.map_normalized_to_physical(1, 1.0, 1.0).expect("phys");
        assert_eq!((px, py), (2879, 1799));

        assert!(topo.map_normalized_to_logical(1, 1.2, 0.5).is_err());
    }
}
