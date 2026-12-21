# RemoteX — Windows Native Engineering Specification

**Document Version:** 1.0 (Phase 0)  
**Target OS Floor:** Windows 10 Version 1903 (Build 18362, x64) and Windows 11 (x64)  
**Primary Systems Language & Binding Crate:** Rust using official Microsoft `windows` crate (`windows-rs`) — **Zero C++** (`ADR-001`)

---

## 1. Windows Version Compatibility

| Windows Version | Architecture | Support Status | Notes & API Availability |
| :--- | :--- | :--- | :--- |
| **Windows 10 1903 (Build 18362) – 22H2** | x64 (`x86_64-pc-windows-msvc`) | **MVP Supported** | **[VERIFIED]** Supports `DXGI 1.2` Desktop Duplication, `Windows.Graphics.Capture` (WGC introduced in 1803/1903), `PerMonitorV2` DPI, WebView2 Evergreen. Note: WGC displays a yellow capture border on Win10 without suppression API. |
| **Windows 11 (21H2 / 22H2 / 23H2 / 24H2)** | x64 (`x86_64-pc-windows-msvc`) | **MVP Supported** | **[VERIFIED]** Full support for DXGI + WGC including `GraphicsCaptureSession.IsBorderRequired` (Build 20348+ / Win11), native WebView2 preinstalled. |
| **Windows 11 ARM64** | ARM64 (`aarch64-pc-windows-msvc`) | **Post-MVP** | Deferred until dedicated ARM64 hardware verification of Media Foundation encoders and WebView2. |
| **Windows 7 / 8 / 8.1** | x64 | **Unsupported** | End-of-life OSes; WebView2 and modern WGC/TLS 1.3 APIs are unsupported. |

---

## 2. Screen Capture Architecture & Trade-Off Analysis

RemoteX implements two capture backends inside `crates/remotex-platform-windows` behind `ScreenCapturer`: **DXGI Desktop Duplication** (primary) and **Windows Graphics Capture (WGC)** (fallback).

### 2.1 DXGI Desktop Duplication (`IDXGIOutputDuplication`)
- **[VERIFIED]** Captures the composited desktop output directly on the GPU as an `ID3D11Texture2D` via `IDXGIOutput1::DuplicateOutput`.
- **Key Capabilities**:
  - Provides **dirty rectangles** (`GetFrameDirtyRects`) and **move rectangles** (`GetFrameMoveRects`) for idle bandwidth savings.
  - Exposes hardware cursor shape & visibility separately (`GetFramePointerShape`), allowing client-side smooth cursor rendering or compositing.
  - **No yellow capture border**.
  - Zero-copy path directly into D3D11 Video Processor (BGRA → NV12) and Media Foundation hardware encoders.
- **Known Limitations**:
  - Fails with `DXGI_ERROR_UNSUPPORTED` on certain hybrid-GPU laptops (NVIDIA Optimus / AMD Enduro) if the process is forced onto the discrete GPU while the desktop is composited by the integrated GPU (`iGPU`). *Mitigation*: Explicitly select the adapter owning the target `IDXGIOutput`, or auto-fallback to WGC.
  - Fails with `DXGI_ERROR_ACCESS_LOST` on mode changes, display sleep, UAC Secure Desktop switches, or RDP disconnects. *Mitigation*: Catch `ACCESS_LOST`, recreate `IDXGIOutputDuplication` with exponential backoff, and signal temporary secure-desktop state if blocked by UAC.
  - Cannot capture across Session 0 without running a helper inside the active user's interactive desktop session.

### 2.2 Windows Graphics Capture (`Windows.Graphics.Capture`)
- **[VERIFIED]** WinRT API (`GraphicsCaptureItem::CreateForMonitor` via `IGraphicsCaptureItemInterop`) capturing monitors or windows cleanly across hybrid-GPU laptops.
- **Trade-Off Comparison**:

