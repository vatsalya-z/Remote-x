# RemoteX Native Engine Remediation Report

**Date**: 2026-12-19  
**Reference Audit**: [NATIVE_ENGINE_FORENSIC_AUDIT.md](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/NATIVE_ENGINE_FORENSIC_AUDIT.md)  
**Host Execution Environment**: macOS (Apple Silicon `arm64`, single developer workstation)

> [!IMPORTANT]
> RemoteX maintains strictly separate statuses for **Implemented**, **Compiled**, **Executed**, and **Hardware-Validated**. Because only a single macOS Apple Silicon host was available during remediation, Windows 10/11 hardware tests, Linux Wayland/X11 hardware tests, and two-physical-computer remote sessions are explicitly marked **BLOCKED** and are **not** claimed as passed.

---

## 1. Executive Summary

Phases A through F of the forensic audit remediation have been implemented across the Rust workspace, OS-isolated native adapters, Tauri desktop integration, and React tiered video renderer. Phase G end-to-end integration has been **executed and verified on a single Apple Silicon host** across the real compiled NestJS control plane (`/api/v1/*` + `/v1/ws`), real Coturn `4.19.2` TURN-UDP relay, real `webrtc-rs 0.12.0` DTLS-SRTP + 5 SCTP DataChannels, and real Apple Silicon hardware VideoToolbox H.264 encode/decode.

### Remediation Status by Phase

| Phase | Scope | Implemented | Compiled | Executed | Hardware-Validated |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **A** | Workspace wiring, Windows/Linux keystores, Ed25519 PoP registration, `/v1/ws` signaling + drain reconnect, revoked/expired identity tests | YES | YES (macOS host) | YES (macOS + in-memory NestJS) | macOS Keychain: YES / Win & Linux: BLOCKED |
| **B** | `crates/transport` (`webrtc-rs 0.12.0`), STUN/TURN, 5 DataChannels, 3-tier QoS, 16 KiB chunking, `buffered_amount` backpressure, ICE restart, ADR-007 attestation, permission-gated input filter | YES | YES | YES (P2P + Coturn TURN-UDP) | Single-host loopback + Coturn: YES / 2-host WAN: BLOCKED |
| **C** | Live macOS TCC checks (`CGPreflightScreenCaptureAccess`, `AXIsProcessTrusted`), Windows `PerMonitorV2`/`OpenInputDesktop`, Linux Wayland Portal/X11 probes, `DisplayTopology` (negative coords, Retina/mixed DPI, Win32 `0..65535`) | YES | YES (macOS host) | YES (macOS displays + TCC + unit tests) | macOS: YES / Win & Linux: BLOCKED |
| **D** | `ScreenCapturer` extended (`next_frame`, `status`), `BoundedFrameQueue` (drop-oldest backpressure), macOS `ScreenCaptureKit`, Windows DXGI/WGC, Linux Wayland Portal/PipeWire + X11 `x11rb` | YES | YES (macOS host) | Queue/API: YES / Live SCK frames require interactive TCC | Blocked on TCC prompt (macOS) & physical Win/Linux |
| **E** | `crates/video` (pure-Rust BT.709 BGRA→NV12, AVCC↔Annex-B, SPS/PPS, AVCC extradata, `CongestionFramePacer`, OpenH264 licensing policy), macOS VideoToolbox HW H.264 enc/dec, Win MF & Linux VA-API/NVENC probes, `RemoteVideoCanvas.tsx` | YES | YES | YES (30/30 1080p HW VT enc→TURN→dec) | macOS HW VT: YES / Win MF & Linux VA-API/NVENC: BLOCKED |
| **F** | `AuthorizedInputGate` (default-deny, emergency stop, disconnect auto-release, `Cmd↔Ctrl` shortcut translation), macOS `CGEventPost`, Windows `SendInput`, Linux `reis`/Portal & `XTest` | YES | YES (macOS host) | Gate + keymaps: YES / No live HID injection in CI | Live desktop HID test: NOT RUN (safety guardrail) |
| **G** | Full pipeline (`VideoEncoder → WebRTC → RTP Depacketizer → VideoDecoder` & `DataChannel → AuthorizedInputGate → InputController`) | YES | YES | YES (single-host Coturn + NestJS) | Two physical computers: BLOCKED |

---

