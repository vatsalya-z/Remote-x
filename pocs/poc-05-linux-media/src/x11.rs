//! X11 capture & input probe using pure-Rust `x11rb` (MIT-SHM, XDamage, XTest, XRandR).
//! Kept strictly separate from the Wayland PipeWire/XDG Portal module.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct X11MonitorInfo {
    pub name: String,
    pub x: i16,
    pub y: i16,
    pub width: u16,
    pub height: u16,
    pub primary: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct X11Capabilities {
    pub connected: bool,
    pub mit_shm_available: bool,
    pub xdamage_available: bool,
    pub xtest_available: bool,
    pub xrandr_available: bool,
    pub monitors: Vec<X11MonitorInfo>,
    pub notes: Vec<String>,
}

#[cfg(target_os = "linux")]
pub fn probe_x11() -> X11Capabilities {
    use x11rb::connection::{Connection, RequestConnection};
    use x11rb::protocol::{damage, randr, shm, xtest};

    let Ok((conn, screen_num)) = x11rb::connect(None) else {
        return X11Capabilities {
            connected: false,
            mit_shm_available: false,
            xdamage_available: false,
            xtest_available: false,
            xrandr_available: false,
            monitors: Vec::new(),
            notes: vec!["DISPLAY connection unavailable or running pure headless/Wayland without Xwayland".into()],
        };
    };

    let shm_ok = conn.extension_information(shm::X11_EXTENSION_NAME).ok().flatten().is_some();
    let dmg_ok = conn.extension_information(damage::X11_EXTENSION_NAME).ok().flatten().is_some();
    let xtest_ok = conn.extension_information(xtest::X11_EXTENSION_NAME).ok().flatten().is_some();
    let randr_ok = conn.extension_information(randr::X11_EXTENSION_NAME).ok().flatten().is_some();

    let mut monitors = Vec::new();
    if randr_ok {
        let root = conn.setup().roots[screen_num].root;
        if let Ok(cookie) = randr::get_monitors(&conn, root, true) {
            if let Ok(reply) = cookie.reply() {
                for m in reply.monitors {
                    monitors.push(X11MonitorInfo {
                        name: format!("atom-{}", m.name),
                        x: m.x,
                        y: m.y,
                        width: m.width,
                        height: m.height,
                        primary: m.primary,
                    });
                }
            }
        }
    }

    X11Capabilities {
        connected: true,
        mit_shm_available: shm_ok,
        xdamage_available: dmg_ok,
        xtest_available: xtest_ok,
        xrandr_available: randr_ok,
        monitors,
        notes: vec!["Probed via pure-Rust x11rb".into()],
    }
}

#[cfg(not(target_os = "linux"))]
pub fn probe_x11_blocked() -> X11Capabilities {
    X11Capabilities {
        connected: false,
        mit_shm_available: false,
        xdamage_available: false,
        xtest_available: false,
        xrandr_available: false,
        monitors: Vec::new(),
        notes: vec!["BLOCKED: X11 runtime not available on host OS.".into()],
    }
}
