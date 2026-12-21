# RemoteX — Linux Native Engineering Specification

**Document Version:** 1.0 (Phase 0)  
**Target Distributions (MVP):** Ubuntu 24.04 LTS & 22.04 LTS, Debian 12 (Bookworm) & 13 (Trixie), Fedora 40 / 41+  
**Primary Architecture:** `x86_64-unknown-linux-gnu` (`aarch64-unknown-linux-gnu` evaluated for ARM64 Linux workstations)  
**Primary Systems Language:** Rust (`crates/remotex-platform-linux`) — strictly isolated via Cargo `cfg(target_os = "linux")`

---

## 1. Distribution & Desktop Environment Scope

Linux is a **first-class MVP target** alongside Windows and macOS (`ADR-017`). Because Linux desktop environments span two fundamentally different display protocols (**Wayland** and **X11**), RemoteX never assumes they share capture, input, or clipboard APIs.

### 1.1 Supported Distributions & Package Baselines

| Distribution | Supported Versions | Default Display Server | Portal / Input Baseline |
| :--- | :--- | :--- | :--- |
| **Ubuntu** | 24.04 LTS (Noble), 22.04 LTS (Jammy) | Wayland (GNOME default); X11 option | 24.04: `xdg-desktop-portal` 1.18 + GNOME 46 (`libei` supported). 22.04: Portal 1.14 + GNOME 42 (D-Bus portal input fallback). |
| **Debian** | Debian 12 (Bookworm), Debian 13 (Trixie) | Wayland (GNOME default) / X11 | Debian 12: GNOME 43 / Plasma 5.27 (D-Bus portal input fallback). Debian 13: modern `libei` portal support. |
| **Fedora** | Fedora 40, Fedora 41+ | Wayland (GNOME 46/47 & KDE Plasma 6) | Full `ScreenCast` + `RemoteDesktop` + `ConnectToEIS` (`libei`) across GNOME and KDE Plasma 6.1+. |

### 1.2 Desktop Environment Compatibility

| Desktop Environment | Session Mode | Phase 0 Design Status | Notes |
| :--- | :--- | :--- | :--- |
| **GNOME (Mutter + `xdg-desktop-portal-gnome`)** | Wayland & X11 | **[MVP DESIGN TARGET]** | Primary Wayland target; supports `ScreenCast`, `RemoteDesktop`, `persist_mode` restore tokens, and `libei` (GNOME 45+). |
| **KDE Plasma (KWin + `xdg-desktop-portal-kde`)** | Wayland & X11 | **[MVP DESIGN TARGET]** | Primary KDE target; supports `ScreenCast` & `RemoteDesktop`; `libei` (`ConnectToEIS`) added in Plasma 6.1+, D-Bus portal input on Plasma 5.27/6.0. |
| **XFCE / MATE / Cinnamon** | X11 | **[PARTIAL / BEST-EFFORT]** | Supported via X11 adapter (`x11rb`); not primary Wayland targets. |
| **wlroots (Sway / Hyprland) & Cosmic** | Wayland | **[UNSUPPORTED FOR MVP]** | Portal `RemoteDesktop` / `libei` support varies across `xdg-desktop-portal-wlr` / custom compositors; deferred until validated. |

---

## 2. Dual Display-Server Adapter Architecture (`crates/remotex-platform-linux`)

At startup, `remotex-platform-linux` inspects `XDG_SESSION_TYPE`, `WAYLAND_DISPLAY`, and `DISPLAY` to instantiate the matching internal backend behind the shared `ScreenCapturer`, `InputInjector`, `ClipboardProvider`, and `PermissionChecker` traits:

```mermaid
flowchart TD
    Core["remotex-core (OS-Agnostic Traits)"] --> Detect["Session Detector\n(XDG_SESSION_TYPE / WAYLAND_DISPLAY / DISPLAY)"]

    Detect -->|"wayland"| WL["Wayland Backend"]
    Detect -->|"x11"| X11["X11 Backend (x11rb)"]

    WL --> Portal["XDG Desktop Portal (ashpd / zbus)\nScreenCast + RemoteDesktop + Clipboard"]
    WL --> PW["PipeWire Capture (pipewire-rs)\nDMA-BUF / MemFd Streams"]
    WL --> EIS["Input: libei / reis (Primary)\nOR Portal D-Bus Notify* (Fallback)"]

    X11 --> XShm["Capture: MIT-SHM + XDamage\n+ XFixes Cursor + XRandR"]
    X11 --> XTest["Input: XTest + XKB"]
    X11 --> XClip["Clipboard: X11 Selection + XFixes"]
```

---

## 3. Wayland Native Implementation

### 3.1 XDG Desktop Portal (`org.freedesktop.portal.*`)
- **[VERIFIED OS API]**: Wayland compositors prohibit unprivileged applications from reading arbitrary screen buffers or injecting global input directly. RemoteX communicates over session D-Bus (via Rust `ashpd` / `zbus`) with:
  - `org.freedesktop.portal.RemoteDesktop`: Requests combined screen-cast + pointer/keyboard control authorization (`SelectDevices` + `Start`).
  - `org.freedesktop.portal.ScreenCast`: Used when the Host permits **View-Only** mode (`SelectSources` + `Start`).