## 2. Files Added and Modified

### Core Workspace & Platform-Independent Crates (`unsafe_code = "forbid"`)

- [Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/Cargo.toml) — Added `crates/video` and `crates/transport` members; centralized `async-trait`, `bytes`, `futures`, `hmac`, `reqwest`, `rustls` (`aws_lc_rs`), `sha1`, `tokio`, `tokio-tungstenite`, `webrtc = "0.12"`.
- [crates/device-identity/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/device-identity/src/lib.rs) — Added `server_registered`, `sign_registration_pop()`, `bind_server_registration()`, and `rotate_key_with_pop()`.
- [crates/capture/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/capture/src/lib.rs) — Added `PixelFormat`, `ColorSpace`, `CapturedFrame`, `CaptureStatus`, `BoundedFrameQueue`, `VirtualDesktopBounds`, and `DisplayTopology`; extended `ScreenCapturer`.
- [crates/input/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/input/src/lib.rs) — Added `ScrollDelta`, `RemoteInputEvent`, `ShortcutPlatformPolicy`, `InputController::inject_scroll`, and `AuthorizedInputGate`.
- [crates/video/Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/video/Cargo.toml), [crates/video/src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/video/src/lib.rs) — New pure-Rust codec foundation crate.
- [crates/transport/Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/Cargo.toml), [src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/src/lib.rs), [src/control_api.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/src/control_api.rs), [src/signaling.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/src/signaling.rs), [src/qos.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/src/qos.rs), [src/rtp_h264.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/src/rtp_h264.rs), [src/webrtc_session.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/src/webrtc_session.rs), [src/pipeline.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/src/pipeline.rs), [tests/e2e_native_session.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/transport/tests/e2e_native_session.rs).

### OS-Isolated Native Adapter Crates (`unsafe_code = "allow"` strictly scoped to FFI boundary)

- **macOS** (`native/macos/`): [Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/Cargo.toml), [build.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/build.rs), [macos_bridge.h](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/native/macos_bridge.h), [macos_bridge.m](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/native/macos_bridge.m), [ffi.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/ffi.rs), [permissions.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/permissions.rs), [capture.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/capture.rs), [video.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/video.rs), [input.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/input.rs), [lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/macos/src/lib.rs).
- **Windows** (`native/windows/`): [Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/Cargo.toml), [keystore.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/keystore.rs), [permissions.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/permissions.rs), [capture.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/capture.rs), [video.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/video.rs), [input.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/input.rs), [lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/windows/src/lib.rs).
- **Linux** (`native/linux/`): [Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/Cargo.toml), [keystore.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/keystore.rs), [wayland.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/wayland.rs), [x11.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/x11.rs), [capture.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/capture.rs), [video.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/video.rs), [input.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/input.rs), [lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/native/linux/src/lib.rs).

### Desktop & E2E Test Harness

- [apps/desktop/src-tauri/Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/Cargo.toml) & [src/lib.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src-tauri/src/lib.rs) — Added `list_native_displays`, `register_device_with_control_plane`, `trigger_emergency_input_stop`; exposed `serverRegistered` in identity payload.
- [apps/desktop/src/components/RemoteVideoCanvas.tsx](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src/components/RemoteVideoCanvas.tsx) — ADR-005 tiered WebCodecs `VideoDecoder` + WebGL2 BT.709 NV12 shader fallback renderer with latency HUD.
- [apps/desktop/src/__tests__/App.test.tsx](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src/__tests__/App.test.tsx) — Unit test confirming honest `unavailable` tier detection when WebCodecs/WebGL2 are absent.
- [apps/api/src/scripts/spawn-e2e-control-plane.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/scripts/spawn-e2e-control-plane.ts) — Ephemeral real NestJS control-plane launcher overriding only `SupabaseService` with in-memory token fixtures so live Supabase data is never mutated.

---

## 3. Cargo Dependencies Added

