# RemoteX — Cross-Platform Capability Matrix

**Document Version:** 1.0 (Phase 0)  
**Important Accuracy Notice:** No features have been implemented or tested yet in Phase 0. Status tags below classify **verified OS capabilities** and **Phase 0 design targets**—not claimed test results.

## Status Legend
- **`[MVP TARGET]`**: Supported by verified OS APIs and targeted for full MVP delivery across Phases 1–4.
- **`[REQUIRES POC]`**: Viability/performance/binding choice gated on Phase 1 empirical PoC before commitment.
- **`[PARTIAL / DEGRADED]`**: Works with documented OS-imposed constraints (explicitly surfaced to the user).
- **`[UNSUPPORTED — OS LIMIT]`**: Blocked by operating system security architecture; RemoteX will **never** bypass it.
- **`[POST-MVP]`**: Deferred to Phase 5+ per product scope (`PRODUCT_REQUIREMENTS.md`).

---

## Side-by-Side Platform Matrix

| Capability | Windows 10 (1903+) / 11 (x64) | macOS 13+ (`arm64` & `x86_64` where feasible) | Linux Wayland — Modern (Ubuntu 24.04 / Fedora 40+ GNOME & KDE 6.1+) | Linux Wayland — Older Portals (Ubuntu 22.04 / Debian 12 / KDE <6.1) | Linux X11 (Ubuntu / Debian / Fedora) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary Screen Capture** | `[MVP TARGET]` DXGI Desktop Duplication + WGC fallback | `[MVP TARGET]` `ScreenCaptureKit` (`SCStream`) | `[MVP TARGET]` XDG Portal `ScreenCast` + PipeWire (`DMA-BUF`/`MemFd`) | `[MVP TARGET]` XDG Portal `ScreenCast` + PipeWire (`MemFd`/`DMA-BUF`) | `[MVP TARGET]` `x11rb` `MIT-SHM` + `XDamage` |
| **Capture Permission Model** | No OS dialog (Host Consent Modal in RemoteX UI) | `[MVP TARGET]` macOS TCC Screen Recording (requires restart on 1st grant) | `[MVP TARGET]` Native GNOME/KDE Portal Dialog (`persist_mode` optional) | `[MVP TARGET]` Native Portal Dialog (per-session or limited persist) | No OS dialog (enforced via RemoteX Host Modal & HUD) |
| **Multi-Monitor Capture & Switch** | `[MVP TARGET]` `IDXGIAdapter::EnumOutputs` | `[MVP TARGET]` `SCShareableContent` + `CGDisplayReconfiguration` | `[MVP TARGET]` Multi-stream PipeWire nodes per monitor | `[MVP TARGET]` Multi-stream PipeWire nodes | `[MVP TARGET]` `XRandR` multi-output virtual desktop |
| **HiDPI / Fractional Scaling** | `[MVP TARGET]` `PerMonitorV2` DPI (`100%`–`300%`) | `[MVP TARGET]` Retina 2x backing pixels vs logical points | `[REQUIRES POC]` Logical stream coords + fractional scale (`125%`/`150%`) | `[REQUIRES POC]` Mixed fractional scaling quirks across GNOME 42/43 | `[PARTIAL / DEGRADED]` Integer/Xft DPI; mixed-DPI per-monitor limited by X11 |
| **Remote Mouse & Keyboard** | `[MVP TARGET]` `SendInput` (`VIRTUALDESK` + scancodes) | `[MVP TARGET]` `CGEventPost` (requires TCC Accessibility) | `[MVP TARGET]` `libei` / `reis` via `ConnectToEIS` | `[PARTIAL / DEGRADED]` Portal D-Bus `Notify*` calls (higher IPC overhead) | `[MVP TARGET]` `x11rb` `XTest` + `XKB` |
| **Elevated / Secure Desktop / Password Fields** | `[UNSUPPORTED — OS LIMIT]` UIPI blocks unelevated `SendInput` into Admin/UAC Secure Desktop | `[UNSUPPORTED — OS LIMIT]` `IsSecureEventInputEnabled` blocks password fields | `[UNSUPPORTED — OS LIMIT]` Lock screen / TTY / Polkit auth dialogs isolated by compositor | `[UNSUPPORTED — OS LIMIT]` Lock screen / TTY / Polkit isolated | `[PARTIAL / DEGRADED]` Works inside session; lock screen (`xscreensaver`/DM) isolated |
| **Bidirectional Clipboard** | `[MVP TARGET]` `WM_CLIPBOARDUPDATE` (UTF-8 + PNG) | `[MVP TARGET]` `NSPasteboard` polling (UTF-8 + PNG) | `[REQUIRES POC]` `org.freedesktop.portal.Clipboard` (Portal 1.18+ / GNOME 46+) | `[PARTIAL / DEGRADED]` Wayland blocks silent background clipboard; focus/manual sync only | `[MVP TARGET]` X11 `CLIPBOARD` + `XFixes` |
| **P2P E2EE File Transfer** | `[MVP TARGET]` SCTP `file-transfer` DataChannel | `[MVP TARGET]` SCTP `file-transfer` DataChannel | `[MVP TARGET]` SCTP `file-transfer` DataChannel | `[MVP TARGET]` SCTP `file-transfer` DataChannel | `[MVP TARGET]` SCTP `file-transfer` DataChannel |
| **Hardware Video Encode / Decode** | `[REQUIRES POC]` Media Foundation (NVENC / QSV / AMF) | `[MVP TARGET]` `VideoToolbox` (H.264 HW on M-series & Intel) | `[REQUIRES POC]` `VA-API` (Intel/AMD) & `NVENC` (NVIDIA) | `[REQUIRES POC]` `VA-API` / `NVENC` (driver-dependent) | `[REQUIRES POC]` `VA-API` / `NVENC` |
| **Software Video Fallback** | `[MVP TARGET]` `OpenH264` / `libvpx` (BSD) | `[MVP TARGET]` `OpenH264` / `libvpx` (BSD) | `[MVP TARGET]` `OpenH264` / `libvpx` (BSD) | `[MVP TARGET]` `OpenH264` / `libvpx` (BSD) | `[MVP TARGET]` `OpenH264` / `libvpx` (BSD) |
| **Tauri 2 WebView & Render Path** | `WebView2` (Chromium) — WebCodecs or Rust surface `[REQUIRES POC]` | `WKWebView` (WebCodecs ≥13.3) — Rust surface fallback `[REQUIRES POC]` | `WebKitGTK 4.1` — lacks reliable WebCodecs; Rust decode/WebGL2 `[REQUIRES POC]` | `WebKitGTK 4.1` — Rust decode/WebGL2 `[REQUIRES POC]` | `WebKitGTK 4.1` — Rust decode/WebGL2 `[REQUIRES POC]` |
| **Secure Credential Storage** | `[MVP TARGET]` DPAPI + Credential Manager / CNG | `[MVP TARGET]` Keychain (`ThisDeviceOnly`) | `[MVP TARGET]` Secret Service (`oo7` → GNOME Keyring / KWallet) | `[MVP TARGET]` Secret Service (`oo7`) | `[MVP TARGET]` Secret Service (`oo7`) |
| **Packaging & Signing** | `[MVP TARGET]` Authenticode NSIS + WiX v4 `.msi` | `[MVP TARGET]` Developer ID + Notarized Universal2 `.dmg` | `[MVP TARGET]` GPG `.deb` / `.rpm` + AppImage | `[MVP TARGET]` GPG `.deb` / `.rpm` + AppImage | `[MVP TARGET]` GPG `.deb` / `.rpm` + AppImage |
| **Post-MVP Unattended Access** | `[POST-MVP]` `RemoteXService` (Session 0) + session helper | `[POST-MVP]` `LaunchDaemon` + `LaunchAgent` (TCC constraints apply) | `[POST-MVP / PARTIAL]` `systemd` service; active unlocked session OK, pre-login GDM/SDDM limited by Wayland | `[UNSUPPORTED — OS LIMIT]` Pre-login Wayland capture/input generally unsupported on stock distros | `[POST-MVP]` `systemd` + X11 DM helper |