| Dimension | DXGI Desktop Duplication | Windows Graphics Capture (WGC) |
| :--- | :--- | :--- |
| **Hybrid GPU (Optimus) Resilience** | Sensitive to adapter mismatch (`ACCESS_LOST`/`UNSUPPORTED`) | **[VERIFIED]** Handled transparently by Desktop Window Manager (DWM) |
| **Dirty / Move Rect Metadata** | **[VERIFIED]** Native dirty & move rects | Not exposed directly (full surface per frame) |
| **Separate Cursor Metadata** | **[VERIFIED]** Hardware cursor position & bitmap | Cursor baked in or toggled via `IsCursorCaptureEnabled` (Win10 2004+) |
| **Capture Border Indicator** | None | Mandatory yellow border on Win10; suppressible on Win11 (20348+) via `IsBorderRequired = false` (though RemoteX keeps an explicit Host HUD) |
| **Protected / DRM Content** | Blanked by OS | Blanked by OS (`DXGI`/DWM protection) |
| **Role in RemoteX (`ADR-003`)** | **Primary Capture Backend** | **Automatic Fallback** (when DXGI hits hybrid-GPU `UNSUPPORTED`) |

---

## 3. Multi-Monitor Support & Display Scaling (DPI)

### 3.1 Multi-Monitor Enumeration & Hotplug
- Enumerate adapters and outputs via `IDXGIFactory1::EnumAdapters1` → `IDXGIAdapter1::EnumOutputs`.
- Each `IDXGIOutput` yields `DXGI_OUTPUT_DESC` (`DeviceName`, `DesktopCoordinates` `RECT` in virtual desktop space, `AttachedToDesktop`, `Rotation`).
- Note that secondary monitors positioned left or above the primary monitor have **negative** `left`/`top` coordinates in Windows virtual desktop space; coordinate mapping must preserve signed `i32` offsets.
- Subscribe to `WM_DISPLAYCHANGE` and `DXGI_ERROR_ACCESS_LOST` to re-enumerate outputs and emit `MonitorTopologyChanged` to the Viewer.

### 3.2 Display Scaling & DPI Awareness
- Application manifest **must** declare `<dpiAwareness>PerMonitorV2</dpiAwareness>` (via `SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)`).
- **Physical vs. Logical Separation**:
  - `IDXGIOutputDuplication` captures at **native physical pixel resolution** (e.g., `3840x2160` on a 4K monitor at 150% scaling).
  - `GetDpiForMonitor` (`MDT_EFFECTIVE_DPI`) supplies `dpi_x / 96.0` so `DisplayInfo.scale_factor` (e.g., `1.5`) is accurately reported to the Viewer for crisp cursor/viewport sizing.

---

## 4. Mouse & Keyboard Input Integration

RemoteX injects authorized input using Win32 `SendInput` (`[VERIFIED]`):

### 4.1 Mouse & Scroll Injection
- Normalized Viewer coordinates `(nx, ny)` within target `DisplayInfo` are transformed into Windows virtual desktop physical pixels `(px, py)`, then normalized across the entire Windows Virtual Screen (`SM_XVIRTUALSCREEN`, `SM_YVIRTUALSCREEN`, `SM_CXVIRTUALSCREEN`, `SM_CYVIRTUALSCREEN`) into the `[0, 65535]` range required by `SendInput` with `MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK`.
- **[VERIFIED]**: Using `MOUSEEVENTF_VIRTUALDESK` is mandatory on multi-monitor setups; without it, `MOUSEEVENTF_ABSOLUTE` maps only to the primary monitor!
- Mouse buttons (`LEFT`, `RIGHT`, `MIDDLE`, `XBUTTON1/2`) and high-precision scroll wheels (`WHEEL_DELTA = 120` scaled by fractional ticks for smooth macOS trackpad → Windows scrolling) use `MOUSEINPUT`.

