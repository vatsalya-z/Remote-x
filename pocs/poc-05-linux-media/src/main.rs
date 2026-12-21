mod codecs;
mod wayland;
mod x11;

use serde::Serialize;

#[derive(Serialize)]
struct LinuxPocReport {
    status: &'static str,
    host_os: &'static str,
    wayland: wayland::WaylandCapabilities,
    x11: x11::X11Capabilities,
    codecs: codecs::LinuxCodecProbe,
}

#[cfg(target_os = "linux")]
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let wayland = wayland::probe_wayland().await;
    let x11 = x11::probe_x11();
    let codecs = codecs::probe_codecs();

    let report = LinuxPocReport {
        status: "EXECUTED_ON_LINUX",
        host_os: std::env::consts::OS,
        wayland,
        x11,
        codecs,
    };
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}

#[cfg(not(target_os = "linux"))]
fn main() -> anyhow::Result<()> {
    let report = LinuxPocReport {
        status: "BLOCKED_NON_LINUX_HOST",
        host_os: std::env::consts::OS,
        wayland: wayland::probe_wayland_blocked(),
        x11: x11::probe_x11_blocked(),
        codecs: codecs::probe_codecs_blocked(),
    };
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}