- **User Consent & Restore Tokens**:
  - Starting a capture/control session invokes the native GNOME/KDE system consent dialog where the user explicitly selects which monitor(s) to share and confirms remote input.
  - RemoteX **never** attempts to bypass portal dialogs or run with root privileges to read `/dev/input/*` or `/dev/dri/*`.
  - When supported (`persist_mode = 2`), RemoteX may request an opaque portal `restore_token` (stored in Secret Service) only for same-user convenience if explicitly opted in; revoking permission in GNOME/KDE Settings immediately invalidates it.

### 3.2 PipeWire Screen Capture (`pipewire-rs`)
- **[VERIFIED OS API]**: Upon portal `Start` approval, the portal returns a PipeWire file descriptor (`OpenPipeWireRemote`) and one or more PipeWire `node_id`s (one stream per shared monitor or virtual workspace).
- **Buffer Negotiation (`[REQUIRES PHASE 1 POC]`)**:
  - Negotiate `SPA_DATA_DmaBuf` first for zero-copy GPU texture ingest into VA-API / NVENC encoders, falling back cleanly to `SPA_DATA_MemFd` / `MemPtr` (`BGRx` / `BGRA` / `NV12`) when DMA-BUF modifiers do not match or inside VMs.
  - Extract embedded PipeWire cursor metadata (`SPA_META_Cursor`) so cursor shape/movement updates smoothly without full-frame redraws.
- **Stream Loss / Revocation**: If the user clicks the GNOME/KDE top-bar "Stop Sharing" indicator, PipeWire closes the stream (`PW_STREAM_STATE_UNCONNECTED`); RemoteX detects this immediately, releases modifiers, and ends or transitions the session cleanly.

### 3.3 Wayland Remote Input (`libei` / `reis` + Portal D-Bus Fallback)
- **[VERIFIED OS API]**:
  1. **Primary Modern Path (`libei` / EIS — Emulated Input)**: On `RemoteDesktop` portal v2 (`ConnectToEIS` supported on GNOME 45+ / Ubuntu 24.04 / Fedora 40+ and KDE Plasma 6.1+), the portal returns a pre-authorized Unix socket FD to the compositor's Emulated Input Server (EIS). RemoteX connects using a pure-Rust EIS client (`reis` crate) or `libei` binding, delivering low-latency `evdev`-style relative/absolute pointer, smooth scroll, and keyboard scancodes without D-Bus per-event overhead.
  2. **Automatic Compatibility Fallback (Ubuntu 22.04 / Debian 12 / Plasma 5.27–6.0)**: When `ConnectToEIS` is unavailable (`version < 2` or `NotSupported`), RemoteX automatically falls back to D-Bus `org.freedesktop.portal.RemoteDesktop` calls (`NotifyPointerMotionAbsolute`, `NotifyPointerButton`, `NotifyPointerAxis`, `NotifyKeyboardKeycode`) using the active `stream` mapping.
- **Explicit Prohibition**: RemoteX **never** uses `/dev/uinput`, `ydotool`, `dotool`, or `sudo`/SUID helpers to inject input.

### 3.4 Wayland Clipboard Reality (Honest Limitation)
- **[VERIFIED OS LIMITATION]**: Standard Wayland security prevents background applications without active window focus from reading or writing the global clipboard silently.
- **Evaluation (`[REQUIRES PHASE 1 POC]`)**:
  - `org.freedesktop.portal.Clipboard` (available in newer `xdg-desktop-portal` 1.18+ + GNOME 46+ / mutter) enables authorized clipboard access within an active `RemoteDesktop` session.
  - Where `org.freedesktop.portal.Clipboard` is unavailable (e.g., Debian 12, Ubuntu 22.04, some KDE builds), clipboard sync is marked **`[PARTIAL / DEGRADED]`** and operates only via explicit Viewer/Host focus-triggered sync or manual "Send Clipboard" action—never failing silently.

---

## 4. X11 Native Implementation (`x11rb`)

When `XDG_SESSION_TYPE=x11` (or `WAYLAND_DISPLAY` is absent and `DISPLAY` is set), RemoteX runs the X11 adapter using pure-Rust **`x11rb`**:

- **Screen Capture**: `MIT-SHM` (`XShmGetImage`) paired with `XDamage` (`XDamageReportBoundingBox`) to capture changed screen regions efficiently without copying idle pixels, plus `XFixesGetCursorImage` for cursor shapes.
- **Multi-Monitor & DPI**: `XRandR` (`XRRGetScreenResourcesCurrent` / `XRRGetOutputInfo`) enumerates monitors, negative virtual offsets, rotation, and live hotplug (`RRScreenChangeNotify`). DPI scale is read from `Xft.dpi` / `XRandR` physical mm heuristics.
- **Input Control**: `XTest` (`xtest::fake_input`) injects pointer motion, clicks, scroll buttons (4/5/6/7), and key events mapped cleanly via `XKB` (`xkbcommon`) keycode tables.
- **Clipboard**: Standard X11 `CLIPBOARD` atom ownership & `XFixesSelectSelectionInput` notifications.
- **X11 Security Notice**: Because X11 provides no OS-enforced permission prompt for screen capture or `XTest`, RemoteX enforces **mandatory interactive Host Approval UI, persistent Host HUD, and local kill-switch** inside the application core (`SECURITY_THREAT_MODEL.md`).

