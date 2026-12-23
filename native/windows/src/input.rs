//! Win32 `SendInput` remote input controller using `MOUSEEVENTF_VIRTUALDESK`
//! and hardware scancodes (`KEYEVENTF_SCANCODE`), respecting UIPI/Secure Desktop.

use remotex_capture::DisplayTopology;
use remotex_core::{CoreError, CoreResult};
use remotex_input::{
    InputController, InputPermissionStatus, KeyboardEvent, MouseButton, NormalizedPointerEvent,
    ScrollDelta,
};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const TOPOLOGY_CACHE_TTL: Duration = Duration::from_secs(3);
const DESKTOP_ACCESS_CACHE_TTL: Duration = Duration::from_secs(1);

fn topology_cache() -> &'static Mutex<Option<(Instant, DisplayTopology)>> {
    static CACHE: OnceLock<Mutex<Option<(Instant, DisplayTopology)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn desktop_access_cache() -> &'static Mutex<Option<(Instant, bool)>> {
    static CACHE: OnceLock<Mutex<Option<(Instant, bool)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

#[cfg(target_os = "windows")]
fn invalidate_desktop_access_cache() {
    if let Ok(mut guard) = desktop_access_cache().lock() {
        *guard = None;
    }
}

/// Maps canonical DOM `KeyboardEvent.code` values to Set-1 PC keyboard scancodes.
pub fn dom_code_to_win_scancode(code: &str) -> Option<(u16, bool)> {
    Some(match code {
        "Escape" => (0x01, false),
        "Digit1" => (0x02, false),
        "Digit2" => (0x03, false),
        "Digit3" => (0x04, false),
        "Digit4" => (0x05, false),
        "Digit5" => (0x06, false),
        "Digit6" => (0x07, false),
        "Digit7" => (0x08, false),
        "Digit8" => (0x09, false),
        "Digit9" => (0x0A, false),
        "Digit0" => (0x0B, false),
        "Minus" => (0x0C, false),
        "Equal" => (0x0D, false),
        "Backspace" => (0x0E, false),
        "Tab" => (0x0F, false),
        "KeyQ" => (0x10, false),
        "KeyW" => (0x11, false),
        "KeyE" => (0x12, false),
        "KeyR" => (0x13, false),
        "KeyT" => (0x14, false),
        "KeyY" => (0x15, false),
        "KeyU" => (0x16, false),
        "KeyI" => (0x17, false),
        "KeyO" => (0x18, false),
        "KeyP" => (0x19, false),
        "Enter" => (0x1C, false),
        "ControlLeft" => (0x1D, false),
        "KeyA" => (0x1E, false),
        "KeyS" => (0x1F, false),
        "KeyD" => (0x20, false),
        "KeyF" => (0x21, false),
        "KeyG" => (0x22, false),
        "KeyH" => (0x23, false),
        "KeyJ" => (0x24, false),
        "KeyK" => (0x25, false),
        "KeyL" => (0x26, false),
        "ShiftLeft" => (0x2A, false),
        "KeyZ" => (0x2C, false),
        "KeyX" => (0x2D, false),
        "KeyC" => (0x2E, false),
        "KeyV" => (0x2F, false),
        "KeyB" => (0x30, false),
        "KeyN" => (0x31, false),
        "KeyM" => (0x32, false),
        "ShiftRight" => (0x36, false),
        "AltLeft" => (0x38, false),
        "Space" => (0x39, false),
        "ControlRight" => (0x1D, true),
        "AltRight" => (0x38, true),
        "ArrowUp" => (0x48, true),
        "ArrowLeft" => (0x4B, true),
        "ArrowRight" => (0x4D, true),
        "ArrowDown" => (0x50, true),
        "Delete" => (0x53, true),
        "MetaLeft" => (0x5B, true),
        "MetaRight" => (0x5C, true),
        _ => return None,
    })
}

#[derive(Debug, Default)]
pub struct WindowsInputController;

impl WindowsInputController {
    fn is_input_desktop_granted_cached() -> bool {
        let now = Instant::now();
        if let Ok(guard) = desktop_access_cache().lock() {
            if let Some((checked_at, allowed)) = *guard {
                if now.duration_since(checked_at) < DESKTOP_ACCESS_CACHE_TTL {
                    return allowed;
                }
            }
        }
        let allowed = crate::permissions::is_input_desktop_accessible() == Some(true);
        if let Ok(mut guard) = desktop_access_cache().lock() {
            *guard = Some((now, allowed));
        }
        allowed
    }

    fn map_virtual_desk(display_id: u32, nx: f32, ny: f32) -> CoreResult<(i32, i32)> {
        let now = Instant::now();
        if let Ok(guard) = topology_cache().lock() {
            if let Some((cached_at, topo)) = guard.as_ref() {
                if now.duration_since(*cached_at) < TOPOLOGY_CACHE_TTL {
                    return topo.map_normalized_to_win32_virtual_desk(display_id, nx, ny);
                }
            }
        }
        let displays = crate::capture::enumerate_windows_displays()?;
        let topo = DisplayTopology::from_displays(displays)?;
        let pt = topo.map_normalized_to_win32_virtual_desk(display_id, nx, ny)?;
        if let Ok(mut guard) = topology_cache().lock() {
            *guard = Some((now, topo));
        }
        Ok(pt)
    }
}

impl InputController for WindowsInputController {
    fn permission_status(&self) -> InputPermissionStatus {
        match crate::permissions::is_input_desktop_accessible() {
            Some(true) => InputPermissionStatus::Granted,
            Some(false) => InputPermissionStatus::RequiredNotGranted,
            None => InputPermissionStatus::Unknown,
        }
    }

