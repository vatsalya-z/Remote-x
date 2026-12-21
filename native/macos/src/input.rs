//! CoreGraphics `CGEventPost` remote input controller gated by live Accessibility TCC.

use remotex_capture::DisplayTopology;
use remotex_core::{CoreError, CoreResult};
#[cfg(target_os = "macos")]
use remotex_input::MouseButton;
use remotex_input::{
    InputController, InputPermissionStatus, KeyboardEvent, NormalizedPointerEvent, ScrollDelta,
};

#[cfg(target_os = "macos")]
use crate::ffi::{rx_macos_post_key, rx_macos_post_mouse, rx_macos_post_scroll};

/// Maps canonical DOM `KeyboardEvent.code` values to macOS virtual `CGKeyCode` constants.
pub fn dom_code_to_mac_keycode(code: &str) -> Option<u16> {
    Some(match code {
        "KeyA" => 0x00,
        "KeyS" => 0x01,
        "KeyD" => 0x02,
        "KeyF" => 0x03,
        "KeyH" => 0x04,
        "KeyG" => 0x05,
        "KeyZ" => 0x06,
        "KeyX" => 0x07,
        "KeyC" => 0x08,
        "KeyV" => 0x09,
        "KeyB" => 0x0B,
        "KeyQ" => 0x0C,
        "KeyW" => 0x0D,
        "KeyE" => 0x0E,
        "KeyR" => 0x0F,
        "KeyY" => 0x10,
        "KeyT" => 0x11,
        "Digit1" => 0x12,
        "Digit2" => 0x13,
        "Digit3" => 0x14,
        "Digit4" => 0x15,
        "Digit6" => 0x16,
        "Digit5" => 0x17,
        "Equal" => 0x18,
        "Digit9" => 0x19,
        "Digit7" => 0x1A,
        "Minus" => 0x1B,
        "Digit8" => 0x1C,
        "Digit0" => 0x1D,
        "BracketRight" => 0x1E,
        "KeyO" => 0x1F,
        "KeyU" => 0x20,
        "BracketLeft" => 0x21,
        "KeyI" => 0x22,
        "KeyP" => 0x23,
        "Enter" => 0x24,
        "KeyL" => 0x25,
        "KeyJ" => 0x26,
        "Quote" => 0x27,
        "KeyK" => 0x28,
        "Semicolon" => 0x29,
        "Backslash" => 0x2A,
        "Comma" => 0x2B,
        "Slash" => 0x2C,
        "KeyN" => 0x2D,
        "KeyM" => 0x2E,
        "Period" => 0x2F,
        "Tab" => 0x30,
        "Space" => 0x31,
        "Backquote" => 0x32,
        "Backspace" => 0x33,
        "Escape" => 0x35,
        "MetaRight" => 0x36,
        "MetaLeft" => 0x37,
        "ShiftLeft" => 0x38,
        "CapsLock" => 0x39,
        "AltLeft" => 0x3A,
        "ControlLeft" => 0x3B,
        "ShiftRight" => 0x3C,
        "AltRight" => 0x3D,
        "ControlRight" => 0x3E,
        "IntlBackslash" => 0x0A,
        "NumpadDecimal" => 0x41,
        "NumpadMultiply" => 0x43,
        "NumpadAdd" => 0x45,
        "NumpadDivide" => 0x4B,
        "NumpadEnter" => 0x4C,
        "NumpadSubtract" => 0x4E,
        "NumpadEqual" => 0x51,
        "Numpad0" => 0x52,
        "Numpad1" => 0x53,
        "Numpad2" => 0x54,
        "Numpad3" => 0x55,
        "Numpad4" => 0x56,
        "Numpad5" => 0x57,
        "Numpad6" => 0x58,
        "Numpad7" => 0x59,
        "Numpad8" => 0x5B,
        "Numpad9" => 0x5C,
        "F5" => 0x60,
        "F6" => 0x61,
        "F7" => 0x62,
        "F3" => 0x63,
        "F8" => 0x64,
        "F9" => 0x65,
        "F11" => 0x67,
        "F10" => 0x6D,
        "F12" => 0x6F,
        "Insert" => 0x72,
        "Home" => 0x73,
        "PageUp" => 0x74,
        "Delete" => 0x75,
        "F4" => 0x76,
        "End" => 0x77,
        "F2" => 0x78,
        "PageDown" => 0x79,
        "F1" => 0x7A,
        "ArrowLeft" => 0x7B,
        "ArrowRight" => 0x7C,
        "ArrowDown" => 0x7D,
        "ArrowUp" => 0x7E,
        _ => return None,
    })
}

