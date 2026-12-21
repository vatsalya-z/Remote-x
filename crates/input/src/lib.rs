use remotex_common::OsKind;
use remotex_core::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InputPermissionStatus {
    Granted,
    RequiredNotGranted,
    NotApplicable,
    #[default]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
    Back,
    Forward,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NormalizedPointerEvent {
    pub display_id: u32,
    /// Normalized horizontal coordinate in `[0.0, 1.0]`.
    pub nx: f32,
    /// Normalized vertical coordinate in `[0.0, 1.0]`.
    pub ny: f32,
    pub button: Option<MouseButton>,
    pub pressed: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScrollDelta {
    pub display_id: u32,
    pub delta_x: f32,
    pub delta_y: f32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeyboardEvent {
    /// Physical USB HID usage code or canonical DOM key code (e.g. `KeyC`, `ShiftLeft`).
    pub code: String,
    pub pressed: bool,
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub meta: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RemoteInputEvent {
    Pointer(NormalizedPointerEvent),
    Scroll(ScrollDelta),
    Keyboard(KeyboardEvent),
}

/// Optional cross-OS primary shortcut translation policy (`Cmd` on macOS <-> `Ctrl` on Win/Linux).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ShortcutPlatformPolicy {
    #[default]
    KeepPhysicalModifiers,
    TranslatePrimaryShortcut {
        viewer_os: OsKind,
        host_os: OsKind,
    },
}

impl ShortcutPlatformPolicy {
    pub fn apply(&self, mut ev: KeyboardEvent) -> KeyboardEvent {
        match *self {
            Self::KeepPhysicalModifiers => ev,
            Self::TranslatePrimaryShortcut { viewer_os, host_os } => {
                let viewer_is_mac = viewer_os == OsKind::Macos;
                let host_is_mac = host_os == OsKind::Macos;
                if viewer_is_mac != host_is_mac && (ev.meta || ev.ctrl) {
                    std::mem::swap(&mut ev.meta, &mut ev.ctrl);
                    if ev.code == "MetaLeft" {
                        ev.code = "ControlLeft".to_string();
                    } else if ev.code == "MetaRight" {
                        ev.code = "ControlRight".to_string();
                    } else if ev.code == "ControlLeft" {
                        ev.code = "MetaLeft".to_string();
                    } else if ev.code == "ControlRight" {
                        ev.code = "MetaRight".to_string();
                    }
                }
                ev
            }
        }
    }
}

/// Authorized input control abstraction. Requires explicit host approval and OS permissions.
pub trait InputController: Send + Sync {
    fn permission_status(&self) -> InputPermissionStatus;
    fn inject_pointer(&self, event: NormalizedPointerEvent) -> CoreResult<()>;
    fn inject_scroll(&self, delta: ScrollDelta) -> CoreResult<()>;
    fn inject_keyboard(&self, event: KeyboardEvent) -> CoreResult<()>;
    fn release_all_modifiers(&self) -> CoreResult<()>;
}

/// Mandatory authorization and stuck-key safety gate wrapping any `InputController`.
///
/// Remote input is **disabled by default**. It requires ALL of:
/// 1. Explicit host approval (`host_approved == true`)
/// 2. Session `control` permission (`session_control_permitted == true`)
/// 3. Local emergency stop NOT engaged (`emergency_stopped == false`)
/// 4. OS permission explicitly granted (`InputPermissionStatus::Granted`)
pub struct AuthorizedInputGate<C: InputController> {
    controller: C,
    policy: ShortcutPlatformPolicy,
    host_approved: bool,
    session_control_permitted: bool,
    emergency_stopped: bool,
    held_keys: HashSet<String>,
    held_buttons: HashSet<MouseButton>,
    last_pointer: (u32, f32, f32),
}

impl<C: InputController> AuthorizedInputGate<C> {
    pub fn new(controller: C) -> Self {
        Self::with_policy(controller, ShortcutPlatformPolicy::KeepPhysicalModifiers)
    }

    pub fn with_policy(controller: C, policy: ShortcutPlatformPolicy) -> Self {
        Self {
            controller,
            policy,
            host_approved: false,
            session_control_permitted: false,
            emergency_stopped: false,
            held_keys: HashSet::new(),
            held_buttons: HashSet::new(),
            last_pointer: (0, 0.5, 0.5),
        }
    }

    pub fn controller(&self) -> &C {
        &self.controller
    }

    pub fn is_authorized(&self) -> bool {
        self.host_approved && self.session_control_permitted && !self.emergency_stopped
    }

    pub fn is_emergency_stopped(&self) -> bool {
        self.emergency_stopped
    }

    pub fn held_key_count(&self) -> usize {
        self.held_keys.len()
    }

    pub fn held_button_count(&self) -> usize {
        self.held_buttons.len()
    }

    pub fn set_shortcut_policy(&mut self, policy: ShortcutPlatformPolicy) {
        self.policy = policy;
    }

    pub fn authorize_session(&mut self, host_approved: bool, session_control_permitted: bool) {
        self.host_approved = host_approved;
        self.session_control_permitted = session_control_permitted;
    }

    pub fn clear_emergency_stop_for_new_session(&mut self) {
        self.emergency_stopped = false;
        self.host_approved = false;
        self.session_control_permitted = false;
    }

    pub fn handle_event(&mut self, event: RemoteInputEvent) -> CoreResult<()> {
        if self.emergency_stopped {
            return Err(CoreError::PermissionDenied(
                "Local emergency stop is active; remote input is blocked.".to_string(),
            ));
        }
        if !self.host_approved || !self.session_control_permitted {
            return Err(CoreError::PermissionDenied(
                "Remote input requires explicit host approval and session control permission."
                    .to_string(),
            ));
        }
        match self.controller.permission_status() {
            InputPermissionStatus::Granted | InputPermissionStatus::NotApplicable => {}
            InputPermissionStatus::RequiredNotGranted => {
                return Err(CoreError::PermissionDenied(
                    "OS accessibility/input permission is not granted.".to_string(),
                ));
            }
            InputPermissionStatus::Unknown => {
                return Err(CoreError::PermissionDenied(
                    "OS input permission state is unknown; failing closed.".to_string(),
                ));
            }
        }

        match event {
            RemoteInputEvent::Pointer(ptr) => {
                if !ptr.nx.is_finite()
                    || !ptr.ny.is_finite()
                    || !(0.0..=1.0).contains(&ptr.nx)
                    || !(0.0..=1.0).contains(&ptr.ny)
                {
                    return Err(CoreError::InvalidInput(
                        "Normalized pointer coordinates must be finite and within [0.0, 1.0]"
                            .to_string(),
                    ));
                }
                self.controller.inject_pointer(ptr.clone())?;
                self.last_pointer = (ptr.display_id, ptr.nx, ptr.ny);
                if let (Some(btn), Some(pressed)) = (ptr.button, ptr.pressed) {
                    if pressed {
                        self.held_buttons.insert(btn);
                    } else {
                        self.held_buttons.remove(&btn);
                    }
                }
                Ok(())
            }
            RemoteInputEvent::Scroll(delta) => {
                if !delta.delta_x.is_finite()
                    || !delta.delta_y.is_finite()
                    || !(-5000.0..=5000.0).contains(&delta.delta_x)
                    || !(-5000.0..=5000.0).contains(&delta.delta_y)
                {
                    return Err(CoreError::InvalidInput(
                        "Scroll deltas must be finite and within [-5000.0, 5000.0]".to_string(),
                    ));
                }
                self.controller.inject_scroll(delta)
            }
            RemoteInputEvent::Keyboard(key) => {
                if key.code.trim().is_empty() || key.code.len() > 32 {
                    return Err(CoreError::InvalidInput(
                        "Keyboard event code must be 1..=32 characters".to_string(),
                    ));
                }
                let translated = self.policy.apply(key);
                self.controller.inject_keyboard(translated.clone())?;
                if translated.pressed {
                    self.held_keys.insert(translated.code);
                } else {
                    self.held_keys.remove(&translated.code);
                }
                Ok(())
            }
        }
    }

    /// Synthesizes release events for every tracked held mouse button and keyboard key,
    /// then invokes `release_all_modifiers()`. Prevents stuck keys on disconnect.
    pub fn release_held_inputs(&mut self) -> CoreResult<()> {
        let (display_id, nx, ny) = self.last_pointer;
        let buttons: Vec<MouseButton> = self.held_buttons.drain().collect();
        for button in buttons {
            let _ = self.controller.inject_pointer(NormalizedPointerEvent {
                display_id,
                nx,
                ny,
                button: Some(button),
                pressed: Some(false),
            });
        }

        let keys: Vec<String> = self.held_keys.drain().collect();
        for code in keys {
            let _ = self.controller.inject_keyboard(KeyboardEvent {
                code,
                pressed: false,
                ctrl: false,
                alt: false,
                shift: false,
                meta: false,
            });
        }

        self.controller.release_all_modifiers()
    }

    pub fn revoke_or_disconnect(&mut self) -> CoreResult<()> {
        self.host_approved = false;
        self.session_control_permitted = false;
        self.release_held_inputs()
    }

    pub fn trigger_emergency_stop(&mut self) -> CoreResult<()> {
        self.emergency_stopped = true;
        self.host_approved = false;
        self.session_control_permitted = false;
        self.release_held_inputs()
    }
}

/// Honest fallback stub returning `CoreError::NotImplemented`.
#[derive(Debug, Default)]
pub struct StubInputController;

impl InputController for StubInputController {
    fn permission_status(&self) -> InputPermissionStatus {
        InputPermissionStatus::Unknown
    }

    fn inject_pointer(&self, event: NormalizedPointerEvent) -> CoreResult<()> {
        if !(0.0..=1.0).contains(&event.nx) || !(0.0..=1.0).contains(&event.ny) {
            return Err(CoreError::InvalidInput(
                "Normalized pointer coordinates must fall within [0.0, 1.0]".to_string(),
            ));
        }
        Err(CoreError::NotImplemented(
            "Authorized remote input injection is not implemented on this target".to_string(),
        ))
    }

    fn inject_scroll(&self, _delta: ScrollDelta) -> CoreResult<()> {
        Err(CoreError::NotImplemented(
            "Authorized remote scroll injection is not implemented on this target".to_string(),
        ))
    }

    fn inject_keyboard(&self, _event: KeyboardEvent) -> CoreResult<()> {
        Err(CoreError::NotImplemented(
            "Authorized keyboard injection is not implemented on this target".to_string(),
        ))
    }

    fn release_all_modifiers(&self) -> CoreResult<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[derive(Clone, Default)]
    struct RecordingController {
        status: Arc<Mutex<InputPermissionStatus>>,
        pointers: Arc<Mutex<Vec<NormalizedPointerEvent>>>,
        scrolls: Arc<Mutex<Vec<ScrollDelta>>>,
        keys: Arc<Mutex<Vec<KeyboardEvent>>>,
        modifier_releases: Arc<Mutex<usize>>,
    }

    impl RecordingController {
        fn new(status: InputPermissionStatus) -> Self {
            Self {
                status: Arc::new(Mutex::new(status)),
                ..Self::default()
            }
        }
    }

    impl InputController for RecordingController {
        fn permission_status(&self) -> InputPermissionStatus {
            *self.status.lock().expect("status lock")
        }

        fn inject_pointer(&self, event: NormalizedPointerEvent) -> CoreResult<()> {
            self.pointers.lock().expect("ptr lock").push(event);
            Ok(())
        }

        fn inject_scroll(&self, delta: ScrollDelta) -> CoreResult<()> {
            self.scrolls.lock().expect("scroll lock").push(delta);
            Ok(())
        }

        fn inject_keyboard(&self, event: KeyboardEvent) -> CoreResult<()> {
            self.keys.lock().expect("key lock").push(event);
            Ok(())
        }

        fn release_all_modifiers(&self) -> CoreResult<()> {
            *self.modifier_releases.lock().expect("rel lock") += 1;
            Ok(())
        }
    }

    #[test]
    fn rejects_out_of_range_normalized_coordinates() {
        let ctrl = StubInputController;
        let res = ctrl.inject_pointer(NormalizedPointerEvent {
            display_id: 0,
            nx: 1.5,
            ny: 0.5,
            button: None,
            pressed: None,
        });
        assert!(matches!(res, Err(CoreError::InvalidInput(_))));
    }

    #[test]
    fn valid_pointer_reports_not_implemented() {
        let ctrl = StubInputController;
        let res = ctrl.inject_pointer(NormalizedPointerEvent {
            display_id: 0,
            nx: 0.5,
            ny: 0.5,
            button: Some(MouseButton::Left),
            pressed: Some(true),
        });
        assert!(matches!(res, Err(CoreError::NotImplemented(_))));
    }

    #[test]
    fn authorized_input_gate_fails_closed_by_default_and_releases_held_inputs_on_stop() {
        let rec = RecordingController::new(InputPermissionStatus::Granted);
        let mut gate = AuthorizedInputGate::with_policy(
            rec.clone(),
            ShortcutPlatformPolicy::TranslatePrimaryShortcut {
                viewer_os: OsKind::Windows,
                host_os: OsKind::Macos,
            },
        );

        let key_down = RemoteInputEvent::Keyboard(KeyboardEvent {
            code: "KeyC".to_string(),
            pressed: true,
            ctrl: true,
            alt: false,
            shift: false,
            meta: false,
        });

        // Default denied
        assert!(matches!(
            gate.handle_event(key_down.clone()),
            Err(CoreError::PermissionDenied(_))
        ));

        // Host approved but control permission false => denied
        gate.authorize_session(true, false);
        assert!(matches!(
            gate.handle_event(key_down.clone()),
            Err(CoreError::PermissionDenied(_))
        ));

        // Authorized & OS granted => succeeds with Ctrl -> Meta translation
        gate.authorize_session(true, true);
        gate.handle_event(key_down).expect("key allowed");
        gate.handle_event(RemoteInputEvent::Pointer(NormalizedPointerEvent {
            display_id: 1,
            nx: 0.25,
            ny: 0.75,
            button: Some(MouseButton::Left),
            pressed: Some(true),
        }))
        .expect("mouse down allowed");

        assert_eq!(gate.held_key_count(), 1);
        assert_eq!(gate.held_button_count(), 1);
        let first_key = rec.keys.lock().expect("keys")[0].clone();
        assert!(first_key.meta && !first_key.ctrl);

        // Emergency stop disables input and synthesizes releases for held button + key
        gate.trigger_emergency_stop().expect("stop");
        assert!(gate.is_emergency_stopped());
        assert_eq!(gate.held_key_count(), 0);
        assert_eq!(gate.held_button_count(), 0);
        assert_eq!(*rec.modifier_releases.lock().expect("rel"), 1);
        assert!(!rec.keys.lock().expect("keys").last().unwrap().pressed);
        assert_eq!(
            rec.pointers.lock().expect("ptrs").last().unwrap().pressed,
            Some(false)
        );
    }

    #[test]
    fn authorized_input_gate_blocks_when_os_permission_revoked() {
        let rec = RecordingController::new(InputPermissionStatus::RequiredNotGranted);
        let mut gate = AuthorizedInputGate::new(rec);
        gate.authorize_session(true, true);
        let res = gate.handle_event(RemoteInputEvent::Scroll(ScrollDelta {
            display_id: 0,
            delta_x: 0.0,
            delta_y: -12.0,
        }));
        assert!(matches!(res, Err(CoreError::PermissionDenied(_))));
    }
}
