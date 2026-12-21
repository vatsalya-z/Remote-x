# RemoteX — macOS Native Engineering Specification

**Document Version:** 1.0 (Phase 0)  
**Target OS Floor:** macOS 13.0 Ventura and later (`Universal2`: `arm64` + `x86_64`)  
**Bundle Identifier:** `io.remotex.desktop`  
**Primary Systems Language:** Rust (`objc2` crate family; optional minimal Objective-C/Swift shim evaluated in Phase 1 PoC per `ADR-002`)

---

## 1. Supported macOS Versions & Architecture Strategy

### 1.1 OS Version Support
- **Supported Floor**: **macOS 13.0 (Ventura)** through current **macOS 15 (Sequoia)** and newer.
- **Rationale**:
  - **[VERIFIED]**: Apple introduced `ScreenCaptureKit` in macOS 12.3 and deprecated legacy `CGDisplayStream` / `CGWindowListCreateImage` APIs in macOS 14/15. Targeting macOS 13.0+ provides stable `ScreenCaptureKit` stream configuration, modern `VideoToolbox` low-latency properties, and clean Swift/ObjC runtime parity without legacy workarounds.
  - **macOS 15 Sequoia Note**: **[VERIFIED]** macOS 15 tightened Screen Recording TCC enforcement with periodic re-consent reminders for apps using screen capture APIs. RemoteX must detect permission revocation cleanly and guide the user rather than failing silently.

### 1.2 Apple Silicon (`arm64`) & Intel (`x86_64`) Strategy
- **Build Target**: Apple Silicon (`aarch64-apple-darwin`) is the primary macOS architecture; Intel (`x86_64-apple-darwin`) is supported **where technically feasible** alongside Apple's macOS Intel lifecycle by compiling a **Universal2** Mach-O binary (`lipo`) inside `RemoteX.app`.
- **No Rosetta Translation**: Running natively on `arm64` ensures direct access to Apple Silicon Media Engines (`VideoToolbox` hardware H.264/HEVC) and lowest power draw.

---

## 2. ScreenCaptureKit Integration & Rust Binding Strategy

### 2.1 Capture Pipeline (`ScreenCaptureKit`)
- **[VERIFIED]**:
  1. Enumerate available displays via `SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true)`.
  2. Build an `SCContentFilter(display:excludingApplications:exceptingWindows:)`—explicitly excluding RemoteX's own floating Host HUD window if desired, or keeping it visible depending on privacy UX policy (recommended: keep the Host HUD visible locally while optionally excluding sensitive local password managers if OS flags them).
  3. Configure `SCStreamConfiguration`:
     - `width` / `height`: Physical backing pixels (Retina-aware).
     - `pixelFormat`: `kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange` (`NV12`) or `kCVPixelFormatType_32BGRA` (NV12 avoids extra CPU conversion before VideoToolbox).
     - `minimumFrameInterval`: `CMTime(value: 1, timescale: target_fps)` (e.g., 1/60s).
     - `showsCursor`: Configurable (show cursor or transmit separate cursor updates).
     - `queueDepth`: `3`–`5` frames to balance latency vs jitter.
  4. Attach `SCStreamOutput` delegate receiving `CMSampleBuffer` backed by `CVPixelBuffer` (`IOSurface` zero-copy GPU memory).

### 2.2 Rust `objc2` vs. Minimal ObjC/Swift Shim (`ADR-002`)
- **Primary Evaluation (`[PROPOSED]`)**: Use Rust `objc2` + `objc2-screen-capture-kit` / `objc2-core-media` / `objc2-video-toolbox` bindings inside `crates/remotex-platform-macos` to keep the codebase 100% Rust.
- **Contingency (`[UNRESOLVED — POC REQUIRED]`)**: If `objc2` bindings for `SCStreamOutput` async callbacks or `VTCompressionSessionOutputCallback` show unsoundness, missing Swift-bridged symbols, or high maintenance friction during Phase 1 PoC #1, introduce a **strictly bounded static C-ABI shim** (`crates/remotex-platform-macos/swift-shim/`) compiled via `build.rs` exposing ~5 C functions (`rx_sc_start`, `rx_sc_stop`, `rx_vt_encode`, etc.). Rust remains the primary engine language; the shim never contains networking, protocol, crypto, or UI logic.

---

## 3. macOS TCC Permissions & Transparent Onboarding

RemoteX **never** attempts to bypass macOS Transparency, Consent, and Control (TCC) protections.