/// Converts `KeyboardEvent` modifier flags to the portable bitmask expected by `rx_macos_post_key`:
/// `1 = Shift`, `2 = Control`, `4 = Option/Alt`, `8 = Command/Meta`.
pub fn keyboard_modifier_mask(event: &KeyboardEvent) -> u32 {
    let mut mask = 0u32;
    if event.shift {
        mask |= 1;
    }
    if event.ctrl {
        mask |= 2;
    }
    if event.alt {
        mask |= 4;
    }
    if event.meta {
        mask |= 8;
    }
    mask
}

use std::sync::{Mutex, OnceLock};

#[cfg(target_os = "macos")]
const MODIFIER_KEYCODES: [u16; 8] = [
    0x37, 0x36, // MetaLeft / MetaRight
    0x38, 0x3C, // ShiftLeft / ShiftRight
    0x3A, 0x3D, // AltLeft / AltRight
    0x3B, 0x3E, // ControlLeft / ControlRight
];

/// Cached display topology keyed by `display_reconfig_generation()` so high-rate
/// pointer moves avoid calling `CGGetActiveDisplayList` + `CGDisplayCopyDisplayMode`
/// on every single mouse event.
fn display_topology_cache() -> &'static Mutex<Option<(u64, DisplayTopology)>> {
    static CACHE: OnceLock<Mutex<Option<(u64, DisplayTopology)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

#[derive(Debug, Default)]
pub struct MacOsInputController;

impl MacOsInputController {
    fn resolve_global_point(display_id: u32, nx: f32, ny: f32) -> CoreResult<(f64, f64)> {
        let gen = crate::capture::display_reconfig_generation();
        if let Ok(guard) = display_topology_cache().lock() {
            if let Some((cached_gen, topo)) = guard.as_ref() {
                if *cached_gen == gen {
                    return topo.map_normalized_to_logical(display_id, nx, ny);
                }
            }
        }
        let displays = crate::capture::enumerate_macos_displays()?;
        let topo = DisplayTopology::from_displays(displays)?;
        let pt = topo.map_normalized_to_logical(display_id, nx, ny)?;
        if let Ok(mut guard) = display_topology_cache().lock() {
            *guard = Some((gen, topo));
        }
        Ok(pt)
    }

    #[cfg(target_os = "macos")]
    fn button_code(button: MouseButton) -> i32 {
        match button {
            MouseButton::Left => 0,
            MouseButton::Right => 1,
            MouseButton::Middle => 2,
            MouseButton::Back => 3,
            MouseButton::Forward => 4,
        }
    }
}

impl InputController for MacOsInputController {
    fn permission_status(&self) -> InputPermissionStatus {
        match crate::permissions::check_accessibility(false) {
            Some(true) => InputPermissionStatus::Granted,
            Some(false) => InputPermissionStatus::RequiredNotGranted,
            None => InputPermissionStatus::Unknown,
        }
    }

    fn inject_pointer(&self, event: NormalizedPointerEvent) -> CoreResult<()> {
        if self.permission_status() != InputPermissionStatus::Granted {
            return Err(CoreError::PermissionDenied(
                "macOS Accessibility TCC permission is not granted.".to_string(),
            ));
        }
        let (gx, gy) = Self::resolve_global_point(event.display_id, event.nx, event.ny)?;
        #[cfg(target_os = "macos")]
        {
            let kind = match event.pressed {
                Some(true) => 1,
                Some(false) => 2,
                None => 0,
            };
            let btn = event.button.map(Self::button_code).unwrap_or(0);
            let rc = unsafe { rx_macos_post_mouse(gx, gy, kind, btn) };
            if rc == -10 {
                return Err(CoreError::PermissionDenied(
                    "macOS Accessibility TCC permission revoked.".to_string(),
                ));
            }
            if rc != 0 {
                return Err(CoreError::Internal(format!(
                    "CGEventPost mouse failed with code {rc}"
                )));
            }
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (gx, gy);
            Err(CoreError::CapabilityUnavailable(
                "CGEventPost is only available on macOS".to_string(),
            ))
        }
    }