- **Workspace-wide (`crates/transport`, `crates/video`, core)**: `async-trait = "0.1"`, `bytes = "1.8"`, `futures = "0.3"`, `hmac = "0.12"`, `reqwest = { version = "0.13", features = ["json"] }`, `rustls = { version = "0.23", default-features = false, features = ["aws_lc_rs", "std"] }`, `sha1 = "0.10"`, `tokio = { version = "1", features = ["full"] }`, `tokio-tungstenite = { version = "0.24", features = ["rustls-tls-webpki-roots"] }`, `webrtc = "0.12"`.
- **macOS build-only**: `cc = "1.1"` (`native/macos/build.rs` compiles Objective-C ARC bridge linking `Foundation`, `CoreGraphics`, `ApplicationServices`, `CoreMedia`, `CoreVideo`, `VideoToolbox`, `ScreenCaptureKit`, `IOSurface`).
- **Windows target-gated (`cfg(target_os = "windows")`)**: `windows = "0.62"` (`DPAPI`, `Credential Manager`, `Direct3D11`, `DXGI`, `MediaFoundation`, `HiDpi`, `StationsAndDesktops`, `KeyboardAndMouse`, `Graphics_Capture`).
- **Linux target-gated (`cfg(target_os = "linux")`)**: `ashpd = "0.9"`, `oo7 = { version = "0.3", default-features = false, features = ["tokio", "native_crypto"] }` (D-Bus Secret Service only, zero file-keyring features), `pipewire = "0.8"`, `reis = "0.3"`, `tokio`, `x11rb = { version = "0.13", features = ["shm", "damage", "xtest", "randr"] }`.

---

## 4. Security Findings Fixed During Remediation

1. **SAS Fingerprint Ordering Bug (`webrtc_session.rs`)**: Real E2E testing caught that Viewer and Host computed different 6-character Visual SAS values because each passed `(local_fp, remote_fp)` instead of canonical `(viewer_fp, host_fp)`. Fixed by recording `is_offerer` and ordering `(viewer_fp, host_fp)` consistently; verified matching SAS on both P2P (`4GKLPG`) and TURN (`AEUX3F`).
2. **Rustls CryptoProvider Ambiguity (`webrtc_session.rs`)**: Unifying `reqwest 0.13` (`aws-lc-rs`) and `tokio-tungstenite` (`ring`) caused `rustls 0.23.49` to panic inside `webrtc-dtls` unless a default provider was installed. Installed `rustls::crypto::aws_lc_rs::default_provider()` once via `std::sync::Once` (avoiding deprecated `ring::default_provider()`).
3. **Device Revoke Route Mismatch (`control_api.rs`)**: Corrected `ControlPlaneClient::revoke_device` from `DELETE /devices/:id` to the actual NestJS contract `POST /devices/:id/revoke`.
4. **Connection Request / Session DTO Field Alignment (`control_api.rs`)**: Aligned JSON deserialization fields (`id`, `status`, `requesterDeviceUuid`, `targetDeviceUuid`, `grantedPermissions`, `iceServers`, `turnExpiresAtUnix`) with exact live NestJS responses.
5. **E2E Env Validation (`spawn-e2e-control-plane.ts`)**: Passed `validate: validateEnv` to `ConfigModule.forRoot` so `TURN_URLS` and `STUN_URLS` parse as `string[]` rather than raw CSV strings.
6. **Strict No-Plaintext Fallback & Default-Deny Input**: All three keystores fail closed (`KeyringLocked` / `KeyringUnavailable`). `AuthorizedInputGate` defaults to denied, validates permissions on every event, and synthesizes key/button release events on emergency stop or disconnect.

---

## 5. Remaining Gaps Before Production General Availability

- Physical **Windows 10/11** compilation, DPAPI/CredMan, DXGI/WGC capture, Media Foundation H.264 encode, and `SendInput` UIPI/Secure Desktop hardware validation.
- Physical **Linux** (Ubuntu, Debian, Fedora; GNOME & KDE Wayland + X11) compilation, `oo7` Secret Service D-Bus, XDG Desktop Portal + PipeWire + `reis`/`libei`, `x11rb` `XTest`, and VA-API/NVENC validation.
- **Interactive ScreenCaptureKit capture test** on macOS (requires user-granted Screen Recording TCC prompt on a real desktop session).
- **Two physical computers** over LAN and WAN NAT (including TURN/TLS port `443` fallback).
- **Clipboard sync** native OS listeners (`NSPasteboard`, `WM_CLIPBOARDUPDATE`, Wayland Portal Clipboard / X11 `XFixes`).
- Windows Media Foundation & Linux VA-API/NVENC frame submission paths currently return honest `CoreError::NotImplemented` until executed on target GPU hardware.
