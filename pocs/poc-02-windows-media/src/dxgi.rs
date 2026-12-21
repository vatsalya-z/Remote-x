//! DXGI Desktop Duplication (`IDXGIOutputDuplication`) PoC module.
//! Enumerates adapters/outputs, preserves negative desktop virtual coordinates,
//! and maps DXGI_ERROR_ACCESS_LOST / MODE_CHANGE recovery events.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct DisplayDescriptor {
    pub adapter_index: u32,
    pub output_index: u32,
    pub adapter_name: String,
    pub device_name: String,
    pub vendor_id: u32,
    pub device_id: u32,
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
    pub is_primary: bool,
}

#[cfg(windows)]
pub mod native {
    use super::DisplayDescriptor;
    use anyhow::{Context, Result};
    use std::time::{Duration, Instant};
    use windows::core::Interface;
    use windows::Win32::Graphics::Direct3D::{
        D3D_DRIVER_TYPE_UNKNOWN, D3D_FEATURE_LEVEL_11_0,
    };
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D,
        D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION,
    };
    use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM;
    use windows::Win32::Graphics::Dxgi::{
        CreateDXGIFactory1, IDXGIAdapter1, IDXGIFactory1, IDXGIOutput1,
        IDXGIOutputDuplication, DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_WAIT_TIMEOUT,
        DXGI_OUTDUPL_FRAME_INFO,
    };

    pub struct DxgiCaptureSession {
        pub device: ID3D11Device,
        pub context: ID3D11DeviceContext,
        pub duplication: IDXGIOutputDuplication,
        pub display: DisplayDescriptor,
    }

    pub fn enumerate_displays() -> Result<Vec<DisplayDescriptor>> {
        let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1()? };
        let mut displays = Vec::new();
        let mut adapter_idx = 0u32;
        while let Ok(adapter) = unsafe { factory.EnumAdapters1(adapter_idx) } {
            let adesc = unsafe { adapter.GetDesc1()? };
            let adapter_name = String::from_utf16_lossy(
                &adesc
                    .Description
                    .iter()
                    .copied()
                    .take_while(|&c| c != 0)
                    .collect::<Vec<_>>(),
            );
            let mut out_idx = 0u32;
            while let Ok(output) = unsafe { adapter.EnumOutputs(out_idx) } {
                let odesc = unsafe { output.GetDesc()? };
                let r = odesc.DesktopCoordinates;
                let device_name = String::from_utf16_lossy(
                    &odesc
                        .DeviceName
                        .iter()
                        .copied()
                        .take_while(|&c| c != 0)
                        .collect::<Vec<_>>(),
                );
                displays.push(DisplayDescriptor {
                    adapter_index: adapter_idx,
                    output_index: out_idx,
                    adapter_name: adapter_name.clone(),
                    device_name,
                    vendor_id: adesc.VendorId,
                    device_id: adesc.DeviceId,
                    left: r.left,
                    top: r.top,
                    width: r.right - r.left,
                    height: r.bottom - r.top,
                    is_primary: r.left == 0 && r.top == 0,
                });
                out_idx += 1;
            }
            adapter_idx += 1;
        }
        Ok(displays)
    }

    pub fn open_duplication(adapter_index: u32, output_index: u32) -> Result<DxgiCaptureSession> {
        let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1()? };
        let adapter: IDXGIAdapter1 = unsafe { factory.EnumAdapters1(adapter_index)? };
        let adesc = unsafe { adapter.GetDesc1()? };

        let mut device = None;
        let mut context = None;
        unsafe {
            D3D11CreateDevice(
                &adapter,
                D3D_DRIVER_TYPE_UNKNOWN,
                None,
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                Some(&[D3D_FEATURE_LEVEL_11_0]),
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )?;
        }
        let device = device.context("D3D11CreateDevice returned null device")?;
        let context = context.context("D3D11CreateDevice returned null context")?;

        let output = unsafe { adapter.EnumOutputs(output_index)? };
        let odesc = unsafe { output.GetDesc()? };
        let output1: IDXGIOutput1 = output.cast()?;
        let duplication = unsafe { output1.DuplicateOutput(&device)? };

        let r = odesc.DesktopCoordinates;
        let display = DisplayDescriptor {
            adapter_index,
            output_index,
            adapter_name: String::from_utf16_lossy(
                &adesc.Description.iter().copied().take_while(|&c| c != 0).collect::<Vec<_>>(),
            ),
            device_name: String::from_utf16_lossy(
                &odesc.DeviceName.iter().copied().take_while(|&c| c != 0).collect::<Vec<_>>(),
            ),
            vendor_id: adesc.VendorId,
            device_id: adesc.DeviceId,
            left: r.left,
            top: r.top,
            width: r.right - r.left,
            height: r.bottom - r.top,
            is_primary: r.left == 0 && r.top == 0,
        };

        let _ = DXGI_FORMAT_B8G8R8A8_UNORM;
        Ok(DxgiCaptureSession {
            device,
            context,
            duplication,
            display,
        })
    }

    pub fn acquire_frames_benchmark(
        session: &DxgiCaptureSession,
        duration: Duration,
    ) -> Result<(u64, u64, u64)> {
        let start = Instant::now();
        let mut acquired = 0u64;
        let mut timeouts = 0u64;
        let mut access_lost = 0u64;

        while start.elapsed() < duration {
            let mut frame_info = DXGI_OUTDUPL_FRAME_INFO::default();
            let mut resource = None;
            let res = unsafe { session.duplication.AcquireNextFrame(16, &mut frame_info, &mut resource) };
            match res {
                Ok(()) => {
                    if let Some(res_obj) = resource {
                        let _tex: ID3D11Texture2D = res_obj.cast()?;
                        acquired += 1;
                    }
                    unsafe {
                        let _ = session.duplication.ReleaseFrame();
                    }
                }
                Err(e) if e.code() == DXGI_ERROR_WAIT_TIMEOUT => {
                    timeouts += 1;
                }
                Err(e) if e.code() == DXGI_ERROR_ACCESS_LOST => {
                    access_lost += 1;
                    break;
                }
                Err(e) => return Err(e.into()),
            }
        }
        Ok((acquired, timeouts, access_lost))
    }
}
