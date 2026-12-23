//! Windows DXGI Desktop Duplication (`IDXGIOutputDuplication`) capture with
//! signed multi-monitor coordinates, `GetDpiForMonitor` scaling, staging readback
//! into `BoundedFrameQueue`, and `DXGI_ERROR_ACCESS_LOST` recovery.

use remotex_capture::{
    BoundedFrameQueue, CaptureConfig, CaptureStatus, CapturedFrame, DisplayDescriptor,
    ScreenCapturer, DEFAULT_FRAME_QUEUE_CAPACITY,
};
use remotex_core::{CoreError, CoreResult};
use std::time::Duration;

pub fn enumerate_windows_displays() -> CoreResult<Vec<DisplayDescriptor>> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Graphics::Dxgi::{
            CreateDXGIFactory1, IDXGIFactory1, DXGI_ERROR_NOT_FOUND,
        };
        use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};

        let _ = crate::permissions::ensure_per_monitor_v2_dpi();
        let factory: IDXGIFactory1 = unsafe {
            CreateDXGIFactory1()
                .map_err(|e| CoreError::Internal(format!("CreateDXGIFactory1 failed: {e}")))?
        };
        let mut displays = Vec::new();
        let mut adapter_idx = 0u32;
        let mut global_id = 1u32;

        loop {
            let adapter = match unsafe { factory.EnumAdapters1(adapter_idx) } {
                Ok(a) => a,
                Err(e) if e.code() == DXGI_ERROR_NOT_FOUND => break,
                Err(e) => {
                    return Err(CoreError::Internal(format!("EnumAdapters1 failed: {e}")));
                }
            };
            adapter_idx += 1;

            let mut out_idx = 0u32;
            loop {
                let output = match unsafe { adapter.EnumOutputs(out_idx) } {
                    Ok(o) => o,
                    Err(e) if e.code() == DXGI_ERROR_NOT_FOUND => break,
                    Err(_) => break,
                };
                out_idx += 1;

                if let Ok(desc) = unsafe { output.GetDesc() } {
                    let rect = desc.DesktopCoordinates;
                    let pw = (rect.right - rect.left).max(0) as u32;
                    let ph = (rect.bottom - rect.top).max(0) as u32;
                    let mut dpi_x = 96u32;
                    let mut dpi_y = 96u32;
                    let _ = unsafe {
                        GetDpiForMonitor(desc.Monitor, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y)
                    };
                    let scale = (dpi_x as f64 / 96.0).max(1.0);
                    let name = String::from_utf16_lossy(
                        &desc.DeviceName[..desc
                            .DeviceName
                            .iter()
                            .position(|&c| c == 0)
                            .unwrap_or(desc.DeviceName.len())],
                    );
                    displays.push(DisplayDescriptor {
                        id: global_id,
                        name,
                        is_primary: rect.left == 0 && rect.top == 0,
                        origin_x: rect.left,
                        origin_y: rect.top,
                        logical_width: (pw as f64 / scale).round().max(1.0) as u32,
                        logical_height: (ph as f64 / scale).round().max(1.0) as u32,
                        physical_width: pw,
                        physical_height: ph,
                        scale_factor: scale,
                    });
                    global_id += 1;
                }
            }
        }
        Ok(displays)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err(CoreError::CapabilityUnavailable(
            "DXGI display enumeration is only available on Windows 10/11".to_string(),
        ))
    }
}

pub struct WindowsScreenCapturer {
    queue: BoundedFrameQueue,
    active_display_id: Option<u32>,
    #[cfg(target_os = "windows")]
    stop_flag: std::sync::Arc<std::sync::atomic::AtomicBool>,
    #[cfg(target_os = "windows")]
    worker: Option<std::thread::JoinHandle<()>>,
}

impl Default for WindowsScreenCapturer {
    fn default() -> Self {
        Self::new(DEFAULT_FRAME_QUEUE_CAPACITY)
    }
}

impl WindowsScreenCapturer {
    pub fn new(queue_capacity: usize) -> Self {
        Self {
            queue: BoundedFrameQueue::new(queue_capacity),
            active_display_id: None,
            #[cfg(target_os = "windows")]
            stop_flag: std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)),
            #[cfg(target_os = "windows")]
            worker: None,
        }
    }
}

