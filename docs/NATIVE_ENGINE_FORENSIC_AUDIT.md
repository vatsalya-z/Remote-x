# RemoteX Native Engine — Complete Forensic Implementation Audit

- **Audit Date:** 2026-12-19
- **Audit Mode:** Strict **Read-Only** (zero source, Tauri, or config files modified)
- **Host Environment Observed:** macOS `26.6.2` (Build `25G83`, Darwin `25.6.0`), Apple M1 (`arm64`, 8 cores, 8 GiB RAM), `rustc 1.100.1`, Clang `2100.1.1.101`, Coturn `4.19.2`. No Windows or Linux hosts available.
- **Forensic Standard:** Rust traits, DTO structs, stub methods, comments, and successful compilation are **NOT** counted as working native implementations.

---

## 1. Executive Forensic Summary & Honest Verdict

RemoteX's native Rust codebase is cleanly partitioned into **two completely separate worlds** that must never be conflated:

1. **Production Cargo Workspace & Tauri 2 Binary** ([Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/Cargo.toml) — 13 workspace members, `[workspace.lints.rust] unsafe_code = "forbid"`):
   - **Actually Working Native Code Today:**
     - Ed25519 cryptography, `OsRng`, `ZeroizeOnDrop`, Device Proof-of-Possession signing/verification, `ADR-007` SDP fingerprint attestation & 6-char SAS ([crates/crypto/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/crypto/src/lib.rs)).
     - Persistent Device Identity manager (`load_or_create`, `rotate_key`, `revoke`, `reprovision_after_revocation`) with strict no-plaintext-fallback error mapping ([crates/device-identity/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/device-identity/src/lib.rs)).
     - **macOS Apple Keychain** persistent secret storage ([native/macos/src/keychain.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/keychain.rs), `security-framework = "3"`), **live-tested on Apple M1**.
     - Privacy-minimised local CPU / RAM / system-volume / OS health telemetry ([crates/diagnostics/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/diagnostics/src/lib.rs), `sysinfo 0.40.5`), **live-tested on Apple M1**.
   - **NOT Working / Missing in Production Tauri Binary Today:**
     - **Zero** native screen capture (`crates/capture` is a stub and is **not even a dependency** of `native/*` or `apps/desktop/src-tauri`).
     - **Zero** H.264 video encoding or decoding (`crates/video` does not exist).
     - **Zero** remote keyboard or mouse injection (`crates/input` is a stub and is **not even a dependency** of `native/*` or `apps/desktop/src-tauri`).
     - **Zero** WebRTC P2P media transport or Rust STUN/TURN client (`crates/transport` does not exist).
     - **Zero** Windows DPAPI/CredMan or Linux Secret Service (`oo7`) keystore implementations (`WindowsKeyStore` and `LinuxKeyStore` always return `Err(CoreError::KeyringUnavailable)`).
     - **Zero** clipboard sync (`crates/clipboard` missing) or P2P file transfer (`crates/file-transfer` missing).
     - **Zero** native HTTP/WebSocket control-plane client inside Rust/Tauri calling `/api/v1/devices/register` or `/v1/ws`.

2. **Standalone Unintegrated Phase 1 PoC Crates (`pocs/*`)**:
   - **NOT** members of the root `Cargo.toml` workspace and **NOT** linked into `apps/desktop/src-tauri`.
   - Real hardware execution on Apple M1 exists **only** for:
     - `poc-01-macos-media`: VideoToolbox HW H.264 encode/decode (synthetic `IOSurface` NV12 frames) + `CGPreflightScreenCaptureAccess()` permission check (live `SCStream` blocked by headless terminal TCC).
     - `poc-03-cross-webview-video`: macOS `WKWebView` `WebCodecs VideoDecoder` (`h264HwSupported: true`) + WebGL2 NV12 shader (`0.60 ms` @ 1080p60) + Rust IPC/copy micro-benchmark.
     - `poc-04-webrtc-eval`: `webrtc-rs 0.12` and `str0m 0.7` loopback P2P + 5 SCTP DataChannels + `ADR-007` tamper check + local `Coturn 4.19.2` STUN & forced TURN-UDP (`turns://` rejected self-signed cert).
   - `poc-02-windows-media` and `poc-05-linux-media` compile out their OS-specific code on macOS (`BLOCKED_NON_WINDOWS_HOST` / `BLOCKED_NON_LINUX_HOST`) and have **never executed on Windows or Linux hardware**.

### Master Forensic Matrix (All 10 Capabilities)