---

## 5. Multi-Monitor, Fractional Scaling & Hardware Video

### 5.1 Multi-Monitor & Fractional Scaling
- **Wayland**: Compositors (especially GNOME and KDE with `125%` / `150%` fractional scaling enabled) report logical stream positions/sizes via the Portal `streams` dictionary (`position`, `size`) while PipeWire video buffers may carry physical or scaled pixel dimensions (`size` metadata). RemoteX tracks both `(logical_rect, buffer_width, buffer_height)` per PipeWire `node_id` so normalized `(nx, ny)` Viewer coordinates map accurately to `NotifyPointerMotionAbsolute` / `ei_device` stream regions.
- **X11**: `XRandR` exposes pixel rectangles directly; mixed-DPI X11 setups rely on logical virtual screen coordinates.

### 5.2 Hardware Video Encoding & Decoding Evaluation (`[REQUIRES PHASE 1 POC]`)
- **Intel / AMD GPUs**: **VA-API** (`libva` / `gstreamer` avoided—prefer direct `libva` FFI or `cros-libva` Rust bindings) for low-latency H.264 hardware encode/decode.
- **NVIDIA GPUs**: **NVENC / NVDEC** (noting Wayland + NVIDIA proprietary driver DMA-BUF/explicit-sync caveats on older drivers <555, requiring MemFd fallback testing).
- **Software Fallback**: **OpenH264 / `libvpx` (BSD)** when VA-API/NVENC is unavailable (e.g., VMs, headless-like virtual framebuffers), avoiding GPL `x264`.

### 5.3 Tauri 2 Linux WebView (`WebKitGTK 4.1`) Constraint
- **[VERIFIED OS CONSTRAINT]**: Tauri 2 on Linux uses **WebKitGTK (`webkit2gtk-4.1`)**, unlike Chromium `WebView2` on Windows or modern Safari `WKWebView` on macOS.
- WebKitGTK's WebCodecs `VideoDecoder` availability is inconsistent/missing across Ubuntu 22.04/24.04, Debian 12, and Fedora, and WebKitGTK has known NVIDIA Wayland DMA-BUF compositing bugs (`WEBKIT_DISABLE_DMABUF_RENDERER` edge cases).
- **Impact**: Phase 1 PoC #3 & PoC #5 **must** validate a unified Rust-side decode or WebGL2/native surface rendering path that works reliably inside `WebKitGTK 4.1` without depending on browser WebCodecs.

---

## 6. Secure Storage, Packaging & Post-MVP Unattended Reality

### 6.1 Secure Local Storage
- Uses **Freedesktop Secret Service (`org.freedesktop.secrets`)** via pure-Rust **`oo7`** (communicating with GNOME Keyring or KDE KWallet).
- **No Plaintext Fallback**: If the keyring is locked or unavailable, RemoteX prompts the user to unlock their session keyring rather than silently saving Ed25519 private keys or refresh tokens in plaintext JSON/SQLite.

### 6.2 Packaging, Dependencies & Updates
- **Cargo Isolation**: All Linux crates (`pipewire`, `ashpd`, `zbus`, `reis`, `x11rb`, `oo7`, `libva`) are declared strictly under `[target.'cfg(target_os = "linux")'.dependencies]` in `Cargo.toml` so Windows and macOS toolchains never pull Linux headers.
- **Distribution Formats**:
  1. **`.deb` (Ubuntu / Debian)** + GPG-signed APT repository (`apt`): Declares runtime dependencies (`libwebkit2gtk-4.1-0`, `libpipewire-0.3-0`, `libxkbcommon0`, `libva2`, `xdg-desktop-portal`).
  2. **`.rpm` (Fedora)** + GPG-signed DNF repository (`dnf`): Declares `webkit2gtk4.1`, `pipewire-libs`, `libxkbcommon`, `libva`, `xdg-desktop-portal`.
  3. **AppImage**: Portable single-file distribution with Tauri 2 Ed25519 auto-update support (note: Ubuntu 24.04 requires documenting `libfuse2t64` prerequisite and careful `glibc`/WebKitGTK ABI bundling).
  4. **Flatpak (Post-MVP / Evaluated)**: Strong sandboxing + clean portal integration, evaluated once auto-update/repo cadence stabilizes.

### 6.3 Post-MVP Unattended Access Reality on Linux
- Unattended access (`POST-01`) is **Post-MVP** on all OSes. On Linux specifically, Wayland desktop sessions bind portals (`ScreenCast`/`RemoteDesktop`) to an **unlocked active graphical user session**—pre-login GDM/SDDM lock-screen capture over Wayland portals is generally **not supported** across stock distros (`[UNSUPPORTED — OS LIMITATION]` without distro/compositor-specific headless or X11 display-manager support). RemoteX will document this OS boundary honestly rather than using insecure workarounds.