### 4.2 Keyboard Injection (Scancodes, Extended Keys & Layouts)
- RemoteX transmits hardware-oriented key identifiers mapped to Windows **scan codes** (`KEYEVENTF_SCANCODE`) rather than locale-dependent virtual keys alone, enabling reliable gaming/IDE/shortcut behavior across differing OS keyboard layouts.
- Extended keys (Arrow keys, `Insert`, `Delete`, `Home`, `End`, `PageUp`, `PageDown`, Right `Ctrl`, Right `Alt`, Numpad `Enter`/`/`) **must** set `KEYEVENTF_EXTENDEDKEY`.
- For pasted/IME Unicode characters that lack direct scancode equivalence, `KEYEVENTF_UNICODE` provides fallback character injection.
- **Safety Guard**: On Viewer disconnect, permission revocation, or panic hotkey, `InputInjector::release_all_modifiers()` synthesizes `KEYEVENTF_KEYUP` for any pressed `Shift`, `Ctrl`, `Alt`, or `Win` keys so the Host keyboard never gets stuck in a modified state.

---

## 5. Clipboard Integration

- Register a hidden message-only window (`HWND_MESSAGE`) listening to `AddClipboardFormatListener(hwnd)` for `WM_CLIPBOARDUPDATE` events (`[VERIFIED]`).
- On `WM_CLIPBOARDUPDATE`:
  1. Check `GetClipboardSequenceNumber()`; if it matches `last_injected_seq`, ignore (echo-loop prevention).
  2. Read only allowlisted formats: `CF_UNICODETEXT` (converted to UTF-8, ≤ 1 MiB) and `CF_DIBV5` / `CF_PNG` (transcoded to PNG, ≤ 10 MiB).
  3. **Ignore** `CF_HDROP` (file paths) and proprietary OLE objects.
- Always open clipboard (`OpenClipboard`) with bounded retry/backoff (another app may briefly lock the clipboard) and guarantee `CloseClipboard` via RAII guard.

---

## 6. Hardware Video Encoding & Color Conversion

- **Color Conversion**: DXGI/WGC delivers `DXGI_FORMAT_B8G8R8A8_UNORM` (BGRA). Use D3D11 Video Processor (`ID3D11VideoContext::VideoProcessorBlt`) on the GPU to convert `BGRA → NV12` before encoding without CPU readback.
- **Encoder Selection (`[PROPOSED]` via Media Foundation `IMFTransform`)**:
  1. Enumerate hardware H.264 `MFT_CATEGORY_VIDEO_ENCODER` (`MFTEnumEx` with `MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER`), covering **NVIDIA NVENC**, **Intel Quick Sync (QSV)**, and **AMD AMF** uniformly through Media Foundation without vendor-specific C++ SDKs.
  2. Configure low-latency mode (`CODECAPI_AVLowLatencyMode = TRUE`), real-time rate control (`eAVEncCommonRateControlMode_CBR` or constrained VBR), B-frames disabled (`0`), and IDR keyframe insertion on demand (`CODECAPI_AVEncVideoForceKeyFrame`).
  3. **Fallback**: If no hardware MFT is available (e.g., certain VMs), fall back to OpenH264 / `libvpx` software encoding with resolution/FPS clamping to preserve CPU responsiveness.
- **[UNRESOLVED — POC REQUIRED]**: Phase 1 PoC #2 must verify Media Foundation hardware MFT stability and frame latency across NVIDIA, Intel, AMD, and virtualized GPU drivers.

---

## 7. Permission, Elevation & Security Limitations

RemoteX **never** attempts to bypass Windows security boundaries:

1. **UIPI (User Interface Privilege Isolation)**:
   - **[VERIFIED]**: When RemoteX runs as a standard unelevated user process, `SendInput` is silently dropped by Windows whenever the foreground window belongs to an elevated (Administrator) process (e.g., Task Manager, elevated PowerShell, installers).
   - *MVP Behavior*: Detect elevation mismatch via `OpenProcessToken` / `GetTokenInformation(TokenElevation)` on foreground window (non-invasive check) or clear user guidance (`"Remote window is elevated; host user action or elevated launch required"`).
