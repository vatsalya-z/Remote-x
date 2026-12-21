# RemoteX — Cross-Platform Compatibility & Abstraction Architecture

**Document Version:** 1.0 (Phase 0)  
**First-Class Targets:** Windows 10/11 (x64) | macOS 13+ (Apple Silicon & Intel where feasible) | Linux (Ubuntu, Debian, Fedora)

---

## 1. Architectural Mandate: Three Equal First-Class Targets

RemoteX treats **Windows**, **macOS**, and **Linux** as co-equal MVP platforms sharing one platform-independent Rust core (`crates/remotex-core`, `remotex-protocol`, `remotex-crypto`, `remotex-capture`, `remotex-video`, `remotex-input`, `remotex-clipboard`, `remotex-transport`, `crates/remotex-file-transfer`) and one Tauri 2 + React + TypeScript UI (`apps/desktop/src`).

### 1.1 Dependency Isolation Rule (Zero Cross-OS Contamination)
Shared crates **must never** import OS-specific crates (`windows`, `objc2`, `pipewire`, `ashpd`, `x11rb`). Platform selection occurs strictly at the top-level binary boundary (`apps/desktop/src-tauri/Cargo.toml`) using Cargo target predicates:

```toml
# apps/desktop/src-tauri/Cargo.toml (Conceptual Phase 1 structure)
[dependencies]
remotex-core = { path = "../../../crates/remotex-core" }

[target.'cfg(target_os = "windows")'.dependencies]
remotex-platform-windows = { path = "../../../crates/remotex-platform-windows" }

[target.'cfg(target_os = "macos")'.dependencies]
remotex-platform-macos = { path = "../../../crates/remotex-platform-macos" }

[target.'cfg(target_os = "linux")'.dependencies]
remotex-platform-linux = { path = "../../../crates/remotex-platform-linux" }
```

This guarantees:
- Windows CI builds never compile PipeWire, D-Bus, X11, or Apple frameworks.
- macOS CI builds never require Windows SDK or Linux `libwebkit2gtk`/`libpipewire-0.3-dev` headers.
- Linux CI builds never pull WinRT or Cocoa/AppKit bindings.

---

## 2. Shared Cross-Platform Trait Contracts

All OS adapters implement identical trait interfaces defined in the domain crates (`DESKTOP_APPLICATION_SPEC.md`):

| Trait | Owning Crate | Windows Adapter | macOS Adapter | Linux Adapter (`Wayland` / `X11`) |
| :--- | :--- | :--- | :--- | :--- |
| **`ScreenCapturer`** | `remotex-capture` | DXGI Desktop Duplication + WGC fallback | `ScreenCaptureKit` (`SCStream`) | Wayland: XDG Portal + PipeWire / X11: `MIT-SHM` + `XDamage` |
| **`VideoEncoder` / `Decoder`** | `remotex-video` | Media Foundation (`IMFTransform`) + SW fallback | `VideoToolbox` + SW fallback | `VA-API` / `NVENC` + SW fallback (`OpenH264`/`libvpx`) |
| **`InputInjector`** | `remotex-input` | `SendInput` (`MOUSEEVENTF_VIRTUALDESK`, scancodes) | `CGEventPost` (`kCGHIDEventTap`) | Wayland: `libei` (`reis`) / Portal D-Bus fallback; X11: `XTest` + `XKB` |
| **`ClipboardProvider`** | `remotex-clipboard` | `AddClipboardFormatListener` / `WM_CLIPBOARDUPDATE` | `NSPasteboard` change-count polling | Wayland: Portal Clipboard (where supported) / focus fallback; X11: `XFixes` |
| **`SecureKeyStore`** | `remotex-crypto` | DPAPI + Credential Manager / CNG | macOS Keychain (`ThisDeviceOnly`) | Secret Service (`org.freedesktop.secrets` via `oo7`) |
| **`PermissionChecker`** | `remotex-core` | Elevation / UIPI / UAC detection | TCC Screen Recording & Accessibility checks | Wayland: Portal auth & restore token / X11: active app-level HUD consent |
| **`TransportSession`** | `remotex-transport` | Shared WebRTC (`webrtc-rs` / `str0m`) | Shared WebRTC (`webrtc-rs` / `str0m`) | Shared WebRTC (`webrtc-rs` / `str0m`) |

---

## 3. 9-Way (`3×3`) Cross-OS Interoperability Rules

### 3.1 Coordinate Normalization Across Differing Display Models
Every OS models multi-monitor coordinates and DPI scaling differently:
- **Windows**: Virtual desktop physical pixels (`i32`, signed offsets) with per-monitor `scale_factor` (`1.0`, `1.25`, `1.5`, `2.0`); `SendInput` maps whole virtual screen to `[0, 65535]`.
- **macOS**: Global logical points (`f64`) with Retina `backingScaleFactor` (`2.0`); `SCStream` captures physical backing pixels while `CGEventPost` accepts logical points.
- **Linux Wayland**: Per-stream logical compositor coordinates and stream buffer sizes (affected by GNOME/KDE fractional scaling `1.25x`/`1.5x`).
- **Linux X11**: `XRandR` virtual screen pixel coordinates.

**Canonical Solution**:
- Wire messages on `input-unreliable` / `input-reliable` **always** transmit `(display_id: u32, nx: f32, ny: f32)` where `nx, ny ∈ [0.0, 1.0]` represent normalized position within the currently viewed `DisplayInfo` rectangle.
- Each Host adapter converts `(display_id, nx, ny)` into its own native coordinate space locally, eliminating Viewer-side OS assumptions.