    fn inject_pointer(&self, event: NormalizedPointerEvent) -> CoreResult<()> {
        if !Self::is_input_desktop_granted_cached() {
            return Err(CoreError::PermissionDenied(
                "Windows input desktop unavailable (UAC/Secure Desktop or non-Windows host)."
                    .to_string(),
            ));
        }
        let (dx, dy) = Self::map_virtual_desk(event.display_id, event.nx, event.ny)?;
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::UI::Input::KeyboardAndMouse::{
                SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_LEFTDOWN,
                MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE,
                MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEINPUT,
            };

            let mut flags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | MOUSEEVENTF_MOVE;
            if let (Some(btn), Some(pressed)) = (event.button, event.pressed) {
                flags |= match (btn, pressed) {
                    (MouseButton::Left, true) => MOUSEEVENTF_LEFTDOWN,
                    (MouseButton::Left, false) => MOUSEEVENTF_LEFTUP,
                    (MouseButton::Right, true) => MOUSEEVENTF_RIGHTDOWN,
                    (MouseButton::Right, false) => MOUSEEVENTF_RIGHTUP,
                    (MouseButton::Middle, true) => MOUSEEVENTF_MIDDLEDOWN,
                    (MouseButton::Middle, false) => MOUSEEVENTF_MIDDLEUP,
                    _ => MOUSEEVENTF_MOVE,
                };
            }
            let input = INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 {
                    mi: MOUSEINPUT {
                        dx,
                        dy,
                        dwFlags: flags,
                        ..Default::default()
                    },
                },
            };
            let sent = unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) };
            if sent == 0 {
                invalidate_desktop_access_cache();
                return Err(CoreError::PermissionDenied(
                    "SendInput blocked by Windows UIPI or Secure Desktop.".to_string(),
                ));
            }
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (dx, dy, MouseButton::Left);
            Err(CoreError::CapabilityUnavailable(
                "SendInput is only available on Windows 10/11".to_string(),
            ))
        }
    }

    fn inject_scroll(&self, delta: ScrollDelta) -> CoreResult<()> {
        if !Self::is_input_desktop_granted_cached() {
            return Err(CoreError::PermissionDenied(
                "Windows input desktop unavailable.".to_string(),
            ));
        }
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::UI::Input::KeyboardAndMouse::{
                SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_HWHEEL, MOUSEEVENTF_WHEEL,
                MOUSEINPUT,
            };

            let mut inputs = Vec::with_capacity(2);
            if delta.delta_y.abs() > 0.01 {
                inputs.push(INPUT {
                    r#type: INPUT_MOUSE,
                    Anonymous: INPUT_0 {
                        mi: MOUSEINPUT {
                            mouseData: delta.delta_y.round() as i32 as u32,
                            dwFlags: MOUSEEVENTF_WHEEL,
                            ..Default::default()
                        },
                    },
                });
            }
            if delta.delta_x.abs() > 0.01 {
                inputs.push(INPUT {
                    r#type: INPUT_MOUSE,
                    Anonymous: INPUT_0 {
                        mi: MOUSEINPUT {
                            mouseData: delta.delta_x.round() as i32 as u32,
                            dwFlags: MOUSEEVENTF_HWHEEL,
                            ..Default::default()
                        },
                    },
                });
            }
            if !inputs.is_empty() {
                unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
            }
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = delta;
            Err(CoreError::CapabilityUnavailable(
                "SendInput is only available on Windows 10/11".to_string(),
            ))
        }
    }

    fn inject_keyboard(&self, event: KeyboardEvent) -> CoreResult<()> {
        if !Self::is_input_desktop_granted_cached() {
            return Err(CoreError::PermissionDenied(
                "Windows input desktop unavailable.".to_string(),
            ));
        }
        let (scancode, extended) = dom_code_to_win_scancode(&event.code).ok_or_else(|| {
            CoreError::InvalidInput(format!("Unsupported DOM key code '{}'", event.code))
        })?;
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::UI::Input::KeyboardAndMouse::{
                SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY,
                KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE,
            };

            let mut flags = KEYEVENTF_SCANCODE;
            if extended {
                flags |= KEYEVENTF_EXTENDEDKEY;
            }
            if !event.pressed {
                flags |= KEYEVENTF_KEYUP;
            }
            let input = INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wScan: scancode,
                        dwFlags: flags,
                        ..Default::default()
                    },
                },
            };
            let sent = unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) };
            if sent == 0 {
                invalidate_desktop_access_cache();
                return Err(CoreError::PermissionDenied(
                    "SendInput keyboard injection blocked by UIPI.".to_string(),
                ));
            }
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (scancode, extended);
            Err(CoreError::CapabilityUnavailable(
                "SendInput is only available on Windows 10/11".to_string(),
            ))
        }
    }

    fn release_all_modifiers(&self) -> CoreResult<()> {
        if self.permission_status() != InputPermissionStatus::Granted {
            return Ok(());
        }
        for code in [
            "ControlLeft",
            "ControlRight",
            "ShiftLeft",
            "ShiftRight",
            "AltLeft",
            "AltRight",
            "MetaLeft",
            "MetaRight",
        ] {
            let _ = self.inject_keyboard(KeyboardEvent {
                code: code.to_string(),
                pressed: false,
                ctrl: false,
                alt: false,
                shift: false,
                meta: false,
            });
        }
        Ok(())
    }
}