### 3.1 Screen Recording Permission
- **[VERIFIED]**:
  - Check status with `CGPreflightScreenCaptureAccess()`.
  - Request prompt (if not yet determined) via `CGRequestScreenCaptureAccess()`—or trigger `SCShareableContent` which prompts once, and provide a one-click button opening `x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture`.
  - **Restart Requirement**: macOS TCC typically requires restarting the application process after Screen Recording permission is granted for the first time before `SCStream` delivers desktop pixels instead of wallpaper-only frames. RemoteX detects this state and displays a clear `"Restart RemoteX to activate Screen Recording"` button.

### 3.2 Accessibility Permission (Remote Input Control)
- **[VERIFIED]**:
  - Check status via `AXIsProcessTrustedWithOptions({ kAXTrustedCheckOptionPrompt: true })`.
  - Deep link button to `x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility`.
  - **Graceful Degradation**: If Screen Recording is granted but Accessibility is denied, RemoteX allows **View-Only** sessions and clearly notifies both Host and Viewer that remote mouse/keyboard control is disabled until Accessibility is enabled.

---

## 4. Input Event Integration (`CoreGraphics`)

- **[VERIFIED]**: Authorized remote input uses `CGEventSourceCreate(kCGEventSourceStateHIDSystemState)` and `CGEventPost(kCGHIDEventTap, event)`.
- **Mouse & Trackpad Events**:
  - `CGEventCreateMouseEvent`: `kCGEventMouseMoved`, `kCGEventLeftMouseDown/Up`, `kCGEventRightMouseDown/Up`, `kCGEventOtherMouseDown/Up` (`CGMouseButton`).
  - `CGEventCreateScrollWheelEvent`: `kCGScrollEventUnitPixel` for smooth pixel-level scrolling across platforms.
  - Note: Coordinates passed to `CGEventCreateMouseEvent` are in **global logical points** (not physical Retina pixels!).
- **Keyboard Events & Cross-OS Modifier Mapping**:
  - `CGEventCreateKeyboardEvent(source, virtualKey: CGKeyCode, keyDown: bool)` + `CGEventSetFlags` (`kCGEventFlagMaskCommand`, `Shift`, `Alternate`, `Control`).
- **Cross-OS Ergonomics (`Windows / Linux Viewer → macOS Host`)**: RemoteX maps generic shortcut modifiers cleanly with a Viewer toggle:
  - *Productivity Mode (Default)*: Windows/Linux `Ctrl` ↔ macOS `Cmd` (`Copy/Paste/Select All`), Windows `Win` / Linux `Super` ↔ macOS `Control` (or `Option` configurable).
  - *Literal Mode*: Physical positional mapping (`Ctrl` → `Control`, `Alt` → `Option`, `Win/Super` → `Command`).
  - **Secure Input Restriction**: **[VERIFIED]** When a macOS password field or Terminal "Secure Keyboard Entry" is active (`IsSecureEventInputEnabled()`), macOS blocks synthetic events into that field by design. RemoteX detects `IsSecureEventInputEnabled()` and surfaces a non-alarming status pill on the Viewer (`"Host has Secure Input active"`).

---

## 5. Multi-Display Support & Retina HiDPI Scaling

- **Display Enumeration**: Combine `CGGetActiveDisplayList` + `SCShareableContent` displays. Obtain logical bounds (`CGDisplayBounds(id)` in points) and backing pixel dimensions (`CGDisplayModeGetPixelWidth` / `Height`) to compute `scale_factor` (typically `2.0` on Retina, `1.0` on standard external monitors).
- **Retina Coordinate Precision**:
  - Capture occurs at **physical pixel resolution** (or configurable 1x/2x bandwidth-saver scale in `SCStreamConfiguration`).
  - Input injection converts Viewer normalized `(nx, ny)` into **logical points**: `x_pt = display.origin_x + nx * display.logical_width`.
- **Dynamic Display Changes**: Register `CGDisplayRegisterReconfigurationCallback` to detect monitor plug/unplug, lid close/clamshell mode, or resolution changes and immediately notify the Viewer and rebuild `SCStream`.

---

## 6. VideoToolbox Evaluation

- **[VERIFIED]**: `VideoToolbox` (`VTCompressionSessionCreate` / `VTDecompressionSessionCreate`) provides hardware-accelerated H.264 and HEVC encoding/decoding across both Intel Macs (Quick Sync) and Apple Silicon (dedicated Media Engines).
- **Key Low-Latency Properties to Configure**:
  - `kVTCompressionPropertyKey_RealTime = kCFBooleanTrue`
  - `kVTCompressionPropertyKey_AllowFrameReordering = kCFBooleanFalse` (zero B-frames for minimal encode/decode latency)
  - `kVTCompressionPropertyKey_MaxKeyFrameInterval` + dynamic `kVTEncodeFrameOptionKey_ForceKeyFrame` for WebRTC PLI/FIR recovery.
  - `kVTCompressionPropertyKey_AverageBitRate` + `DataRateLimits` for WebRTC congestion control.
