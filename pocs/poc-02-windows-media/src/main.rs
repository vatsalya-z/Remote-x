mod d3d11_convert;
mod dxgi;
mod mf_encode;
mod wgc;

use serde::Serialize;

#[derive(Serialize)]
struct WindowsPocReport {
    status: &'static str,
    host_os: &'static str,
    wgc: wgc::WgcCapabilitySummary,
    displays: Vec<dxgi::DisplayDescriptor>,
    h264_hw_encoders: Vec<mf_encode::HardwareEncoderInfo>,
    dxgi_acquired_frames: u64,
    dxgi_timeouts: u64,
    dxgi_access_lost: u64,
    notes: Vec<String>,
}

#[cfg(windows)]
fn main() -> anyhow::Result<()> {
    use std::time::Duration;

    let wgc = wgc::probe_wgc_support();
    let displays = dxgi::native::enumerate_displays()?;
    let h264_hw_encoders = mf_encode::native::enumerate_h264_hardware_encoders()?;

    let mut acquired = 0;
    let mut timeouts = 0;
    let mut access_lost = 0;
    let mut notes = Vec::new();

    if !displays.is_empty() {
        let sess = dxgi::native::open_duplication(displays[0].adapter_index, displays[0].output_index)?;
        let _conv = d3d11_convert::native::create_converter(
            &sess.device,
            &sess.context,
            sess.display.width as u32,
            sess.display.height as u32,
        )?;
        let (a, t, l) = dxgi::native::acquire_frames_benchmark(&sess, Duration::from_secs(5))?;
        acquired = a;
        timeouts = t;
        access_lost = l;
        notes.push("D3D11 BGRA->NV12 VideoProcessor created and DXGI duplication sampled for 5s".into());
    } else {
        notes.push("No active DXGI display output found (headless session or session 0)".into());
    }

    let report = WindowsPocReport {
        status: "EXECUTED_ON_WINDOWS",
        host_os: std::env::consts::OS,
        wgc,
        displays,
        h264_hw_encoders,
        dxgi_acquired_frames: acquired,
        dxgi_timeouts: timeouts,
        dxgi_access_lost: access_lost,
        notes,
    };
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}

#[cfg(not(windows))]
fn main() -> anyhow::Result<()> {
    let report = WindowsPocReport {
        status: "BLOCKED_NON_WINDOWS_HOST",
        host_os: std::env::consts::OS,
        wgc: wgc::probe_wgc_support(),
        displays: Vec::new(),
        h264_hw_encoders: Vec::new(),
        dxgi_acquired_frames: 0,
        dxgi_timeouts: 0,
        dxgi_access_lost: 0,
        notes: vec![
            "PoC #2 runtime execution requires real Windows 10/11 hardware or VM with WDDM 2.x GPU driver.".into(),
            "Run `cargo run --release --manifest-path pocs/poc-02-windows-media/Cargo.toml` on Windows.".into(),
        ],
    };
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}