| # | Capability | Production Workspace (`crates/*`, `native/*`, `src-tauri`) | Isolated PoCs (`pocs/*`) | Executed on Real Hardware? |
| :- | :--- | :--- | :--- | :--- |
| 1 | **Native Screen Capture** | **Stubbed** (`StubScreenCapturer` / `NotImplemented`) | macOS: Real `SCStream` (TCC-blocked); Win: DXGI real / WGC probe-only; Linux: **Probe-only** (no stream code) | **No** (Win/Linux never run; macOS blocked by TCC `-10`) |
| 2 | **Hardware H.264 Enc/Dec** | **Missing** (no `crates/video`) | macOS: **Real VT enc+dec**; Win: `MFTEnumEx` enum-only; Linux: **CLI probe-only** (`vainfo`/`nvidia-smi`) | **macOS M1 only** (synthetic NV12); Win/Linux **No** |
| 3 | **Remote Keyboard & Mouse** | **Stubbed** (`StubInputController` / `NotImplemented`) | **Missing** across all 3 OSes (zero `SendInput`/`CGEvent`/`libei`/`XTest` code) | **No** |
| 4 | **WebRTC P2P Transport** | **Missing** (no `crates/transport`; state enum only) | **Real** (`webrtc-rs 0.12` vs `str0m 0.7`, synthetic RTP + 5 DCs) | **Loopback M1 only** (no WAN / real video) |
| 5 | **STUN & TURN Connectivity** | **Missing** in Rust (server HMAC lives in NestJS API) | **Real** (`webrtc-rs` + local `Coturn 4.19.2` STUN & TURN-UDP; `turns://` self-signed fail) | **Loopback M1 only** (CA-signed `turns://:443` untested) |
| 6 | **Device Identity & Keystore** | **Real on macOS** (`MacOsKeychainStore`); **Stubbed** on Win/Linux | N/A (implemented directly in production crates) | **Yes — macOS M1 Keychain live HIL (`0.20s`)** |
| 7 | **Multi-Monitor Support** | **Stubbed** (`DisplayDescriptor` struct only) | macOS: `firstObject` only; Win: `EnumOutputs` (unrun); Linux: `XRandR` (unrun) | **No** |
| 8 | **DPI & Negative Coords** | **Missing** (struct fields + `[0.0, 1.0]` check only) | Win/Linux store signed `left/top` (`i32`/`i16`); zero DPI/virtual-desk transform math | **No** |
| 9 | **Linux Wayland & X11** | **Stubbed** (env-var detection + static strings only) | **Probe-only** (`ashpd`, `pipewire-0` path, `x11rb` ext check); deps target-gated | **No** (no Linux host) |
| 10 | **Native Permissions** | **Stubbed** (`granted: None` static lists; `Unknown`) | macOS: **Real** `CGPreflightScreenCaptureAccess`; no `AXIsProcessTrusted`, UIPI, or Portal consent | **macOS Screen Recording preflight only** |

---

## 2. Tauri 2 Native Integration Audit (`apps/desktop/src-tauri`)

### Audited Files
- [apps/desktop/src-tauri/Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/Cargo.toml)
- [apps/desktop/src-tauri/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/src/lib.rs)
- [apps/desktop/src-tauri/tauri.conf.json](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/tauri.conf.json)
- [apps/desktop/src-tauri/entitlements.plist](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/entitlements.plist)
- [apps/desktop/src-tauri/capabilities/default.json](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/capabilities/default.json)

### Registered `#[tauri::command]` Handlers (All 8)
| Command | Backing Implementation | Real Native Action? |
| :--- | :--- | :--- |
| `get_system_info` | `active_platform_adapter()` + `detect_host_os()`/`detect_cpu_arch()` | Static metadata + Linux env-var display-server detection only |
| `get_device_identity` | `DeviceIdentityManager::load_or_create()` + `active_key_store()` | **Yes on macOS** (Apple Keychain); returns `keyring_unavailable` on Win/Linux |
| `get_preview_device_id` | Alias wrapping `get_device_identity()` | Same as above |
| `rotate_device_key` | `DeviceIdentityManager::rotate_key()` | **Yes on macOS**; fails on Win/Linux |
| `revoke_device_identity` | `DeviceIdentityManager::revoke()` | **Yes on macOS**; fails on Win/Linux |
| `get_connection_status` | Fresh `SessionStateMachine::default().state()` | Always returns `phase_2_1_identity`, `remote_connections_implemented: false` |
| `request_remote_connection` | `DeviceId::parse(&target_device_id)` | **Stub** — validates 9-digit format only, returns `accepted: false, code: "NOT_IMPLEMENTED"` |
| `collect_health_snapshot` | `tauri::async_runtime::spawn_blocking` -> `remotex_diagnostics::collect_health_snapshot` | **Yes** (CPU/RAM/disk/OS/uptime via `sysinfo 0.40.5`; marks network/capture/encode `unavailable`) |

### Structural Wiring Gaps Observed
1. **`crates/capture` and `crates/input` are orphaned:** Neither crate appears in `[workspace.dependencies]` of root [Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/Cargo.toml), in `native/{windows,macos,linux}/Cargo.toml`, or in `apps/desktop/src-tauri/Cargo.toml`.
2. **Missing crates:** `crates/video`, `crates/transport`, `crates/clipboard`, and `crates/file-transfer` do not exist.
3. **No Control-Plane Bridge in Rust:** No Tauri command invokes `DeviceIdentityManager::sign_pop_challenge` or `attest_sdp_fingerprint`, registers the device with `/api/v1/devices/register`, or opens a native WebSocket client to `ws://.../v1/ws`.
4. **Entitlements & Capabilities:** [entitlements.plist](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/entitlements.plist) sets `com.apple.security.app-sandbox = false`, `com.apple.security.device.audio-input = false`, `com.apple.security.network.client = true`. [capabilities/default.json](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/capabilities/default.json) grants only `core:default`.