### 3.2 Keyboard Scancode & Modifier Translation (`Windows ↔ macOS ↔ Linux`)
RemoteX defines a **Canonical Key Identifier (`UsbHidUsage` / physical DOM `KeyboardEvent.code`)** in `remotex-protocol` (`ADR-010`) rather than transmitting OS-specific `VK_*`, `CGKeyCode`, or X11 `KeySym` numbers:

| Canonical Key | Windows (`SendInput`) | macOS (`CGKeyCode`) | Linux Wayland (`evdev` / `libei`) | Linux X11 (`XKB` keycode) |
| :--- | :--- | :--- | :--- | :--- |
| Physical `KeyA` | Scancode `0x1E` | `0x00` (`kVK_ANSI_A`) | `KEY_A` (`30`) | `evdev + 8` (`38`) |
| `ArrowUp` (Ext) | `0x48` + `EXTENDEDKEY` | `0x7E` (`kVK_UpArrow`) | `KEY_UP` (`103`) | `evdev + 8` (`111`) |
| Primary Shortcut Mod | `LeftCtrl` (`0x1D`) | `Command` (`0x37`) | `KEY_LEFTCTRL` (`29`) | `Control_L` |
| OS / Super Key | `LeftWin` (`0x5B` ext) | `Control` / `Command` | `KEY_LEFTMETA` (`125`) | `Super_L` |

**Cross-OS Modifier Mapping Modes (Viewer Toggle)**:
1. **Productivity Mode (Default for macOS ↔ Windows/Linux)**:
   - macOS Viewer → Windows/Linux Host: `Cmd` maps to `Ctrl` (`Cmd+C` triggers `Ctrl+C`); macOS `Ctrl` maps to `Ctrl` or `Win/Super` (configurable).
   - Windows/Linux Viewer → macOS Host: `Ctrl` maps to `Cmd` (`Ctrl+C` triggers `Cmd+C`); `Win/Super` maps to `Control` (or `Option`).
2. **Literal Mode**: Maps physical left/right `Ctrl`, `Alt/Option`, and `Win/Super/Command` 1:1 for terminal/IDE power users (`Ctrl+C` interrupts shell processes on macOS).
3. **Windows ↔ Linux**: Defaults to **1:1 mapping** (`Ctrl` ↔ `Ctrl`, `Alt` ↔ `Alt`, `Win` ↔ `Super`) since shortcut conventions match.

### 3.3 Scroll Wheel & Trackpad Normalization
- Viewer normalizes scroll deltas into signed fractional line/pixel units (`dx_px`, `dy_px`, `is_discrete_wheel`).
- Windows multiplies discrete notches by `WHEEL_DELTA` (`120`); macOS uses `kCGScrollEventUnitPixel`; Linux Wayland (`ei_pointer_scroll` / `NotifyPointerAxis`) and X11 (`Button 4/5/6/7` or smooth XI2 valuators) map pixel vs. discrete step cleanly.

### 3.4 Clipboard Interoperability & Graceful Degradation
- Canonical wire format: UTF-8 plain text (≤ 1 MiB) and PNG bitmap (≤ 10 MiB).
- Windows (`CF_DIBV5` → PNG) and macOS (`NSPasteboardTypePNG` / `TIFF` → PNG) convert bitmaps to/from canonical PNG.
- On Linux Wayland sessions lacking `org.freedesktop.portal.Clipboard`, RemoteX clearly notifies both Viewer and Host in the session permission bar (`"Background clipboard sync unavailable on this Wayland compositor — use focused Paste or File Transfer"`).

### 3.5 Unified WebView Video Rendering Contract
Tauri 2 uses three distinct WebViews:
- **Windows**: WebView2 (Chromium — supports WebCodecs).
- **macOS**: WKWebView (WebKit/Safari — WebCodecs since macOS 13.3; missing on 13.0–13.2).
- **Linux**: WebKitGTK 4.1 (WebKit — lacks reliable WebCodecs parity across Ubuntu/Debian/Fedora and has NVIDIA DMA-BUF quirks).

Therefore, **Phase 1 PoC #3 & #5** explicitly evaluate whether RemoteX should standardize on **Rust-side hardware/software decode → shared WebGL2 YUV texture / native child surface** across all 3 OSes (or WebCodecs on Windows/macOS 13.3+ with Rust decode fallback on Linux & macOS 13.0–13.2) so every platform delivers consistent 60fps video without WebView divergence.

### 3.6 Packaging, Signing & Update Parity

| Platform | Installer / Package Format | Signing & Trust Mechanism | Auto-Updater Mechanism |
| :--- | :--- | :--- | :--- |
| **Windows** | NSIS `.exe` + WiX v4 `.msi` | Authenticode SHA-256 + RFC 3161 (Azure Trusted Signing / HSM) | Tauri Ed25519 HTTPS manifest + Authenticode verify |
| **macOS** | Universal2 `.dmg` (`RemoteX.app`) | Developer ID Application + Hardened Runtime + Apple Notarization | Tauri Ed25519 `.app.tar.gz` + TCC-preserving Bundle ID |
| **Linux** | `.deb` (APT), `.rpm` (DNF), AppImage | GPG-signed APT/DNF repo metadata & packages + SHA-256 checksums | APT/DNF system updates + Tauri Ed25519 updater for AppImage |
