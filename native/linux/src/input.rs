//! Linux `InputController` separating Wayland (`RemoteDesktop` Portal + `libei`/`reis`)
//! from X11 (`XTest`). Never uses `/dev/uinput`.

use remotex_common::DisplayServerKind;
use remotex_core::{CoreError, CoreResult};
use remotex_input::{
    InputController, InputPermissionStatus, KeyboardEvent, NormalizedPointerEvent, ScrollDelta,
};

pub struct LinuxInputController {
    display_server: DisplayServerKind,
}

impl Default for LinuxInputController {
    fn default() -> Self {
        Self {
            display_server: crate::LinuxPlatformAdapter::detect_display_server_from_env(),
        }
    }
}

impl InputController for LinuxInputController {
    fn permission_status(&self) -> InputPermissionStatus {
        match self.display_server {
            DisplayServerKind::LinuxWayland => InputPermissionStatus::RequiredNotGranted,
            DisplayServerKind::LinuxX11 => crate::x11::check_x11_xtest_permission(),
            _ => InputPermissionStatus::Unknown,
        }
    }

    fn inject_pointer(&self, event: NormalizedPointerEvent) -> CoreResult<()> {
        match self.display_server {
            DisplayServerKind::LinuxWayland => Err(CoreError::PermissionDenied(
                "Wayland remote input requires an active XDG RemoteDesktop Portal + libei/reis session."
                    .to_string(),
            )),
            DisplayServerKind::LinuxX11 => crate::x11::inject_x11_pointer(&event),
            _ => Err(CoreError::CapabilityUnavailable(
                "No Linux display server detected for input injection.".to_string(),
            )),
        }
    }

    fn inject_scroll(&self, delta: ScrollDelta) -> CoreResult<()> {
        match self.display_server {
            DisplayServerKind::LinuxWayland => Err(CoreError::PermissionDenied(
                "Wayland scroll requires an active XDG RemoteDesktop Portal + libei/reis session."
                    .to_string(),
            )),
            DisplayServerKind::LinuxX11 => crate::x11::inject_x11_scroll(&delta),
            _ => Err(CoreError::CapabilityUnavailable(
                "No Linux display server detected for scroll injection.".to_string(),
            )),
        }
    }

    fn inject_keyboard(&self, event: KeyboardEvent) -> CoreResult<()> {
        match self.display_server {
            DisplayServerKind::LinuxWayland => Err(CoreError::PermissionDenied(
                "Wayland keyboard requires an active XDG RemoteDesktop Portal + libei/reis session."
                    .to_string(),
            )),
            DisplayServerKind::LinuxX11 => crate::x11::inject_x11_keyboard(&event),
            _ => Err(CoreError::CapabilityUnavailable(
                "No Linux display server detected for keyboard injection.".to_string(),
            )),
        }
    }

    fn release_all_modifiers(&self) -> CoreResult<()> {
        Ok(())
    }
}