---

## 3. Fresh Audit Verification Logs (Executed 2026-12-19)

All checks ran read-only against the unmodified workspace:

```text
cargo check --offline --workspace
  -> Finished `dev` profile [unoptimized + debuginfo] target(s) in 2.74s (exit 0)

cargo clippy --offline --workspace --all-targets -- -D warnings
  -> Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.58s (exit 0)

cargo test --offline --workspace
  -> 28 passed; 0 failed; 1 ignored (macos_keychain_live_identity_lifecycle)
     Breakdown: capture(1), common(1), core(2), crypto(5), desktop(3),
                device-identity(5), diagnostics(3), input(2), native-linux(1),
                native-macos(1 + 1 ignored), native-windows(1), platform(1), session(2)

cargo test --offline -p remotex-native-macos -- --ignored   (unsandboxed IPC)
  -> test keychain::tests::macos_keychain_live_identity_lifecycle ... ok
  -> 1 passed; 0 failed; 1 filtered out; finished in 0.20s

PoC Manifest Compile Checks (all exit 0 on macOS arm64):
  pocs/poc-01-macos-media/Cargo.toml                    -> 6.04s
  pocs/poc-02-windows-media/Cargo.toml                  -> 0.15s (Windows cfg compiled out)
  pocs/poc-03-cross-webview-video/decode-bench/Cargo.toml -> 4.64s
  pocs/poc-04-webrtc-eval/Cargo.toml                    -> 1m 06s
  pocs/poc-05-linux-media/Cargo.toml                    -> 0.26s (Linux cfg compiled out)
```

---

## 4. Capability-by-Capability Forensic Audit

### 4.1 Native Screen Capture (Windows, macOS, Linux)