- **Zero-Copy Advantage**: Passing `CVPixelBuffer` directly from `SCStream` into `VTCompressionSessionEncodeFrame` keeps frame data in `IOSurface` memory on GPU/unified memory, minimizing memory bandwidth.
- **AV1 Note**: **[VERIFIED]** Apple Silicon M3/M4 added hardware AV1 *decoding* only, not hardware AV1 encoding; therefore H.264 remains the primary cross-platform MVP codec (`ADR-005`).

---

## 7. Application Sandboxing, Signing, Notarization & Distribution

### 7.1 Why App Sandbox (Mac App Store) Is Incompatible With MVP
- **[VERIFIED]**: macOS App Sandbox strictly restricts posting synthetic global HID events (`CGEventPost`) across arbitrary third-party applications and complicates system-wide remote support workflows.
- **[PROPOSED] (`ADR-004`)**: Distribute RemoteX **outside** the Mac App Store as a **Developer ID-signed, Hardened Runtime, Apple-Notarized** application bundle inside a `.dmg`. (A Mac App Store view-only client could be evaluated separately post-MVP if desired, but the full Host+Viewer app requires Developer ID distribution.)

### 7.2 Developer ID Signing & Hardened Runtime
- Sign `RemoteX.app` (and all nested helpers/frameworks inside-out) using:
  - Certificate: `Developer ID Application: <Company Name> (<TeamID>)`
  - Flags: `--options runtime --timestamp`
- **Minimal Hardened Runtime Entitlements (`entitlements.plist`)**:
  - `com.apple.security.network.client` / `server` (implicit outside sandbox, explicitly clean).
  - Avoid `com.apple.security.cs.disable-library-validation` and `allow-jit` unless strictly proven required by a signed third-party dylib (WebKit/WKWebView handles its own JIT in helper processes).
  - `Info.plist` **must** include clear usage descriptions: `NSScreenCaptureUsageDescription` (or Screen Recording context) and `NSAppleEventsUsageDescription` if Apple Events are ever used.

### 7.3 Notarization & DMG Distribution
1. Package `RemoteX.app` into a signed Universal2 `.dmg` (`create-dmg` / `hdiutil`) signed with `Developer ID Application`.
2. Submit to Apple Notary Service: `xcrun notarytool submit RemoteX.dmg --keychain-profile ... --wait`.
3. Staple ticket to both `.app` (if distributed in updater `.tar.gz`/`.zip`) and `.dmg`: `xcrun stapler staple RemoteX.dmg`.
4. Verify locally on a clean Gatekeeper test user: `spctl --assess --type execute -vvv /Applications/RemoteX.app`.

### 7.4 Secure Updates on macOS
- Tauri 2's updater downloads the signed `.app.tar.gz` update bundle over HTTPS, verifies the **Ed25519** signature against RemoteX's embedded updater public key, replaces the bundle atomically, and relies on macOS Gatekeeper / Developer ID signature integrity (`codesign --verify --deep --strict`).
- **TCC Continuity Note**: Retaining the exact same `bundleIdentifier` (`io.remotex.desktop`) and `Designated Requirement` (Team ID + Developer ID certificate) across updates preserves the user's granted Screen Recording and Accessibility TCC permissions across upgrades.

---

## 8. Cross-Platform Adapter Conformance & Build Isolation

- **Zero Non-macOS Dependencies**: `crates/remotex-platform-macos` (and optional `swift-shim/` if triggered by `ADR-002`) compiles strictly under `cfg(target_os = "macos")`, keeping Apple frameworks isolated from Windows and Linux builds.
- **9-Way Interoperability (`CROSS_PLATFORM_COMPATIBILITY.md`)**:
  - Converts canonical `[0.0, 1.0]` per-display coordinates to macOS global logical points (`CGEventPost`), isolating Retina `backingScaleFactor` from Windows and Linux Viewers.
  - Translates canonical USB HID keycodes to `CGKeyCode`, applying `Productivity` (`Cmd` ↔ `Ctrl`) or `Literal` modifier mode cleanly across Windows and Linux peers (`PLATFORM_CAPABILITY_MATRIX.md`).
