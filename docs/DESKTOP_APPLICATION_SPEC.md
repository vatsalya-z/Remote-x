# RemoteX — Desktop Application Specification

**Document Version:** 1.0 (Phase 0)  
**Desktop Framework:** Tauri 2 (React + TypeScript + Vite UI / Rust Core)  
**Bundle Identifier:** `io.remotex.desktop`

---

## 1. Architectural Split: Tauri 2 UI vs. Rust Core

The desktop application strictly separates presentation (React/TypeScript inside Tauri 2's system WebView: WebView2 on Windows, WKWebView on macOS, WebKitGTK 4.1 on Linux) from privileged systems operations (Rust engine in `src-tauri/` + workspace crates).

### 1.1 IPC Boundary Rules
1. **Commands (`#[tauri::command]`)**: Request/response control calls from UI to Rust (e.g., `get_device_identity`, `initiate_session`, `respond_to_request`, `toggle_permission`, `start_file_transfer`).
2. **Events (`app.emit`)**: Low-frequency JSON state updates from Rust to UI (`presence_changed`, `incoming_request`, `session_state_changed`, `transfer_progress`, `os_permission_status`).
3. **Binary Channels (`tauri::ipc::Channel<Vec<u8>>`)**: High-throughput binary streams (e.g., encoded/decoded video frames if rendered in WebView, cursor bitmaps) to avoid JSON/Base64 serialization overhead.
4. **Zero Secrets in WebView**: The React UI **never** receives the Ed25519 private key, raw auth refresh tokens (stored in OS keystore), or raw TURN shared secrets.

---

## 2. Rust Workspace Crate Graph & Core Traits

```mermaid
flowchart TD
    Tauri["apps/desktop/src-tauri"] --> Core["crates/remotex-core"]
    Tauri --> Win["crates/remotex-platform-windows"]
    Tauri --> Mac["crates/remotex-platform-macos"]
    Tauri --> Lin["crates/remotex-platform-linux"]

    Core --> Proto["crates/remotex-protocol"]
    Core --> Crypto["crates/remotex-crypto"]
    Core --> Capture["crates/remotex-capture"]
    Core --> Video["crates/remotex-video"]
    Core --> Input["crates/remotex-input"]
    Core --> Clip["crates/remotex-clipboard"]
    Core --> Trans["crates/remotex-transport"]
    Core --> FileTx["crates/remotex-file-transfer"]

    Win --> Capture
    Win --> Video
    Win --> Input
    Win --> Clip
    Win --> Crypto

    Mac --> Capture
    Mac --> Video
    Mac --> Input
    Mac --> Clip
    Mac --> Crypto

    Lin --> Capture
    Lin --> Video
    Lin --> Input
    Lin --> Clip
    Lin --> Crypto
```

### 2.1 Core Trait Contracts (Cross-Platform Abstraction)

```rust
// Conceptual Phase 0 interface contract — refined in Phase 1

pub struct DisplayInfo {
    pub id: u32,
    pub name: String,
    pub is_primary: bool,
    pub origin_x: i32,         // Logical virtual desktop coordinates
    pub origin_y: i32,
    pub logical_width: u32,
    pub logical_height: u32,
    pub physical_width: u32,
    pub physical_height: u32,
    pub scale_factor: f64,     // 1.0 = 96 DPI, 2.0 = 200% / Retina
}

pub enum CapturedFrame {
    CpuBgra {
        width: u32,
        height: u32,
        stride: u32,
        timestamp_us: u64,
        data: Vec<u8>,
    },
    GpuNativeHandle {
        width: u32,
        height: u32,
        timestamp_us: u64,
        // Platform-opaque handle wrapped by platform crate for zero-copy encode
        handle_id: u64,
    },
}

#[async_trait::async_trait]
pub trait ScreenCapturer: Send + Sync {
    async fn list_displays(&self) -> anyhow::Result<Vec<DisplayInfo>>;
    async fn start(&mut self, display_id: u32, target_fps: u32) -> anyhow::Result<()>;
    async fn next_frame(&mut self) -> anyhow::Result<CapturedFrame>;
    async fn stop(&mut self) -> anyhow::Result<()>;
}

pub trait VideoEncoder: Send {
    fn configure(&mut self, width: u32, height: u32, bitrate_bps: u32, fps: u32) -> anyhow::Result<()>;
    fn encode(&mut self, frame: &CapturedFrame, force_keyframe: bool) -> anyhow::Result<EncodedPacket>;
    fn set_bitrate(&mut self, bitrate_bps: u32) -> anyhow::Result<()>;
}

pub trait InputInjector: Send + Sync {
    fn check_permission(&self) -> PermissionState;
    fn inject_mouse(&self, event: NormalizedMouseEvent, display: &DisplayInfo) -> anyhow::Result<()>;
    fn inject_keyboard(&self, event: NormalizedKeyEvent) -> anyhow::Result<()>;
    fn release_all_modifiers(&self) -> anyhow::Result<()>; // Safety hook on disconnect/crash
}

pub trait SecureKeyStore: Send + Sync {
    fn load_or_create_device_key(&self) -> anyhow::Result<DevicePublicIdentity>;
    fn sign_with_device_key(&self, payload: &[u8]) -> anyhow::Result<[u8; 64]>;
    fn store_secret(&self, key: &str, secret: &[u8]) -> anyhow::Result<()>;
    fn read_secret(&self, key: &str) -> anyhow::Result<Option<Vec<u8>>>;
    fn delete_secret(&self, key: &str) -> anyhow::Result<()>;
}
```

---

## 3. Desktop Session State Machine

```mermaid
stateDiagram-v2
    [*] --> Initializing
    Initializing --> Ready: "Keypair & OS Check Ready"
    Initializing --> PermissionRequired: "OS Permission Missing"
    PermissionRequired --> Ready: "User Grants Permission"

    Ready --> RequestingOutbound: "Viewer Connects to 9-digit ID"
    RequestingOutbound --> Negotiating: "Host Approves Request"
    RequestingOutbound --> Ready: "Declined / Timeout / Canceled"

    Ready --> PendingInboundApproval: "Incoming Session Request"
    PendingInboundApproval --> Negotiating: "Host Clicks Accept"
    PendingInboundApproval --> Ready: "Host Declines / 60s Timeout"

    Negotiating --> ActiveSession: "ICE + DTLS + Ed25519 SAS Verified"
    Negotiating --> Ready: "ICE Failed / Canceled"

    ActiveSession --> Reconnecting: "Transient Network Drop (<15s)"
    Reconnecting --> ActiveSession: "ICE Restart Succeeded"
    Reconnecting --> Terminating: "Reconnect Timeout"

    ActiveSession --> Terminating: "User Disconnect / Host Kill Switch / Revoked"
    Terminating --> Ready: "Cleanup Complete & Modifiers Released"
```

---

## 4. Video Pipeline & Rendering Evaluation

### 4.1 Codec Evaluation

| Codec | Hardware Availability (Win 10/11, macOS 13+, Linux) | Software Fallback | Licensing & Complexity | Phase 0 Assessment |
| :--- | :--- | :--- | :--- | :--- |
| **H.264 (AVC Baseline/Main/High)** | **[VERIFIED]** Broad hardware encode/decode across Intel QSV/VA-API, NVIDIA NVENC, AMD AMF/VA-API, and Apple VideoToolbox (Intel + Apple Silicon). | OpenH264 (BSD) or FFmpeg (`libx264` is GPL — avoid for commercial proprietary distribution unless licensed; OpenH264 is BSD-2-Clause). | Zero patent royalties for OpenH264 Cisco binary distribution; OS Media Foundation / VideoToolbox / VA-API leverage system drivers. | **Primary MVP Codec Candidate [PROPOSED]** |
| **VP8 / VP9** | **[VERIFIED]** Broad software support (`libvpx`, BSD-3-Clause); partial hardware decode; inconsistent hardware *encode* on older Windows GPUs and Intel Macs. | `libvpx` (BSD). | Royalty-free, clean licensing. | **Secondary / Software Fallback Candidate [PROPOSED]** |
| **HEVC (H.265)** | Hardware on modern Macs & Win11 GPUs; missing/paid Windows HEVC Video Extension on some Win10 machines. | High CPU cost. | Complex patent licensing. | **Defer to Post-MVP** |
| **AV1** | Decode on M3/M4 & RTX 40 / RX 7000; hardware *encode* missing on M1/M2/M3 Macs and many Win10 laptops. | High CPU cost for real-time 60fps software encode. | Royalty-free. | **Defer to Post-MVP** |

### 4.2 FFmpeg vs. Platform-Native Encoders
- **[PROPOSED]**: Prefer **platform-native hardware encoders** (`Media Foundation IMFTransform` / NVENC-QSV-AMF via D3D11 on Windows; `VideoToolbox VTCompressionSession` on macOS; `VA-API` / `NVENC` on Linux) to achieve zero-copy GPU texture submission where supported and minimal CPU/battery usage.
- **FFmpeg Evaluation**: If FFmpeg is used for software fallback or scaling (`libswscale` / `libavcodec`), it **must** be compiled strictly without `--enable-gpl` / `--enable-nonfree` (LGPL v2.1+ dynamic linking only) or replaced entirely by `openh264` / `libvpx` (`BSD`) + Rust `yuv` SIMD conversion to eliminate LGPL dynamic-linking compliance overhead. **[UNRESOLVED — POC REQUIRED]** in Phase 1.

### 4.3 Tauri 2 Viewer Frame Rendering Pipeline (Phase 1 PoC Gate — `ADR-005`)
Because Tauri 2 renders UI in a WebView, displaying 60fps low-latency video has two viable architectures to benchmark in Phase 1:

1. **Option A — Encoded Bitstream → WebCodecs (`VideoDecoder`) in WebView (`[PROPOSED Primary]`)**:
   - Rust receives H.264/VP9 RTP/WebRTC frames and streams raw NAL units over a binary `tauri::ipc::Channel` to TypeScript.
   - WebView2 (Chromium) and WKWebView (Safari 16.4+ / macOS 13.3+) natively support WebCodecs `VideoDecoder` feeding hardware-accelerated `<canvas>` / `WebGL2` rendering.
   - *Advantage*: Zero decoded-frame copy over IPC (only compressed bitstream crosses IPC), native GPU compositing inside React layout.
   - *Risk*: Must verify macOS 13.0–13.2 WKWebView WebCodecs availability (WebCodecs shipped in Safari 16.4 / macOS 13.3; earlier 13.0–13.2 needs fallback), and **Linux `WebKitGTK 4.1` lacks reliable WebCodecs parity across Ubuntu/Debian/Fedora** (plus NVIDIA DMA-BUF compositor edge cases).
2. **Option B — Rust Native Decode → Shared WebGL2 YUV Texture / Native Child Surface (`[Cross-Platform Universal Candidate]`)**:
   - Rust decodes via VideoToolbox / Media Foundation / VA-API / OpenH264 and renders via WebGL2 YUV canvas upload or native child surface (`NSView` / `HWND` / GTK container) synchronized to React container bounds.
   - *Advantage*: Works uniformly across Windows `WebView2`, macOS 13.0+ `WKWebView`, and Linux `WebKitGTK 4.1` without depending on browser WebCodecs support.
   - *Disadvantage*: Native child views require careful z-order/bounds synchronization beneath HTML modals; raw frame upload to WebGL2 must benchmark copy cost at 1080p60/4K.

**Decision Gate**: Phase 1 PoC #3 & PoC #5 (`DEVELOPMENT_ROADMAP.md`) benchmark Option A vs Option B across Windows 10/11, macOS 13+, and Linux `WebKitGTK 4.1` (Intel/AMD/NVIDIA) before locking `ADR-005`.

---

## 5. Multi-Monitor, DPI, Clipboard & File Transfer UX

### 5.1 Multi-Monitor & Coordinate Normalization
- Host sends `MonitorTopology` (`Vec<DisplayInfo>`) on session connect and whenever OS display configuration changes.
- Viewer tracks which `display_id` is currently focused (or an "Overview / All Monitors" thumbnail switcher).
- Viewer maps mouse pointer position `(x_client, y_client)` inside the video viewport letterbox rect to normalized coordinates `nx ∈ [0.0, 1.0]`, `ny ∈ [0.0, 1.0]` tagged with `display_id`.
- Host converts `(nx, ny, display_id)` back into the target OS coordinate space (physical virtual-desktop normalized `[0..65535]` on Windows `SendInput`; logical point coordinates `origin + n * logical_size` on macOS `CGEvent`; PipeWire/Wayland logical stream region or X11 `XRandR` screen coordinates on Linux).

### 5.2 Clipboard Sharing & Safety
- Active only when Host `clipboard` permission toggle is ON.
- Maximum payload limits enforced before serialization: **1 MiB** for UTF-8 text, **10 MiB** for PNG/DIB bitmap images.
- File-list clipboard formats (`CF_HDROP`, `NSFilenamesPboardType`, `text/uri-list`) are **stripped** in MVP to prevent unexpected silent file exfiltration; users use explicit File Transfer UI.
- Loop Guard: `ClipboardEngine` stores `last_remote_hash` with a 1500 ms TTL; OS clipboard change notifications matching `last_remote_hash` are ignored.
- Wayland Degraded Mode: When a Linux Wayland compositor lacks `org.freedesktop.portal.Clipboard`, the UI surfaces a clear `"Focused/manual clipboard sync only"` indicator rather than failing silently.

### 5.3 File Transfer Engine (`crates/remotex-file-transfer`)
- Runs over the `file-transfer` SCTP DataChannel with explicit `FileOffer` → `FileAccept/Reject` → `FileChunk(offset, 64 KiB)` → `FileComplete(sha256)` state machine.
- Receiver enforces strict filename sanitization (`Path::file_name()`, stripping control characters, rejecting `..` or absolute paths, appending `(1)` on collision).
- Backpressure: Maximum 8 in-flight unacknowledged chunks (512 KiB window) per transfer, plus SCTP `bufferedAmount` checks so real-time input/video never stalls.

---

## 6. Local Storage, Settings & Post-MVP Service Evolution

### 6.1 Local Persistence
- **OS Secure Storage** (`SecureKeyStore`): Ed25519 private key, user refresh token, local MFA device trust secret.
- **Local SQLite (`<app_data_dir>/remotex.db`, SQLite WAL mode)**: Non-sensitive preferences (last codec mode, window bounds, recent connection history cache, UI theme). Never stores credentials.

### 6.2 Process Model Evolution (`ADR-014`)
- **MVP**: Single interactive desktop process (`RemoteX.exe` / `RemoteX.app` / `remotex-desktop`) running inside the active user's desktop session. This satisfies interactive consent, avoids premature service complexity, and keeps TCC/UAC/XDG Portal behavior straightforward.
- **Post-MVP (Unattended Access)**: Splits into a privileged background service (`RemoteXService` on Windows in Session 0; `io.remotex.daemon` `LaunchDaemon` on macOS; `remotexd` `systemd` service on Linux where display-manager/Wayland constraints allow—see `LINUX_NATIVE_SPEC.md`) spawning per-session unprivileged capture/input helpers inside the active user session via authenticated local IPC (Named Pipe with ACL / Unix domain socket with peer UID verification).