- **Source Files & Locations:**
  - Production: [crates/capture/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/capture/src/lib.rs), [native/windows/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/lib.rs), [native/macos/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/lib.rs), [native/linux/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/lib.rs).
  - PoCs: [macos_media_shim.m](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-01-macos-media/native/macos_media_shim.m#L337-L513), [dxgi.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/dxgi.rs), [wgc.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/wgc.rs), [wayland.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/src/wayland.rs), [x11.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/src/x11.rs).
- **Actual Native APIs Used:**
  - Production: **None** (returns `CoreError::NotImplemented`).
  - PoC #1 (macOS): `SCShareableContent`, `SCContentFilter`, `SCStreamConfiguration`, `SCStream`, `SCStreamOutput` (`CMSampleBufferGetImageBuffer`), `CGPreflightScreenCaptureAccess`.
  - PoC #2 (Windows, `#[cfg(windows)]`): `CreateDXGIFactory1`, `ID3D11Device`, `IDXGIOutput1::DuplicateOutput`, `AcquireNextFrame`, `ReleaseFrame`. `wgc.rs` calls **only** `GraphicsCaptureSession::IsSupported()`.
  - PoC #5 (Linux, `#[cfg(target_os = "linux")]`): `ashpd::desktop::screencast::Screencast::new()` (proxy construction check only), `pipewire-0` socket path check, `x11rb` extension presence checks + `randr::get_monitors`.
- **Implementation Classification:**
  - Production: **Stubbed**.
  - PoC #1 (macOS): **Real** (capture-to-encode Objective-C shim).
  - PoC #2 (Windows): **Partial Real (DXGI) / Probe-Only (WGC)** — no WGC capture pool exists.
  - PoC #5 (Linux): **Probe-Only** — zero `pw_stream`, DMA-BUF/MemFd read, or X11 `shm::get_image`/`XDamage` frame capture code exists.
- **Compiles?** Production: Yes (`cargo check`). PoCs #1/#2/#5: Yes on macOS (`#2` and `#5` compile out OS modules).
- **Unit Tests:** Production `crates/capture`: 1 stub test (`stub_capturer_honestly_reports_not_implemented`). PoCs: 0 live capture unit tests.
- **Integration Tests:** None.
- **Executed on Actual Hardware?** **No** for all 3 OSes (macOS live `SCStream` blocked by TCC in headless shell; Windows and Linux never run on native hardware).
- **Test Logs & Benchmark Evidence:** PoC #1 `--mode live` returned `exit_code: -10` (`CGPreflightScreenCaptureAccess() == false`). PoC #2 returned `BLOCKED_NON_WINDOWS_HOST`. PoC #5 returned `BLOCKED_NON_LINUX_HOST`. See [POC_01](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_01_MACOS_MEDIA_PIPELINE.md), [POC_02](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_02_WINDOWS_MEDIA_PIPELINE.md), [POC_05](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_05_LINUX_PIPELINE.md).
- **Remaining Implementation Gaps:** No `next_frame()` / bounded backpressure queue in `ScreenCapturer` trait; no `native/{macos,windows,linux}` adapter wiring; macOS captures `displays.firstObject` only and lacks 30-min live soak + Intel check; Windows lacks WGC `Direct3D11CaptureFramePool` capture loop and `DXGI_ERROR_ACCESS_LOST` auto-reinit; Linux lacks complete PipeWire & X11 frame capture implementations.

---

### 4.2 Hardware H.264 Encoding and Decoding

- **Source Files & Locations:**
  - Production: **None** (`crates/video` does not exist).
  - PoCs: [macos_media_shim.m](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-01-macos-media/native/macos_media_shim.m#L100-L249), [d3d11_convert.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/d3d11_convert.rs), [mf_encode.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/mf_encode.rs), [codecs.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/src/codecs.rs), [wkwebview_probe.swift](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-03-cross-webview-video/wkwebview-probe/wkwebview_probe.swift).
- **Actual Native APIs Used:**
  - Production: **None**.
  - PoC #1 (macOS): `VTCompressionSessionCreate` (`kCMVideoCodecType_H264`, HW acceleration enabled, `RealTime`, `AllowFrameReordering=false`, `H264_Main_AutoLevel`), `VTDecompressionSessionCreate`, `CVPixelBufferPoolCreate` (`IOSurface`-backed `420YpCbCr8BiPlanarVideoRange`).
  - PoC #3 (macOS `WKWebView`): `VideoDecoder.isConfigSupported` (`WebCodecs`), WebGL2 `R8`/`RG8` NV12 shader.
  - PoC #2 (Windows, `#[cfg(windows)]`): `ID3D11VideoDevice` / `VideoProcessorBlt` (`BGRA -> NV12`); `MFStartup` + `MFTEnumEx` (`MFT_ENUM_FLAG_HARDWARE`). **Zero `IMFTransform` encode/decode calls.**
  - PoC #5 (Linux, `#[cfg(target_os = "linux")]`): Shell calls to `vainfo`, `nvidia-smi`, and `read_dir("/dev/dri")`. **Zero `libva`, NVENC, FFmpeg, or OpenH264 APIs.**
- **Implementation Classification:**
  - Production: **Missing**.
  - PoC #1 & #3 (macOS): **Real** (synthetic NV12 benchmark).
  - PoC #2 (Windows): **Partial Real (`VideoProcessorBlt`) / Enumeration-Only (`MFTEnumEx`)**.
  - PoC #5 (Linux): **Probe-Only**.
- **Compiles?** Production: N/A (missing). PoCs: Yes (`poc-01`, `poc-02`, `poc-03/decode-bench`, `poc-05` all exit `0`).
- **Unit Tests:** PoC #1 has 1 hardware test (`videotoolbox_encodes_and_decodes_1080p_frames_on_apple_hardware`, reported passed in `POC_01` doc). Production: 0.
- **Integration Tests:** None (not wired into WebRTC or Tauri).
- **Executed on Actual Hardware?** **macOS Apple M1 only** (`UsingHardwareAcceleratedVideoEncoder = true`, `UsingHardwareAcceleratedVideoDecoder = true`, `WKWebView h264HwSupported = true`). Windows & Linux: **No**.
- **Test Logs & Benchmark Evidence** (recorded in [POC_01](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_01_MACOS_MEDIA_PIPELINE.md#L62-L68) and [POC_03](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_03_CROSS_WEBVIEW_VIDEO.md#L34-L68)):
  - **720p30 (3 Mbps, 5.01s):** `29.96 fps`, `150/150/0` dropped, avg enc `5.95 ms` (p95 `6.31 ms`), avg dec `2.44 ms`, CPU `3.45%`, peak RSS `29.72 MB`.
  - **1080p30 (6 Mbps, 5.01s):** `29.97 fps`, `150/150/0` dropped, avg enc `11.87 ms` (p95 `12.86 ms`), avg dec `3.49 ms`, CPU `4.20%`, peak RSS `29.55 MB`.
  - **1080p60 (8 Mbps, 15.01s):** `59.97 fps`, `900/900/0` dropped, avg enc `8.95 ms` (p95 `12.69 ms`, warmup max `104.08 ms`), avg dec `2.61 ms`, CPU `5.36%`, peak RSS `30.91 MB`.
  - **`WKWebView` WebGL2 NV12 Shader (1080p60):** avg `0.60 ms`, p95 `1 ms`.
- **Remaining Implementation Gaps:** Production `crates/video` missing; macOS shim lacks SPS/PPS extraction, AVCC→Annex-B NAL formatting, dynamic bitrate control, and forced IDR keyframe API; Windows lacks async `IMFTransform` encode loop and H.264 decoder; Linux lacks VA-API / NVENC / OpenH264 encode+decode; `WebView2` & `WebKitGTK 4.1` WebCodecs/DMA-BUF unverified.

---

### 4.3 Remote Keyboard and Mouse Input

- **Source Files & Locations:** [crates/input/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/input/src/lib.rs) (trait + `StubInputController`); capability strings in `native/{windows,macos,linux}/src/lib.rs`.
- **Actual Native APIs Used:** **None anywhere in the repository** (zero `SendInput`, zero `CGEventCreateMouseEvent` / `CGEventCreateKeyboardEvent` / `CGEventPost`, zero `reis`/`libei` `ConnectToEIS` or D-Bus `Notify*`, zero `x11rb::protocol::xtest::fake_input`).
- **Implementation Classification:** **Stubbed** (production trait + coordinate check) / **Missing** (native backends & PoCs).
- **Compiles?** Yes (`crates/input`).
- **Unit Tests:** 2 tests in `crates/input/src/lib.rs` (`rejects_out_of_range_normalized_coordinates`, `valid_pointer_reports_not_implemented`).
- **Integration Tests:** None.
- **Executed on Actual Hardware?** **No** on any OS.
- **Test Logs & Benchmark Evidence:** `cargo test` confirmed both stub tests pass in `0.00s`.
- **Remaining Implementation Gaps:** Everything — OS backends for all 3 OSes, scroll/wheel & double-click event types, USB HID scancode mapping tables, cross-OS `Cmd↔Ctrl` shortcut handling, host-approval enforcement gate, disconnect key/button release state tracker, and local emergency stop-control hotkey.

---

### 4.4 WebRTC Peer-to-Peer Media Transport

- **Source Files & Locations:**
  - Production: [crates/session/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/session/src/lib.rs) (pure state enum `SessionStateMachine`); [crates/crypto/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/crypto/src/lib.rs) (`sign_sdp_fingerprint`, `verify_sdp_fingerprint`, `compute_visual_sas`).
  - PoC: [pocs/poc-04-webrtc-eval/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-04-webrtc-eval/Cargo.toml) (`webrtc-rs-bench` using `webrtc 0.12`, `str0m-bench` using `str0m 0.7`, `common`).
- **Actual Native APIs Used:** Production: **None** (no WebRTC crate). PoC #4: `webrtc 0.12` (async ICE/DTLS/SRTP/SCTP + RTP H.264 packetizer), `str0m 0.7` (sans-I/O WebRTC), `ed25519-dalek 2.2`, `sha2 0.10`.
- **Implementation Classification:** Production: **Missing** (no `crates/transport`). PoC #4: **Real** (synthetic loopback benchmark).
- **Compiles?** Yes (`poc-04-webrtc-eval` exited `0` in `1m 06s`).
- **Unit Tests:** Production `crates/session`: 2 state-machine tests; `crates/crypto`: 1 `ADR-007` tamper test. PoC #4: standalone benchmark binaries.
- **Integration Tests:** None connecting Rust WebRTC to NestJS `/v1/ws` signaling or real video capture.
- **Executed on Actual Hardware?** **Loopback Apple M1 only** (synthetic H.264 frames + 5 SCTP DataChannels + 512 KiB SHA-256 test payload).
- **Test Logs & Benchmark Evidence** (from [POC_04](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_04_WEBRTC_EVALUATION.md#L49-L78)):
  - `webrtc-rs 0.12` direct P2P: handshake `6.31–32.46 ms`, ICE restart `2.64 ms`, `90` frames → `363` RTP packets, `5/5` DataChannels, `0.26 ms` avg / `0.40 ms` p95 DC RTT, `18.31–207.51 Mbps` file transfer (`sha256_ok: true`), `158.76 ms` CPU, `12.86 MB` RSS, `ADR-007` 1-char tamper rejected.
  - `str0m 0.7` direct P2P: handshake `8.83 ms`, `78.60 ms` CPU (~2× lower), `11.39 MB` RSS. Under 5% loss / 40 ms jitter / 1000 kbps cap / 300 ms outage: recovery `745.89 ms`, `52/90` RTP frames, `8933 ms` HoL telemetry latency behind unpaced file transfer.
  - Finding: `webrtc-rs` crashed with `state=Closed` on 64 KiB SCTP bursts until switched to **16 KiB chunks + `buffered_amount()` backpressure**.
- **Remaining Implementation Gaps:** Production `crates/transport` missing; no `TransportSession` trait; no QoS priority scheduler (`input > video > file-transfer`); no TWCC-driven adaptive encoder bitrate feedback; no `/v1/ws` signaling integration.

---

### 4.5 STUN and TURN Connectivity

- **Source Files & Locations:**
  - Production (Backend only): [apps/api/src/modules/relay/relay.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/relay/relay.service.ts) (HMAC-SHA1 credential issuance & 4-region failover pool).
  - Production (Rust Native Engine): **None**.
  - PoC: [pocs/poc-04-webrtc-eval/webrtc-rs-bench/src/main.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-04-webrtc-eval/webrtc-rs-bench/src/main.rs).
- **Actual Native APIs Used:** Production Rust: **None**. PoC #4: `webrtc::ice_transport::ice_server::RTCIceServer` (`stun://`, `turn://`, `turns://`) + `hmac 0.12` / `sha1 0.10` against local `Coturn 4.19.2`.
- **Implementation Classification:** Production Rust: **Missing**. PoC #4: **Real** (local loopback).
- **Compiles?** Yes (`poc-04-webrtc-eval`).
- **Unit Tests:** None in Rust workspace (NestJS backend has TURN credential & failover tests).
- **Integration Tests:** PoC #4 executed against live local `/opt/homebrew/bin/turnserver` (`4.19.2`).
- **Executed on Actual Hardware?** **Loopback Apple M1 only** (no multi-host symmetric NAT or WAN traversal).
- **Test Logs & Benchmark Evidence** (from [POC_04](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_04_WEBRTC_EVALUATION.md#L64-L70)):
  - `stun:127.0.0.1:13478`: **PASSED** (`7.25 ms` handshake, `0.20 ms` avg DC RTT, `207.51 Mbps`, `16.00 MB` RSS).
  - `turn:127.0.0.1:13478` (forced relay UDP): **PASSED** (`2036.78 ms` handshake, `1.65 ms` avg / `4.10 ms` p95 DC RTT, `135.69 Mbps`, `16.16 MB` RSS).
  - `turns:127.0.0.1:15349?transport=tcp`: **FAILED cleanly** (untrusted self-signed TLS cert timeout).
- **Remaining Implementation Gaps:** Rust client integration with NestJS ephemeral credential fetch/refresh; CA-signed `turns://:443` staging validation; real dual-network NAT traversal tests (`str0m` also lacks a built-in TURN client, confirming `ADR-006` selection of `webrtc-rs` for MVP).

---

### 4.6 Device Identity and Secure OS Key Storage

- **Source Files & Locations:** [crates/crypto/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/crypto/src/lib.rs), [crates/device-identity/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/device-identity/src/lib.rs), [native/macos/src/keychain.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/keychain.rs), [native/windows/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/lib.rs#L22-L53), [native/linux/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/lib.rs#L27-L58), [apps/desktop/src-tauri/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/src/lib.rs#L74-L229).
- **Actual Native APIs Used:**
  - macOS: `security-framework = "3"` (`set_generic_password`, `get_generic_password`, `delete_generic_password`, `OSStatus` mapping for `-25300`, `-25308`, `-25293`, `-128`, `-25294`, `-25291`).
  - Core Crypto: `rand::rngs::OsRng`, `ed25519-dalek 2.1`, `sha2 0.10`, `zeroize 1.8`.
  - Windows / Linux: **None** (always return `Err(CoreError::KeyringUnavailable)`).
- **Implementation Classification:**
  - Core crypto + identity manager + macOS Keychain: **Real**.
  - Windows DPAPI / Credential Manager (`WindowsKeyStore`): **Stubbed**.
  - Linux Secret Service / `oo7` (`LinuxKeyStore`): **Stubbed**.
- **Compiles?** Yes (`cargo check`, `cargo clippy -- -D warnings`, `unsafe_code = "forbid"`).
- **Unit Tests:** 5 (`crypto`) + 5 (`device-identity`) + 3 (`desktop`) = 13 passed.
- **Integration Tests:** 1 live macOS Keychain HIL test (`macos_keychain_live_identity_lifecycle`, `#[ignore]` in default run).
- **Executed on Actual Hardware?** **Yes on Apple M1 macOS Keychain** (fresh run: `ok`, `0.20s`, covers create → reload across separate manager → PoP sign/verify → `ADR-007` SDP attest/verify → key rotation v1→v2 → revoke + seed wipe + block signing → Keychain cleanup). Windows & Linux: **No**.
- **Test Logs & Benchmark Evidence:** `test keychain::tests::macos_keychain_live_identity_lifecycle ... ok (0.20s)`.
- **Remaining Implementation Gaps:** Implement & HIL-test `WindowsKeyStore` (`CryptProtectData` / Credential Manager) on Windows 10/11 and `LinuxKeyStore` (`oo7` Secret Service) on GNOME Keyring / KWallet; wire Tauri/Rust `sign_pop_challenge` to NestJS `/api/v1/devices/register`.

---

### 4.7 Multi-Monitor Support

- **Source Files & Locations:** `DisplayDescriptor` in [crates/capture/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/capture/src/lib.rs#L4-L16); [dxgi.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/dxgi.rs#L49-L93); [macos_media_shim.m](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-01-macos-media/native/macos_media_shim.m#L441); [x11.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/src/x11.rs#L49-L66).
- **Actual Native APIs Used:** Production: **None**. PoC #1: `content.displays.firstObject` (single display only). PoC #2 (`#[cfg(windows)]`): `IDXGIFactory1::EnumAdapters1`, `IDXGIAdapter1::EnumOutputs`, `IDXGIOutput::GetDesc`. PoC #5 (`#[cfg(target_os = "linux")]`): `x11rb::protocol::randr::get_monitors`.
- **Implementation Classification:** Production: **Stubbed**. PoC #2/#5: **Enumeration-Only (unrun)**. PoC #1: **Single-Display Only**.
- **Compiles?** Yes (OS-gated).
- **Unit Tests:** None.
- **Integration Tests:** None.
- **Executed on Actual Hardware?** **No** on any OS.
- **Test Logs & Benchmark Evidence:** None (`displays: []` / `monitors: []` on macOS host runs of PoC #2/#5).
- **Remaining Implementation Gaps:** Expose multi-display enumeration & active display switching in production `ScreenCapturer`; support PipeWire multi-node streams on Wayland; add display hotplug/topology-change listeners on all 3 OSes.

---

### 4.8 DPI Scaling and Negative Monitor Coordinates

- **Source Files & Locations:** `DisplayDescriptor` (`origin_x: i32, origin_y: i32, logical_width, logical_height, physical_width, physical_height, scale_factor: f64`) in [crates/capture/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/capture/src/lib.rs#L4-L16); `NormalizedPointerEvent` (`nx, ny in [0.0, 1.0]`) in [crates/input/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/input/src/lib.rs#L24-L32).
- **Actual Native APIs Used:** **None** (zero `SetProcessDpiAwarenessContext`, zero `GetDpiForMonitor`, zero `MOUSEEVENTF_VIRTUALDESK` normalization, zero `NSScreen::backingScaleFactor`, zero Wayland fractional-scale transforms).
- **Implementation Classification:** **Missing** (data fields only; zero transform logic).
- **Compiles?** Struct definitions compile.
- **Unit Tests:** Only `[0.0, 1.0]` bounds check in `crates/input`.
- **Integration Tests:** None.
- **Executed on Actual Hardware?** **No**.
- **Test Logs & Benchmark Evidence:** None.
- **Remaining Implementation Gaps:** Implement virtual-desktop coordinate mapper converting `(display_id, nx, ny)` → global OS pointer coordinates handling negative `left`/`top` offsets, mixed-DPI monitors (`100%`/`125%`/`150%`/`200%`), Retina logical-vs-backing pixels, and Wayland compositor scaling differences (Mutter vs KWin).

---

### 4.9 Linux Wayland and X11 Support

- **Source Files & Locations:** [native/linux/Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/Cargo.toml), [native/linux/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/lib.rs), [pocs/poc-05-linux-media/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/Cargo.toml).
- **Actual Native APIs Used:**
  - Production: `std::env::var("XDG_SESSION_TYPE" / "WAYLAND_DISPLAY" / "DISPLAY")` only. All Linux crates (`ashpd`, `pipewire`, `reis`, `x11rb`, `oo7`) are **commented out** in `native/linux/Cargo.toml`.
  - PoC #5 (`#[cfg(target_os = "linux")]`): `ashpd 0.9.3` (proxy creation check), `x11rb 0.13.2` (extension presence + `randr::get_monitors`), CLI `vainfo`/`nvidia-smi`.
- **Implementation Classification:** Production: **Stubbed**. PoC #5: **Probe-Only**.
- **Compiles?** Yes (Linux modules compile out on macOS; `Cargo.lock` resolved 213 packages in PoC #5).
- **Unit Tests:** 1 test in `native/linux/src/lib.rs` (verifies `NotImplemented` + docs mention Wayland & X11).
- **Integration Tests:** None.
- **Executed on Actual Hardware?** **No** (0 Ubuntu/Debian/Fedora runs; 0 GNOME/KDE runs).
- **Test Logs & Benchmark Evidence:** `BLOCKED_NON_LINUX_HOST` in [POC_05](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/pocs/POC_05_LINUX_PIPELINE.md#L53-L87).
- **Remaining Implementation Gaps:** Unblock native Linux test rigs; implement real Wayland XDG Portal + PipeWire (`DMA-BUF`/`MemFd`) capture, `reis`/`libei` + D-Bus fallback input, Portal Clipboard, X11 `MIT-SHM`/`XDamage`/`XTest`/`XRandR`, VA-API/NVENC/OpenH264 codecs, and `oo7` Secret Service keystore.

---

### 4.10 Native Permission Handling

- **Source Files & Locations:** Static `PermissionRequirement` lists (`granted: None`) in `native/{macos,windows,linux}/src/lib.rs`; `InputPermissionStatus::Unknown` in [crates/input/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/input/src/lib.rs#L58-L60); [macos_media_shim.m](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-01-macos-media/native/macos_media_shim.m#L329-L335); [entitlements.plist](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/entitlements.plist).
- **Actual Native APIs Used:** Production: **None**. PoC #1 (macOS): `CGPreflightScreenCaptureAccess()`, `CGRequestScreenCaptureAccess()`. Missing everywhere: `AXIsProcessTrustedWithOptions` (macOS Accessibility), Windows UIPI/Secure Desktop runtime detection (`OpenInputDesktop`), and Linux interactive Portal session/revocation handlers.
- **Implementation Classification:** Production: **Stubbed** (`granted: None`). PoC #1 (macOS Screen Recording preflight only): **Real**.
- **Compiles?** Yes.
- **Unit Tests:** Static capability-count assertion in `native/macos/src/lib.rs`.
- **Integration Tests:** None.
- **Executed on Actual Hardware?** **macOS `CGPreflightScreenCaptureAccess()` only** (returned `false` cleanly in headless terminal).
- **Test Logs & Benchmark Evidence:** `./pocs/poc-01-macos-media/target/release/poc-01-macos-media --mode check-permission` → `false`; `--mode live` → `exit_code: -10` (no TCC bypass attempted).
- **Remaining Implementation Gaps:** Wire live permission queries into Tauri UI (`granted: Some(true/false)`), add macOS Accessibility prompt/check + revocation listener, add Windows UIPI/UAC Secure Desktop detection, and implement Linux Wayland XDG Portal interactive consent & `restore_token` lifecycle.

---

## 5. Prioritized Missing Native Engine Capabilities & Dependencies

| Priority | Capability / Deliverable | Depends On | Concrete Engineering Work Required |
| :- | :--- | :--- | :--- |
| **P0** | **Cross-OS Hardware Test Rigs & PoC Unblocks** | Windows 10/11 GPU PC/VM; Ubuntu 24.04/22.04 + Fedora GNOME/KDE hosts | Execute PoC #2 (Windows), PoC #3 (`WebView2` & `WebKitGTK 4.1`), PoC #5 (Linux), and macOS PoC #1 interactive 30-min live soak + Intel check. Wire `crates/capture` and `crates/input` into root `[workspace.dependencies]` and `native/*`. |
| **P0** | **OS Keystore Parity (`WindowsKeyStore`, `LinuxKeyStore`)** | P0 rigs (for HIL verification) | Implement `CryptProtectData` / Credential Manager in `native/windows` and `oo7` Secret Service in `native/linux` with strict no-plaintext-fallback error mapping. |
| **P0** | **Rust Control-Plane Registration & `/v1/ws` Bridge** | Existing `DeviceIdentityManager` + NestJS API | Add native Tauri/Rust device registration calling `sign_pop_challenge` → `/api/v1/devices/register`, and authenticated WebSocket client handling `auth.challenge`/`auth.verify`, heartbeats, `server.draining` (`1012`), and `ADR-007` SDP exchange. |
| **P1** | **Production WebRTC Transport & QoS Engine (`crates/transport`)** | P0 `/v1/ws` bridge + `ADR-006`/`ADR-007` | Wrap `webrtc-rs 0.12` behind `TransportSession` trait; integrate ephemeral Coturn credential refresh + CA-signed `turns://:443` test; implement 5 SCTP DataChannels with **16 KiB chunks**, `buffered_amount()` flow control, and **`input > video > file-transfer`** priority scheduler. |
| **P1** | **Live Permission Broker & Display/DPI Topology Layer** | P0 rigs | Real TCC checks (`CGPreflightScreenCaptureAccess` + `AXIsProcessTrustedWithOptions`), Windows `PerMonitorV2` DPI + UIPI/Secure Desktop detection, Linux Wayland `ashpd` consent/revocation + `restore_token`, multi-monitor hotplug listeners, and negative virtual-desktop coordinate math. |
| **P1** | **Production Screen Capture (`crates/capture` + `native/*`)** | P1 permission & topology layer | Extend `ScreenCapturer` with bounded backpressure `next_frame()`; wrap PoC #1 `SCStream` (multi-display) in `native/macos`; implement DXGI + real WGC `Direct3D11CaptureFramePool` in `native/windows`; implement PipeWire `pw_stream` (DMA-BUF/MemFd) + X11 `MIT-SHM`/`XDamage` in `native/linux`. |
| **P1** | **Hardware H.264 Video Engine (`crates/video`) & Tauri Renderer** | P1 screen capture + PoC #3 Win/Linux pass | Wrap VideoToolbox (Annex-B NALs, dynamic bitrate, forced IDR); implement Windows D3D11 `VideoProcessorBlt` + async Media Foundation `IMFTransform`; implement Linux VA-API/NVENC + BSD OpenH264 fallback; wire Tauri binary IPC to Tier-1 WebCodecs `VideoDecoder` + Tier-2 WebGL2 `R8/RG8` NV12 shader. |
| **P2** | **Permission-Gated Remote Input (`crates/input` + `native/*`)** | P1 permission/DPI layer + P1 `input-*` DataChannels | Add scroll/double-click + HID scancode mapping, host-approval gate, disconnect stuck-modifier release, and local emergency stop hotkey. Implement `CGEventPost`, Win32 `SendInput` (`MOUSEEVENTF_VIRTUALDESK`), Wayland `reis`/`libei` (+ D-Bus fallback), and X11 `XTest`/`XKB`. |
| **P3** | **Native Clipboard & P2P File Transfer (`crates/clipboard`, `crates/file-transfer`)** | P1 `clipboard` & `file-transfer` DataChannels | Loop-prevented UTF-8/image clipboard sync (`NSPasteboard`, `WM_CLIPBOARDUPDATE`, Portal/XFixes); chunked 16 KiB P2P SCTP file transfer with sliding-window backpressure, path-traversal sanitization, and full SHA-256 verification. |

### Recommended Dependency Execution Order
`P0 Hardware Rigs + Keystores + /v1/ws Bridge` → `P1 Transport (crates/transport) + Permissions/DPI Topology` → `P1 Capture (crates/capture) + Video/Renderer (crates/video)` → `P2 Remote Input (crates/input)` → `P3 Clipboard & File Transfer`.

---

## 6. Audit Integrity Statement
- Zero `.rs`, `.ts`, `.tsx`, `.m`, `.swift`, `.json`, or `.toml` files were modified during this audit.
- Only this report (`docs/NATIVE_ENGINE_FORENSIC_AUDIT.md`) was created.