impl ScreenCapturer for WindowsScreenCapturer {
    fn list_displays(&self) -> CoreResult<Vec<DisplayDescriptor>> {
        enumerate_windows_displays()
    }

    fn start(&mut self, config: CaptureConfig) -> CoreResult<()> {
        #[cfg(target_os = "windows")]
        {
            use remotex_capture::{ColorSpace, PixelFormat};
            use std::sync::atomic::{AtomicBool, Ordering};
            use std::sync::Arc;
            use std::time::{Instant, SystemTime, UNIX_EPOCH};
            use windows::core::Interface;
            use windows::Win32::Graphics::Direct3D::{
                D3D_DRIVER_TYPE_UNKNOWN, D3D_FEATURE_LEVEL_11_0,
            };
            use windows::Win32::Graphics::Direct3D11::{
                D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D,
                D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE,
                D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
            };
            use windows::Win32::Graphics::Dxgi::{
                CreateDXGIFactory1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication,
                DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO,
            };

            self.stop()?;
            let _ = crate::permissions::ensure_per_monitor_v2_dpi();
            self.queue.reopen();
            let queue = self.queue.clone();
            let stop_flag = Arc::new(AtomicBool::new(false));
            self.stop_flag = stop_flag.clone();
            let target_id = config.display_id;
            let frame_interval = Duration::from_millis((1000 / config.target_fps.max(1)) as u64);

            let handle = std::thread::spawn(move || {
                let Ok(factory): Result<IDXGIFactory1, _> = (unsafe { CreateDXGIFactory1() })
                else {
                    queue.set_error("CreateDXGIFactory1 failed");
                    return;
                };
                let Ok(adapter) = (unsafe { factory.EnumAdapters1(0) }) else {
                    queue.set_error("No DXGI adapter 0 available");
                    return;
                };
                let out_idx = if target_id > 0 {
                    target_id.saturating_sub(1)
                } else {
                    0
                };
                let Ok(output) = (unsafe { adapter.EnumOutputs(out_idx) }) else {
                    queue.set_error("Requested DXGI output index not found");
                    return;
                };
                let Ok(output1): Result<IDXGIOutput1, _> = output.cast() else {
                    queue.set_error("IDXGIOutput1 interface unavailable");
                    return;
                };

                let mut device: Option<ID3D11Device> = None;
                let mut context: Option<ID3D11DeviceContext> = None;
                let levels = [D3D_FEATURE_LEVEL_11_0];
                if unsafe {
                    D3D11CreateDevice(
                        &adapter,
                        D3D_DRIVER_TYPE_UNKNOWN,
                        windows::Win32::Foundation::HMODULE::default(),
                        D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                        Some(&levels),
                        D3D11_SDK_VERSION,
                        Some(&mut device),
                        None,
                        Some(&mut context),
                    )
                }
                .is_err()
                {
                    queue.set_error("D3D11CreateDevice failed");
                    return;
                }
                let (Some(device), Some(context)) = (device, context) else {
                    queue.set_error("D3D11 device/context missing");
                    return;
                };

                let mut dupl: Option<IDXGIOutputDuplication> =
                    unsafe { output1.DuplicateOutput(&device).ok() };
                let mut staging: Option<ID3D11Texture2D> = None;
                let mut seq = 0u64;

                while !stop_flag.load(Ordering::Relaxed) {
                    if dupl.is_none() {
                        std::thread::sleep(Duration::from_millis(100));
                        dupl = unsafe { output1.DuplicateOutput(&device).ok() };
                        continue;
                    }
                    let Some(active_dupl) = dupl.as_ref() else {
                        continue;
                    };
                    let start = Instant::now();
                    let mut frame_info = DXGI_OUTDUPL_FRAME_INFO::default();
                    let mut resource = None;
                    let hr =
                        unsafe { active_dupl.AcquireNextFrame(16, &mut frame_info, &mut resource) };
                    if let Err(e) = hr {
                        if e.code() == DXGI_ERROR_ACCESS_LOST {
                            dupl = None;
                            staging = None;
                            continue;
                        }
                        if e.code() == DXGI_ERROR_WAIT_TIMEOUT {
                            continue;
                        }
                        queue.set_error(format!("AcquireNextFrame error: {e}"));
                        break;
                    }
                    if seq > 0
                        && frame_info.LastPresentTime == 0
                        && frame_info.LastMouseUpdateTime == 0
                    {
                        let _ = unsafe { active_dupl.ReleaseFrame() };
                        std::thread::sleep(Duration::from_millis(5));
                        continue;
                    }
                    if let Some(res) = resource {
                        if let Ok(tex) = res.cast::<ID3D11Texture2D>() {
                            let mut desc = D3D11_TEXTURE2D_DESC::default();
                            unsafe { tex.GetDesc(&mut desc) };
                            if staging.is_none() {
                                let mut sdesc = desc;
                                sdesc.Usage = D3D11_USAGE_STAGING;
                                sdesc.BindFlags = 0;
                                sdesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
                                sdesc.MiscFlags = 0;
                                let mut st = None;
                                if unsafe { device.CreateTexture2D(&sdesc, None, Some(&mut st)) }
                                    .is_ok()
                                {
                                    staging = st;
                                }
                            }
                            if let Some(st) = staging.as_ref() {
                                unsafe { context.CopyResource(st, &tex) };
                                let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
                                if unsafe {
                                    context.Map(st, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                                }
                                .is_ok()
                                {
                                    let w = desc.Width;
                                    let h = desc.Height;
                                    let row_bytes = (w * 4) as usize;
                                    let mut data = vec![0u8; row_bytes * h as usize];
                                    let src_base = mapped.pData as *const u8;
                                    let src_pitch = mapped.RowPitch as usize;
                                    if src_pitch == row_bytes {
                                        unsafe {
                                            std::ptr::copy_nonoverlapping(
                                                src_base,
                                                data.as_mut_ptr(),
                                                row_bytes * h as usize,
                                            );
                                        }
                                    } else {
                                        for r in 0..h as usize {
                                            unsafe {
                                                std::ptr::copy_nonoverlapping(
                                                    src_base.add(r * src_pitch),
                                                    data.as_mut_ptr().add(r * row_bytes),
                                                    row_bytes,
                                                );
                                            }
                                        }
                                    }
                                    unsafe { context.Unmap(st, 0) };
                                    let ts_us = SystemTime::now()
                                        .duration_since(UNIX_EPOCH)
                                        .map(|d| d.as_micros() as u64)
                                        .unwrap_or(0);
                                    seq += 1;
                                    queue.push_frame(CapturedFrame {
                                        display_id: target_id,
                                        width: w,
                                        height: h,
                                        pixel_format: PixelFormat::Bgra8,
                                        color_space: ColorSpace::Srgb,
                                        stride_y_or_bgra: row_bytes,
                                        stride_uv: 0,
                                        data,
                                        timestamp_us: ts_us,
                                        sequence: seq,
                                        rotation_degrees: 0,
                                        capture_latency_us: start.elapsed().as_micros() as u64,
                                    });
                                }
                            }
                        }
                    }
                    let _ = unsafe { active_dupl.ReleaseFrame() };
                    let elapsed = start.elapsed();
                    if elapsed < frame_interval {
                        std::thread::sleep(frame_interval - elapsed);
                    }
                }
            });

            self.worker = Some(handle);
            self.active_display_id = Some(config.display_id);
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = config;
            Err(CoreError::CapabilityUnavailable(
                "DXGI Desktop Duplication capture is only available on Windows 10/11".to_string(),
            ))
        }
    }

    fn next_frame(&mut self, timeout: Duration) -> CoreResult<Option<CapturedFrame>> {
        self.queue.pop_latest_timeout(timeout)
    }

    fn status(&self) -> CaptureStatus {
        self.queue
            .status(self.active_display_id.is_some(), self.active_display_id)
    }

    fn stop(&mut self) -> CoreResult<()> {
        self.queue.close();
        #[cfg(target_os = "windows")]
        {
            self.stop_flag
                .store(true, std::sync::atomic::Ordering::Relaxed);
            if let Some(worker) = self.worker.take() {
                let _ = worker.join();
            }
        }
        self.active_display_id = None;
        Ok(())
    }
}

impl Drop for WindowsScreenCapturer {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}