    fn inject_scroll(&self, delta: ScrollDelta) -> CoreResult<()> {
        if self.permission_status() != InputPermissionStatus::Granted {
            return Err(CoreError::PermissionDenied(
                "macOS Accessibility TCC permission is not granted.".to_string(),
            ));
        }
        #[cfg(target_os = "macos")]
        {
            let rc = unsafe {
                rx_macos_post_scroll(delta.delta_y.round() as i32, delta.delta_x.round() as i32)
            };
            if rc != 0 {
                return Err(CoreError::Internal(format!(
                    "CGEventPost scroll failed with code {rc}"
                )));
            }
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = delta;
            Err(CoreError::CapabilityUnavailable(
                "CGEventPost is only available on macOS".to_string(),
            ))
        }
    }

    fn inject_keyboard(&self, event: KeyboardEvent) -> CoreResult<()> {
        if self.permission_status() != InputPermissionStatus::Granted {
            return Err(CoreError::PermissionDenied(
                "macOS Accessibility TCC permission is not granted.".to_string(),
            ));
        }
        let mac_keycode = dom_code_to_mac_keycode(&event.code).ok_or_else(|| {
            CoreError::InvalidInput(format!(
                "Unsupported DOM key code '{}' for macOS keymap",
                event.code
            ))
        })?;
        #[cfg(target_os = "macos")]
        {
            let mod_mask = keyboard_modifier_mask(&event);
            let rc = unsafe { rx_macos_post_key(mac_keycode, event.pressed, mod_mask) };
            if rc != 0 {
                return Err(CoreError::Internal(format!(
                    "CGEventPost key failed with code {rc}"
                )));
            }
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = mac_keycode;
            Err(CoreError::CapabilityUnavailable(
                "CGEventPost is only available on macOS".to_string(),
            ))
        }
    }

    fn release_all_modifiers(&self) -> CoreResult<()> {
        if self.permission_status() != InputPermissionStatus::Granted {
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        {
            for kc in MODIFIER_KEYCODES {
                let _ = unsafe { rx_macos_post_key(kc, false, 0) };
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_modifier_flags_to_portable_bitmask() {
        let none = KeyboardEvent {
            code: "KeyA".into(),
            pressed: true,
            ctrl: false,
            alt: false,
            shift: false,
            meta: false,
        };
        assert_eq!(keyboard_modifier_mask(&none), 0);

        let shift_cmd = KeyboardEvent {
            code: "KeyA".into(),
            pressed: true,
            ctrl: false,
            alt: false,
            shift: true,
            meta: true,
        };
        assert_eq!(keyboard_modifier_mask(&shift_cmd), 1 | 8);

        let all = KeyboardEvent {
            code: "KeyZ".into(),
            pressed: true,
            ctrl: true,
            alt: true,
            shift: true,
            meta: true,
        };
        assert_eq!(keyboard_modifier_mask(&all), 1 | 2 | 4 | 8);
    }

    #[test]
    fn maps_function_navigation_and_numpad_dom_codes() {
        assert_eq!(dom_code_to_mac_keycode("F1"), Some(0x7A));
        assert_eq!(dom_code_to_mac_keycode("F12"), Some(0x6F));
        assert_eq!(dom_code_to_mac_keycode("Home"), Some(0x73));
        assert_eq!(dom_code_to_mac_keycode("End"), Some(0x77));
        assert_eq!(dom_code_to_mac_keycode("PageUp"), Some(0x74));
        assert_eq!(dom_code_to_mac_keycode("PageDown"), Some(0x79));
        assert_eq!(dom_code_to_mac_keycode("NumpadEnter"), Some(0x4C));
        assert_eq!(dom_code_to_mac_keycode("Numpad0"), Some(0x52));
        assert_eq!(dom_code_to_mac_keycode("Numpad9"), Some(0x5C));
        assert_eq!(dom_code_to_mac_keycode("IntlBackslash"), Some(0x0A));
        assert_eq!(dom_code_to_mac_keycode("UnknownKey"), None);
    }
}