2. **UAC Secure Desktop**:
   - **[VERIFIED]**: When a UAC prompt triggers the Secure Desktop (`Winlogon`), `IDXGIOutputDuplication` returns `DXGI_ERROR_ACCESS_LOST` and unelevated `SendInput` cannot interact with it.
   - *MVP Behavior*: Display `"Host is viewing a secure UAC prompt — waiting for host user"` on Viewer until Secure Desktop exits.
3. **Session 0 Isolation (Post-MVP Unattended Service Design, `ADR-014`)**:
   - In Post-MVP unattended mode, `RemoteXService` runs in Session 0 (cannot directly capture user desktops or call `SendInput` across sessions) and spawns an interactive `RemoteXSessionHelper.exe` in the active console session (`WTSEnumerateSessions` / `WTSGetActiveConsoleSessionId` + `CreateProcessAsUser` with `uiAccess="true"` signed binary if Secure Desktop/UIPI support is opted in by an administrator).

---

## 8. Installer Strategy, Code Signing & Auto-Updates

### 8.1 Installer Strategy: WiX Toolset v4 (MSI) / NSIS vs. MSIX
- **[PROPOSED]**:
  - **Primary Distribution**: **NSIS** (for fast per-user or per-machine interactive MVP installer via Tauri 2 bundler) and **WiX v4 `.msi`** (for enterprise/IT deployment and clean Post-MVP Windows Service registration).
  - **Why not MSIX for MVP**: MSIX packages execute inside an AppContainer virtualization boundary that complicates future Windows Service + `uiAccess` elevation patterns and inter-process pipes.
  - **Runtime Prerequisite**: Bundle or bootstrap **Microsoft Edge WebView2 Evergreen** runtime (already preinstalled on Windows 11 and modern Windows 10).

### 8.2 Code Signing & SmartScreen
- All executables (`.exe`, `.dll`, `.msi` installer, updater payload) must be **Authenticode SHA-256 signed** with an **RFC 3161 timestamp** (`signtool.exe sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256`).
- Use **OV/EV Code Signing or Azure Trusted Signing** (cloud HSM-backed key—never store signing PFX files in plain CI environment variables) to build Windows Defender SmartScreen reputation.

### 8.3 Signed Auto-Updates
- Tauri 2 updater downloads update packages over HTTPS, verifies the **Ed25519** signature against the embedded public key in `tauri.conf.json`, and Windows additionally verifies the Authenticode signature before launching the updated installer silently or with user prompt.

---

## 9. Cross-Platform Adapter Conformance & Build Isolation

- **Zero Non-Windows Dependencies**: `crates/remotex-platform-windows` depends strictly on `windows` (Win32/WinRT) and cross-platform core traits (`remotex-capture`, `remotex-video`, `remotex-input`, `remotex-clipboard`, `remotex-crypto`), compiled only under `cfg(target_os = "windows")`.
- **9-Way Interoperability (`CROSS_PLATFORM_COMPATIBILITY.md`)**:
  - Converts canonical `[0.0, 1.0]` per-display coordinates to `MOUSEEVENTF_VIRTUALDESK` `[0..65535]` regardless of whether the remote Viewer is Windows, macOS, or Linux.
  - Translates canonical USB HID keycodes to Windows hardware scancodes (`KEYEVENTF_SCANCODE`), applying 1:1 `Ctrl`/`Super` mapping for Linux peers and `Productivity`/`Literal` mode for macOS peers.
  - Converts `CF_DIBV5` ↔ canonical PNG for seamless clipboard interoperability with macOS and Linux peers (`PLATFORM_CAPABILITY_MATRIX.md`).
