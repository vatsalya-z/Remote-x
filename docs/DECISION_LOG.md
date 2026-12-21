# RemoteX — Architectural Decision Log (ADRs)

**Document Version:** 1.0 (Phase 0)  
Every major architectural decision records: **Decision**, **Reason**, **Alternatives**, **Advantages**, **Disadvantages**, **Risks**, and **Validation Required**.

---

### ADR-001: Tauri 2 + Rust Desktop Core (No C++)
- **Status**: Accepted (`[VERIFIED]` stack, `[PROPOSED]` module layout)
- **Decision**: Build the desktop application using **Tauri 2** (React + TypeScript + Vite UI) and **Rust** as the sole primary systems language, excluding C++ from the initial architecture.
- **Reason**: Memory safety for network/protocol parsing, lightweight footprint compared to bundled Chromium (Electron), strong cross-platform async ecosystem, and strong OS bindings across Windows (`windows-rs`), macOS (`objc2`), and Linux (`pipewire-rs`, `ashpd`, `reis`, `x11rb`).
- **Alternatives**: Electron + C++ native Node addons; Qt C++ desktop app; Flutter Desktop + C++/Swift/C#.
- **Advantages**: Single systems language across protocol, crypto, transport, and OS integration; small installer size; strong Cargo dependency auditing.
- **Disadvantages**: Smaller pool of off-the-shelf WebRTC/video examples in pure Rust than C++; WebView rendering quirks must be tested across OSes.
- **Risks**: Higher initial R&D time for hardware video encoding FFI in Rust.
- **Validation Required**: Phase 1 PoCs #1, #2, #3, and #5 confirming stable capture, encode, and WebView rendering across Windows, macOS, and Linux without C++.

---

### ADR-002: macOS Native Bridge Strategy (`objc2` + Validated Objective-C ARC C-ABI Shim)
- **Status**: Accepted (`[VALIDATED ON APPLE SILICON VIA POC #1]`; Live TCC + 30-Min Soak + Intel `x86_64` Validation Pending)
- **Selected Approach**: Rust primary engine paired with a strictly bounded **Objective-C ARC C-ABI static shim (`macos_media_shim.m`, `-fobjc-arc`, zero C++)** for `ScreenCaptureKit` (`SCStreamOutput`) and `VideoToolbox` (`VTCompressionSession` / `VTDecompressionSession`), keeping zero C++ and compiling cleanly under standard Apple Command Line Tools (`SDK 26.5`) without requiring full `Xcode.app`.
- **Rejected Alternatives**: Pure Swift helper daemon from day 1; C++ Objective-C++ bridge (prohibited by `ADR-001`); purely macro-generated `objc2` blocks across async GCD/VideoToolbox boundaries without C-ABI lifetime stabilization.
- **Decision**: Retain the minimal Objective-C ARC C-ABI static shim inside `native/macos` for media/GPU buffer callbacks (`CVPixelBuffer` + `IOSurface` refcounting and asynchronous `VTCompressionOutputCallback`), while handling session/device identity, signaling, crypto, and transport 100% in Rust.
- **Reason**: PoC #1 empirically confirmed deterministic zero-drop async callback lifetimes, clean `ARC` refcount safety, and immediate compilation under Command Line Tools without Xcode IDE overhead.
- **Alternatives**: Pure `objc2-screen-capture-kit` / `objc2-video-toolbox` closure FFI; standalone Swift XPC daemon.
- **Advantages**: Single static archive linked cleanly in `build.rs`; `13.47–30.91 MB` RSS; zero C++ dependencies; full Xcode-free CLT compilation.
- **Disadvantages**: Small audited Objective-C `.m`/`.h` surface inside `native/macos` alongside Universal2 `arm64`/`x86_64` builds.
- **Measured Evidence (`POC_01_MACOS_MEDIA_PIPELINE.md`)**:
  - **States**: *Implemented, Compiled, Executed & Benchmarked on Apple M1 (`macOS 26.6.2`, `arm64`, 8 GiB RAM)*.
  - Synthetic `NV12` `IOSurface`-backed `CVPixelBuffer` -> `VTCompressionSession` -> `VTDecompressionSession` (`hardware_encoder_active: true`, `hardware_decoder_active: true`):
    - `720p30`: `29.96 fps`, `150/150/0` enc/dec/drop, `5.95 ms` avg encode (`6.31 ms` p95), `2.44 ms` avg decode (`2.77 ms` p95), `3.45%` CPU, `29.72 MB` peak RSS.
    - `1080p30`: `29.97 fps`, `150/150/0` enc/dec/drop, `11.87 ms` avg encode (`12.86 ms` p95), `3.49 ms` avg decode (`4.50 ms` p95), `4.20%` CPU, `29.55 MB` peak RSS.
    - `1080p60`: `59.97 fps`, `900/900/0` enc/dec/drop, `8.95 ms` avg encode (`12.69 ms` p95), `2.61 ms` avg decode (`4.40 ms` p95), `5.36%` CPU, `30.91 MB` peak / `13.47 MB` post-teardown RSS.
- **Compatibility Limitations**: Requires macOS 13.0+; headless terminal capture returns TCC `CGPreflightScreenCaptureAccess() == false` cleanly (`exit_code: -10`) until interactive user approval in macOS System Settings; sandboxed Mach IPC blocks `VTCompressionSessionCreate` (`OSStatus -12908`).
- **Performance Findings**: Meets 1080p60 target cleanly with `8.95 ms` HW encode + `2.61 ms` HW decode and zero leaks after session teardown (`22.14 MB -> 13.47 MB`).
- **Security Implications**: Never bypasses macOS Screen Recording TCC (`ADR-004`); non-App-Store Hardened Runtime Developer ID distribution required so VideoToolbox XPC IPC functions properly.
- **Remaining Risks / Validation Required**: Run live interactive TCC `SCStream` 30-minute soak test on Apple Silicon GUI session and verify Intel `x86_64` Universal2 execution.

---

### ADR-003: Windows Screen Capture Strategy (DXGI Primary + WGC Fallback)
- **Status**: Proposed (`[IMPLEMENTED IN POC #2; TARGET-GATED COMPILED ON MACOS HOST; NATIVE WINDOWS RUNTIME BLOCKED]`)
- **Selected Approach**: **DXGI Desktop Duplication (`IDXGIOutputDuplication`)** primary capture on matching per-output `IDXGIAdapter1`, with automatic runtime fallback to **Windows Graphics Capture (`WGC`)** when DXGI returns `DXGI_ERROR_UNSUPPORTED` (hybrid Optimus laptops) or session/desktop edge cases, backed by D3D11 Video Processor `BGRA -> NV12` GPU conversion and Media Foundation `MFTEnumEx` H.264 hardware encoding (`windows 0.58`).
- **Rejected Alternatives**: WGC-only (yellow capture border constraints on Windows 10); legacy GDI `BitBlt` (high CPU, fails hardware-composed surfaces); C++ Media Foundation wrapper.
- **Decision**: Retain the ADR-003 architecture across `native/windows`, using PoC #2 (`pocs/poc-02-windows-media`) as the native validation harness before locking Phase 2 media pipeline constants.
- **Reason**: Zero-copy D3D11 GPU conversion + adapter-aligned DXGI captures lowest idle/active latency while preserving WGC hybrid fallback.
- **Alternatives**: WGC-only; FFmpeg DirectX wrapper.
- **Advantages**: Single `windows` Rust crate covers COM/WinRT/DXGI/D3D11/MF without C++.
- **Disadvantages**: Two capture paths (`dxgi.rs` + `wgc.rs`) plus `DXGI_ERROR_ACCESS_LOST` mode-change state recovery.
- **Measured Evidence (`POC_02_WINDOWS_MEDIA_PIPELINE.md`)**:
  - **States**: *Implemented (`dxgi.rs`, `wgc.rs`, `d3d11_convert.rs`, `mf_encode.rs`), Target-Gated `cargo check --offline` Passed on macOS host, Stub executed (`BLOCKED_NON_WINDOWS_HOST`), Native Windows Hardware Validation **BLOCKED** (no Windows machine available)*.
- **Compatibility Limitations**: Requires Windows 10 (1903+) or Windows 11 with WDDM 2.x; DXGI cannot cross Optimus iGPU/dGPU adapters cleanly unless initialized on the owning `IDXGIAdapter1` or switched to WGC.
- **Performance Findings**: *Unmeasured — BLOCKED until native Windows hardware run.*
- **Security Implications**: UAC Secure Desktop / Session 0 switches trigger `DXGI_ERROR_ACCESS_LOST`; RemoteX must degrade/pause safely without escalating privileges.
- **Remaining Risks / Validation Required**: Execute `pocs/poc-02-windows-media` on physical Windows 10/11 Intel/NVIDIA/AMD and hybrid Optimus hardware (multi-monitor negative coords, resolution change recovery, async `IMFTransform` H.264 encode benchmark).

---

### ADR-004: macOS Screen Capture & Non-Sandboxed Developer ID Distribution
- **Status**: Accepted (`[VERIFIED]` OS policy, `[PROPOSED]` distribution)
- **Decision**: Use **`ScreenCaptureKit`** targeting **macOS 13.0+** and distribute outside the Mac App Store as a **non-sandboxed, Hardened Runtime, Developer ID-signed & Apple-Notarized Universal2 `.dmg`**.
- **Reason**: Legacy `CGDisplayStream` APIs are deprecated on macOS 14/15; App Sandbox prohibits system-wide synthetic HID control (`CGEventPost`) required for remote desktop host control.
- **Alternatives**: Mac App Store sandboxed app (cannot control arbitrary apps); legacy `CGWindowListCreateImage` (deprecated & slow).
- **Advantages**: Full system-wide remote control with user-consented TCC permissions and modern zero-copy GPU capture.
- **Disadvantages**: Requires annual Apple Developer ID certificate, CI notarization workflow, and manual TCC onboarding UX.
- **Risks**: macOS 15+ recurring Screen Recording TCC re-prompts interrupting unattended UX (mitigated by clear UI prompts; unattended deferred to Post-MVP).
- **Validation Required**: Verify TCC grant + update preservation on macOS 13, 14, and 15 clean test VMs.

---

### ADR-005: Video Codec, Hardware Encoding & Cross-WebView Tauri 2 Rendering Pipeline
- **Status**: Accepted on macOS `WKWebView` (`[BENCHMARKED ON APPLE M1]`); Pending Windows `WebView2` & Linux `WebKitGTK 4.1` Validation (`[BLOCKED]`)
- **Selected Approach**: Standardized **H.264 (Low-Latency Baseline/Main, zero B-frames)** via hardware encoders (**VideoToolbox**, **Media Foundation**, **VA-API / NVENC**) with BSD **OpenH264** software fallback, rendered via a **Hybrid Tiered WebView Renderer**:
  1. **Tier 1 (Option A — Primary where WebCodecs HW available)**: Compressed H.264 chunks over Tauri binary IPC (`1.39 µs` copy, `1.37 MB/s` @ 1080p60) -> WebView `VideoDecoder` + `WebGL2`.
  2. **Tier 2 (Option B-YUV — Mandatory Fallback when WebCodecs absent)**: Rust native decode (`2.61 ms` HW VT) -> raw binary NV12 IPC (`0.110 ms` copy, `178 MB/s`) -> **`WebGL2` `R8`+`RG8` BT.709 GPU shader (`0.60 ms` avg)**, explicitly rejecting CPU NV12->RGBA conversion (`5.53 ms` CPU cost).
- **Rejected Alternatives**: CPU `NV12 -> RGBA` conversion (`5.53 ms` avg / `5.73 ms` p95 + `474.6 MB/s` IPC copy on Apple M1 pushes total close to 10 ms limit); WebCodecs-only without fallback (breaks Linux `WebKitGTK 4.1` and macOS `13.0–13.2`); static GPL FFmpeg builds.
- **Decision**: Implement Tier 1 (`WebCodecs VideoDecoder`) with runtime capability probing (`VideoDecoder.isConfigSupported`) and automatic Tier 2 (`WebGL2` NV12 shader) fallback in `apps/desktop`.
- **Reason**: PoC #3 proved macOS `WKWebView` supports both WebCodecs H.264 HW (`true`) and sub-millisecond `WebGL2` NV12 shader rendering (`0.60 ms` @ 1080p60), comfortably meeting `<= 10 ms` decode+render (~`3.2–3.3 ms` combined on Apple M1).
- **Alternatives**: Option A only; Option B-RGBA only; custom native child HWND/NSView/GTK overlay surface outside DOM.
- **Advantages**: 130× lower IPC bandwidth on Tier 1 (`1.37 MB/s` vs `178 MB/s`), clean `0.60 ms` GPU shader fallback on Tier 2 without losing Tauri React UI overlays.
- **Disadvantages**: Two JS rendering paths behind a single TypeScript `VideoSurface` interface.
- **Measured Evidence (`POC_03_CROSS_WEBVIEW_VIDEO.md` & `POC_01_MACOS_MEDIA_PIPELINE.md`)**:
  - **States**: *Implemented (`decode-bench`, `harness/index.html`, `wkwebview_probe.swift`), Benchmarked on macOS `WKWebView` (`Apple GPU`), Windows `WebView2` & Linux `WebKitGTK 4.1` **BLOCKED***.
  - `decode-bench` (1080p60, 120 frames): Opt A copy `1.39 µs` (`1.37 MB/s`), Opt B NV12 copy `0.110 ms` (`177.98 MB/s`), CPU NV12->RGBA `5.53 ms` (`474.61 MB/s` RGBA).
  - `wkwebview_probe.swift` (`macOS 26.6.2`): `webCodecsAvailable: true`, `h264HwSupported: true`, `webgl2Available: true`, `720p30` NV12 shader `0.183 ms` avg (`1 ms` p95), `1080p60` NV12 shader `0.600 ms` avg (`1 ms` p95).
- **Compatibility Limitations**: `WebCodecs` unavailable in WebKitGTK 4.1 and pre-13.3 macOS; Linux NVIDIA + DMA-BUF WebKitGTK hangs remain unverified until native Linux tests run.
- **Performance Findings**: Both Tier 1 (~`3.2 ms`) and Tier 2-YUV (~`3.3 ms`) meet `<= 10 ms` on Apple M1; CPU RGBA fails latency efficiency goals (`~8.8 ms`).
- **Security Implications**: Strict binary array buffer transfer with bounded ring buffers (`drops old frames` under backpressure) prevents WebView OOM/UI freeze; zero remote pixels cached to disk.
- **Remaining Risks / Validation Required**: Run `pocs/poc-03-cross-webview-video/harness/index.html` natively inside Windows `WebView2` and Linux `WebKitGTK 4.1` (Ubuntu/Debian/Fedora + NVIDIA DMA-BUF flag matrix).

---

### ADR-006: WebRTC Transport & Rust Stack Selection (`webrtc-rs 0.12` Selected Over `str0m 0.7` for MVP)
- **Status**: Accepted (`[BENCHMARKED ON MACOS + LOCAL COTURN; STAGING TURNS-443 PENDING]`)
- **Selected Approach**: Standardize on **`webrtc-rs` (`webrtc 0.12`)** behind the trait boundary in `crates/session`, paired with mandatory RFC 8831 **16 KiB SCTP chunking**, `buffered_amount()` backpressure yields, prioritized TX scheduling (`input-*` > video > `file-transfer`), and **`ADR-007` Ed25519 SDP signature attestation**.
- **Rejected Alternatives**: Adopting `str0m 0.7` directly for MVP (requires building and security-auditing a custom external async TURN UDP/TCP/TLS-443 allocation client); proprietary UDP protocol (`ADR-006`).
- **Decision**: Build Phase 2/3 transport on `webrtc-rs 0.12` while keeping `TransportSession` strictly decoupled so `str0m` remains a drop-in Phase 4+ optimization candidate if profiling demands sans-I/O CPU reductions.
- **Reason**: `webrtc-rs` passed direct P2P, ICE restart, Coturn STUN, Coturn forced TURN-UDP relay, 5 DataChannels, NACK+TWCC, and SHA-256 file integrity immediately, eliminating MVP relay-protocol implementation risk.
- **Alternatives**: `str0m 0.7` + custom TURN client crate; raw QUIC (`quinn`).
- **Advantages**: Production Coturn STUN/TURN UDP/TCP/TLS support built in, async Tokio ergonomics, verified DataChannel + RTP delivery.
- **Disadvantages**: ~2.0× higher CPU time than `str0m` (`158.8 ms` vs `78.6 ms` in identical P2P benchmark); closes DataChannel if unpaced 64 KiB SCTP bursts exceed stream buffer.
- **Measured Evidence (`POC_04_WEBRTC_EVALUATION.md`)**:
  - **States**: *Implemented (`webrtc-rs-bench`, `str0m-bench`), Executed & Benchmarked on macOS `arm64` + local `Coturn 4.19.2`, CA-signed `turns://` staging pending*.
  - `webrtc-rs 0.12`: P2P+ICE restart (`32.46 ms` handshake, `2.64 ms` renegotiation, `0.26 ms` DC RTT, `158.8 ms` CPU, `12.86 MB` RSS); Coturn STUN (`7.25 ms` handshake, `207.51 Mbps` SHA-256); Coturn Forced TURN UDP (`2036.78 ms` handshake, `1.65 ms` avg RTT, `135.69 Mbps` SHA-256); `turns://` self-signed rejected/timed out as expected.
  - `str0m 0.7`: P2P (`8.83 ms` handshake, `133.04 Mbps`, **`78.60 ms` CPU**, `11.39 MB` RSS); Impaired 5% loss / 40ms jitter / 1000 kbps + 300ms outage (`1046.55 ms` handshake, `745.89 ms` recovery, `524288 B` SHA-256 verified, `8933 ms` HoL telemetry latency under un-prioritized bulk transfer).
  - Observed failure case: `webrtc-rs` threw `state=Closed` at chunk 4 on unpaced `64 KiB` bursts -> fixed cleanly with `16 KiB` chunks + `buffered_amount() > 256 KiB` backpressure.
- **Compatibility Limitations**: `str0m` lacks built-in TURN; `webrtc-rs` requires valid CA-signed certs for `turns://:443`.
- **Performance Findings**: `webrtc-rs` handles loopback/TURN throughput up to `135–207 Mbps` cleanly at `< 16.2 MB` RSS; `str0m` saves ~50% CPU in tight loops.
- **Security Implications**: DTLS-SRTP alone does not defeat compromised signaling MITM — `ADR-007` Ed25519 signature over `(session_id, role, dtls_fingerprint_sha256, sig_nonce)` was verified to reject 1-char SDP mutations (`sdp_tamper_rejected: true`).
- **Remaining Risks / Validation Required**: Staging test of `turns://:443` with valid CA certificate across two distinct WAN NATs / symmetric corporate firewalls.

---

### ADR-007: Ed25519 Device Identity & Signed SDP Fingerprint Anti-MITM Binding
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Every device generates an on-device **Ed25519** keypair stored in OS Keychain / DPAPI; every WebRTC SDP Offer/Answer **must** include an Ed25519 signature binding `(session_id, role, dtls_fingerprint_sha256, sig_nonce)`, supplemented by a 6-character visual SAS.
- **Reason**: Ensures a compromised signaling server or TLS proxy cannot swap DTLS certificates to MITM a remote session, and ensures a guessed 9-digit Device ID can never impersonate a host.
- **Alternatives**: Trusting signaling server SDP verbatim (vulnerable to signaling compromise); passwords-only auth.
- **Advantages**: True cryptographic end-to-end peer verification; zero server knowledge of private keys.
- **Disadvantages**: Slightly more complex WebSocket handshake and SDP wrapper logic.
- **Risks**: Loss of OS keystore wipes device identity (mitigated by re-registration + account-linked device recovery/revocation).
- **Validation Required**: Integration test mutating SDP `a=fingerprint` by 1 byte and verifying immediate abort.

---

### ADR-008: NestJS Modular Monolith + PostgreSQL 16 + Redis 7
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Implement the entire backend control plane and WebSocket signaling gateway as a single **NestJS (Node.js 22 + TypeScript)** modular monolith (`apps/api`) backed by **PostgreSQL 16+** and **Redis 7+**.
- **Reason**: Avoids premature microservices operational drag during MVP while keeping clean domain module boundaries (`auth`, `devices`, `signaling`, `sessions`, `billing`, `audit`) for horizontal scaling or future extraction.
- **Alternatives**: Microservices (Go/Rust/Node split); Serverless/Lambda (poor fit for stateful long-lived WebSocket signaling).
- **Advantages**: Fast iteration, single deployment pipeline, transactional integrity across devices/sessions/billing, shared TypeScript DTOs.
- **Disadvantages**: Signaling WebSocket memory and REST API share process scaling unit (mitigated by stateless horizontal replicas + Redis Pub/Sub).
- **Risks**: Heavy WebSocket fan-out competing with CPU-heavy endpoints if unmonitored (mitigated by Argon2id worker threads & rate limits).
- **Validation Required**: Load test 5,000 concurrent idle WebSockets + Argon2id login bursts in staging.

---

### ADR-009: Self-Hosted Coturn Relay With Ephemeral HMAC & SSRF Hardening
- **Status**: Accepted (`[VERIFIED]` Coturn feature, `[PROPOSED]` hardening)
- **Decision**: Deploy self-hosted **Coturn** on Linux VPS nodes (`network_mode: host`) using `use-auth-secret` ephemeral HMAC-SHA1 credentials (10-minute TTL) issued by NestJS, strict `denied-peer-ip` RFC1918/loopback/link-local blocks, and TLS on port `443`.
- **Reason**: Predictable relay bandwidth cost, full control over SSRF protections and multi-region placement, and corporate firewall traversal via `turns:` port 443.
- **Alternatives**: Managed third-party TURN SaaS (high per-GB video relay costs at scale).
- **Advantages**: Zero vendor lock-in, sub-second credential issuance without DB writes, strong SSRF defense.
- **Disadvantages**: Ops team owns VPS bandwidth monitoring, TLS cert rotation, and DDoS protection.
- **Risks**: Misconfigured `denied-peer-ip` exposing VPC internal services (`169.254.169.254`).
- **Validation Required**: Automated SSRF probe test + TURN TLS-443 throughput test in staging.

---

### ADR-010: Cross-Platform Input Normalization & Dual-Channel Delivery
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Normalize pointer coordinates to `[0.0, 1.0]` per target `display_id`, transmit canonical USB HID / physical key codes with configurable cross-OS modifier mapping (`Cmd` ↔ `Ctrl` for macOS↔Win/Linux; 1:1 `Ctrl`/`Super` for Win↔Linux), and split traffic across two SCTP DataChannels: `input-reliable` (clicks/keys) and `input-unreliable` (`maxRetransmits: 0` for mouse moves/scrolls).
- **Reason**: Prevents packet loss on high-frequency cursor movement from causing head-of-line blocking while guaranteeing key-up events are never lost (no stuck keys), and bridges Windows physical VirtualDesk, macOS logical Retina points, Wayland fractional stream regions, and X11 `XRandR` coordinates cleanly.
- **Alternatives**: Single reliable channel for all input (head-of-line lag spikes); raw OS pixel coordinates (breaks on Retina/mixed-DPI).
- **Advantages**: Snappy pointer feel under packet loss; accurate cross-DPI clicking; safe keyboard state.
- **Disadvantages**: Slight protocol complexity maintaining two input channels.
- **Risks**: Out-of-order edge case if mouse-up arrives right before a stale mouse-move (mitigated by sequence numbers on `input-unreliable`).
- **Validation Required**: High-loss (5%) + 200 ms latency matrix tests (`TESTING_STRATEGY.md`).

---

### ADR-011: E2EE Peer-to-Peer File Transfer Over SCTP DataChannels
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Stream files peer-to-peer over the dedicated `file-transfer` SCTP DataChannel in 64 KiB chunks with credit-based flow control (max 8 unacked chunks), strict path sanitization, and streaming SHA-256 verification; store metadata-only records on the server when account-linked.
- **Reason**: Zero server storage costs, full E2EE privacy (even over TURN), and bounded memory usage without starving video/input streams.
- **Alternatives**: S3 presigned cloud upload/download relay (breaks E2EE unless extra client encryption added, adds storage cost & latency).
- **Advantages**: Direct LAN speeds on local networks; zero server payload exposure.
- **Disadvantages**: Both peers must remain online during transfer (acceptable for interactive remote desktop sessions).
- **Risks**: SCTP buffer saturation hurting input latency if flow control is mis-tuned.
- **Validation Required**: 250 MB file transfer concurrent with active cursor/keyboard latency test.

---

### ADR-012: Monorepo Layout (Cargo Workspace + pnpm Workspaces)
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Organize all Rust crates, Tauri desktop app, NestJS API, Next.js web/SaaS apps, SQL migrations, and Docker/Nginx/Coturn infra in one monorepo (`SYSTEM_ARCHITECTURE.md` Section 3).
- **Reason**: Enables atomic cross-layer protocol changes (`remotex-protocol` ↔ `packages/shared-types` ↔ `apps/api`) and consistent CI verification.
- **Alternatives**: Separate repos for desktop, backend, and web.
- **Advantages**: Single source of truth for DTOs, migrations, and docs; unified CI/CD.
- **Disadvantages**: CI must use path filtering and target-gated Cargo dependencies (`[target.'cfg(target_os = ...)'.dependencies]`) so web-only or single-OS edits do not trigger unrelated native platform builds.
- **Risks**: Slow CI queues if caching (`sccache`, `pnpm` store) is omitted.
- **Validation Required**: Configure workspace build + path-filtered CI in Phase 1.

---

### ADR-013: Code Signing, Apple Notarization, Installers & Signed Auto-Updates
- **Status**: Accepted (`[VERIFIED]` OS requirements, `[PROPOSED]` pipeline)
- **Decision**: Distribute Windows via Authenticode-signed NSIS + WiX v4 MSI installers, macOS via Developer ID + Hardened Runtime + Apple-Notarized Universal2 `.dmg`, and Linux via GPG-signed `.deb` / `.rpm` repositories + AppImage, delivering in-app updates through Tauri 2's Ed25519-signed HTTPS updater (and native APT/DNF repos on Linux).
- **Reason**: Avoids Gatekeeper blocks and Windows SmartScreen warnings, preserves macOS TCC permissions across upgrades, integrates cleanly with Ubuntu/Debian/Fedora package managers, and cryptographically secures auto-updates.
- **Alternatives**: Unsigned binaries / custom DIY auto-updater.
- **Advantages**: High user trust, enterprise MSI readiness, strong update supply-chain security.
- **Disadvantages**: Requires paid signing certs (Apple Developer Program + Windows OV/Azure Trusted Signing) before public beta.
- **Risks**: Signing key compromise or cert expiration breaking updates (mitigated by cloud HSM + monitoring cert expiry).
- **Validation Required**: Clean VM Gatekeeper (`spctl`) and SmartScreen verification before Phase 4 launch.

---

### ADR-014: Process Model Evolution (MVP Interactive App → Post-MVP Service + Helper)
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Run MVP as a single interactive user-session process (`RemoteX.exe` / `RemoteX.app` / `remotex-desktop`) and defer the privileged background daemon + session helper split (`RemoteXService` in Session 0 / macOS `LaunchDaemon` + `LaunchAgent` / Linux `systemd` service) to Phase 5+ (`POST-01` Unattended Access).
- **Reason**: Interactive user consent is mandatory for MVP; premature Session 0 / `LaunchDaemon` IPC splits slow down capture/TCC iteration without delivering MVP value.
- **Alternatives**: Building a Windows Service + macOS LaunchDaemon in MVP.
- **Advantages**: Faster, cleaner MVP delivery; zero elevated attack surface in v1.
- **Disadvantages**: MVP cannot control UAC Secure Desktop or stay reachable when logged out (explicitly documented as Post-MVP `POST-01`).
- **Risks**: Trait boundaries must stay clean so Post-MVP service extraction wraps `remotex-core` cleanly.
- **Validation Required**: Ensure `InputInjector`/`ScreenCapturer` hold no UI-thread assumptions.

---

### ADR-015: Database Multi-Tenancy, Row-Level Security & Append-Only Audit Logs
- **Status**: Accepted (`[VERIFIED]` Postgres RLS, `[PROPOSED]` schema)
- **Decision**: Isolate user and organization data in PostgreSQL 16+ via **Row-Level Security (RLS)** policies bound to transaction-local GUCs and enforce immutability on `audit_logs` via revoked privileges + `BEFORE UPDATE OR DELETE` trigger.
- **Reason**: Defense-in-depth prevents a missing `WHERE` clause in an application service from leaking another tenant's devices or session history.
- **Alternatives**: Application-layer filtering only.
- **Advantages**: Database-enforced tenant boundary and tamper-resistant security ledger.
- **Disadvantages**: Requires consistent transaction helper middleware in NestJS DB queries.
- **Risks**: Connection pool GUC leakage if `SET` is used instead of transaction-scoped `SET LOCAL`.
- **Validation Required**: Integration tests verifying `SET LOCAL` isolation and `UPDATE`/`DELETE` rejection on `audit_logs`.

---

### ADR-016: Next.js Web & SaaS Surface Separation (`web`, `dashboard`, `admin`)
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Deploy three focused Next.js (App Router, Tailwind CSS, shadcn/ui) apps (`apps/web` marketing/downloads, `apps/dashboard` customer portal, `apps/admin` internal ops) sharing UI primitives via `packages/ui` and DTOs via `packages/shared-types`.
- **Reason**: Isolates public SEO/marketing caching from authenticated customer sessions and allows strict VPN/IP + MFA access policies on `admin.remotex.io`.
- **Alternatives**: Monolithic single Next.js app serving marketing, customer, and internal admin routes on one origin.
- **Advantages**: Independent security headers/CSP and network ACLs for internal admin; clean domain separation (`remotex.io`, `app.remotex.io`, `admin.remotex.io`).
- **Disadvantages**: Three lightweight Next.js container builds in CI/CD.
- **Risks**: Styling drift if `packages/ui` isn't used consistently.
- **Validation Required**: Verify strict origin/cookie isolation and admin network ACLs in Phase 4.

---

### ADR-017: Linux Native Integration Architecture (Wayland PipeWire/Portal/`libei` + X11 Adapter & Packaging)
- **Status**: Proposed (`[IMPLEMENTED IN POC #5; TARGET-GATED CHECKED ON MACOS HOST; NATIVE LINUX RUNTIME BLOCKED]`)
- **Selected Approach**: Target Ubuntu (24.04/22.04), Debian (12/13), and Fedora (40/41+) via `native/linux` strictly isolated behind `cfg(target_os = "linux")`, dispatching dynamically between a **Wayland adapter** (`ashpd` ScreenCast/RemoteDesktop/Clipboard portals + `pipewire` + `reis`/`libei` input with D-Bus fallback) and an **X11 adapter** (`x11rb` `MIT-SHM`/`XDamage`/`XTest`/`XRandR`), evaluated alongside VA-API / NVENC / OpenH264 BSD codecs.
- **Rejected Alternatives**: X11-only support (fails modern Ubuntu 24.04 / Fedora 40+ Wayland); privileged root `/dev/uinput` daemon; deferring Linux out of MVP.
- **Decision**: Maintain dual Wayland + X11 adapter modules in `native/linux` and block Phase 2 Linux capture/input lock until live GNOME & KDE tests complete.
- **Reason**: Wayland and X11 expose incompatible consent, buffer (`DMA-BUF` vs `MIT-SHM`), and coordinate scaling mechanisms.
- **Alternatives**: XWayland-only shims (unreliable/blocked by modern compositors for full desktop).
- **Advantages**: Zero root elevation required, full compliance with portal revocation, zero macOS/Windows dependency bleed.
- **Disadvantages**: Separate Wayland vs X11 + GNOME vs KDE test burden, missing reliable `WebCodecs` in `WebKitGTK 4.1`.
- **Measured Evidence (`POC_05_LINUX_PIPELINE.md`)**:
  - **States**: *Implemented (`wayland.rs`, `x11.rs`, `codecs.rs`), Dependency resolution & `cargo check` Passed (`ashpd 0.9.3`, `pipewire 0.8.0`, `reis 0.3.0`, `x11rb 0.13.2`), Stub executed (`BLOCKED_NON_LINUX_HOST`), Native Linux GNOME/KDE Hardware Validation **BLOCKED***.
- **Compatibility Limitations**: `libei` (`ConnectToEIS`) availability varies across older distros (Ubuntu 22.04/Debian 12 require D-Bus fallback); NVIDIA Wayland compositors risk DMA-BUF failure.
- **Performance Findings**: *Unmeasured — BLOCKED until native Linux host execution.*
- **Security Implications**: Strictly obeys interactive XDG Portal consent & user revocation; never spoofs portals or probes `/dev/uinput`.
- **Remaining Risks / Validation Required**: Run `pocs/poc-05-linux-media` and `pocs/poc-03-cross-webview-video` across Ubuntu 24.04, Ubuntu 22.04, Debian 12, and Fedora 40/41 (GNOME & KDE Plasma 6 separately).

---

### ADR-018: Supabase Managed PostgreSQL & Server-Side SDK Integration
- **Status**: Accepted (`[PROPOSED]`)
- **Decision**: Integrate **Supabase** as the managed PostgreSQL 16+ database and typed SDK provider (`@supabase/supabase-js`) inside the NestJS modular monolith (`apps/api`, using `SUPABASE_SECRET_KEY` strictly server-side in gitignored `apps/api/.env`) alongside a browser-safe publishable client in `apps/dashboard` (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), while retaining NestJS, Redis, WebSocket signaling, and Coturn unchanged.
- **Reason**: Accelerates Phase 1 database provisioning, managed backups, and RLS-backed REST/client access without replacing RemoteX's real-time WebSocket signaling, Ed25519 Device PoP auth, or Coturn relay control plane.
- **Alternatives**: Self-hosted PostgreSQL container on VPS from day 1; replacing NestJS auth/signaling completely with Supabase Auth + Realtime (poor fit for Ed25519 Device PoP and ephemeral Coturn HMAC coordination).
- **Advantages**: Managed PostgreSQL 16+ with zero manual DB ops during early phases, strict separation of secret vs. publishable keys, and seamless alignment with existing `database/migrations/0001_initial_schema.sql` RLS policies.
- **Disadvantages**: Requires keeping `SUPABASE_SECRET_KEY` strictly isolated from frontend apps and rotating keys immediately if exposed; direct `pg`/RLS GUC transactions for `app.current_user_id` still require `DATABASE_URL` when bypassing PostgREST.
- **Risks**: Accidental exposure of `SUPABASE_SECRET_KEY` in client bundles or git commits (mitigated by `.gitignore`, `.env.example` placeholders, and `createSupabaseBrowserClient()` secret-prefix rejection guard).
- **Validation Required**: Run `pnpm build`, `pnpm typecheck`, and `pnpm --filter @remotex/api verify:supabase` against the live project, then apply `database/migrations/0001_initial_schema.sql` and verify RLS + `audit_logs` immutability.

---

### ADR-019: Phase 1 Monorepo Directory Adaptation (`crates/*` + `native/{windows,macos,linux}`)
- **Status**: Accepted (`[IMPLEMENTED]`)
- **Decision**: Organize the Rust workspace into 8 OS-independent crates under `crates/{common,core,device-identity,platform,capture,input,session,crypto}` and 3 strictly isolated OS adapter crates under `native/{windows,macos,linux}` (with `infrastructure/` for Docker/Coturn/Nginx/Monitoring), adapting Phase 0's conceptual `crates/remotex-platform-*` layout cleanly without duplicating modules.
- **Reason**: Keeps platform-independent core abstractions cleanly separated from Windows, macOS, and Linux native dependencies while preserving all Phase 0 trait contracts and target-gating invariants (`ADR-001`, `ADR-012`, `ADR-017`).
- **Alternatives**: Refactoring existing files or duplicating crates under two naming schemes.
- **Advantages**: Zero code duplication, clear boundary between OS-independent Rust core and OS-native adapters, and `unsafe_code = "forbid"` enforced across the workspace.
- **Disadvantages**: Minor naming difference from Phase 0 conceptual diagrams (documented in `docs/PROJECT_STRUCTURE.md`).
- **Risks**: Unintended cross-OS dependency imports if `cfg(target_os)` is omitted in future phases.
- **Validation Required**: `cargo check --workspace`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace` on Linux, macOS, and Windows CI runners.

---

### ADR-020: 7-Role Enterprise RBAC, Role-Escalation Hierarchy & Organization-Wide MFA Enforcement
- **Status**: Accepted (`[IMPLEMENTED — CONTROL PLANE]`)
- **Decision**: Extend [`OrganizationsService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/organizations/organizations.service.ts) and [`org_role`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0003_phase5_enterprise_rbac_unattended.sql) from 4 Phase 3 roles (`owner`, `admin`, `member`, `auditor`) to all 7 enterprise roles (`owner`, `admin`, `it_admin`, `support_agent`, `team_manager`, `member`, `auditor`) governed by an explicit permission matrix (`ROLE_PERMISSIONS`), strict `GRANTABLE_BY` hierarchy (only `owner` may grant/modify `owner` or `admin`), last-owner protection, SHA-256-hashed single-use email-bound invitations, and optional org-wide MFA enforcement (`enforceMfa`). Tighten `DevicesService` so org reads require `devices.view` and org device mutations/revocations require `devices.manage`.
- **Reason**: Closes the Phase 3 gap where any organization member could view or mutate organization devices, prevents privilege escalation by non-owners, and provides backend-enforced multi-tenant authorization prior to UI exposure.
- **Alternatives**: Delegating permissions purely to frontend route guards or Supabase RLS alone without NestJS RBAC.
- **Advantages**: Single authoritative backend permission table (`assertPermission`), cross-tenant 403 uniformity, explicit audit logging of every role/member/team change.
- **Disadvantages**: State remains in-memory in `OrganizationsService` until persistent PostgreSQL/Supabase repositories are wired in; custom per-user permission overrides are deferred.
- **Risks**: Migration [`0003_phase5_enterprise_rbac_unattended.sql`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0003_phase5_enterprise_rbac_unattended.sql) adds enum values that must be applied outside a single transaction or pre-committed before dependent statements.
- **Validation Required**: [`phase5-enterprise-rbac-unattended.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/__tests__/phase5-enterprise-rbac-unattended.spec.ts) (passed) + live Supabase `0003` migration verification when applied.

---

### ADR-021: Flat Enterprise Device Groups, Typed Bulk Action Confirmation & Formula-Safe Inventory Export
- **Status**: Accepted (`[IMPLEMENTED — CONTROL PLANE]`)
- **Decision**: Implement flat per-organization [`device_groups`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/device-groups/device-groups.service.ts) mapped to optional teams (`assignedTeamId`), bounded bulk selection (1–500 UUIDs), mandatory `confirm: true` for non-empty group deletion and bulk policy updates, mandatory typed confirmation (`REVOKE <n> DEVICES`) for bulk revocation, and CSV inventory exports with spreadsheet formula-prefix neutralization (`csvCell`), explicitly excluding arbitrary shell/command execution.
- **Reason**: Flat groups map cleanly to PostgreSQL indexes and `support_agent` / `team_manager` team assignments without recursive tree traversal bugs; typed confirmation prevents accidental fleet-wide lockouts.
- **Alternatives**: Nested arbitrary-depth device trees or silent best-effort partial bulk updates.
- **Advantages**: Atomic cross-tenant rejection if any device UUID falls outside the org, safe non-destructive group deletion, honest `capabilities: 'unreported'` inventory reporting.
- **Disadvantages**: Deep hierarchical OUs require either flattening or an explicit future migration (`ltree`/closure table).
- **Risks**: In-memory group mappings must be hydrated from Supabase before multi-instance API scaling.
- **Validation Required**: [`phase5-enterprise-rbac-unattended.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/__tests__/phase5-enterprise-rbac-unattended.spec.ts) (passed).

---

### ADR-022: Opt-In Unattended Access Control Plane (`scrypt` Hashing, Ed25519 Key-Version Trust Binding & 60s Single-Use Tokens)
- **Status**: Accepted (`[IMPLEMENTED — CONTROL PLANE; NATIVE HOST DAEMON BLOCKED]`)
- **Decision**: Separate opt-in unattended access into [`UnattendedAccessService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/unattended-access/unattended-access.service.ts) requiring explicit `securityWarningAcknowledged: true`, 12–128 char strong credential hashed with `crypto.scryptSync` (`N=16384, r=8, p=1`), mandatory MFA enforcement when configured/org-mandated, Ed25519 proof-of-possession + `viewerKeyVersion` trusted-device binding, principal & UTC time-window policy checks, 5-attempt / 15-minute brute-force lockout, least-privilege permission intersection, 60-second SHA-256-indexed single-use redemption tokens, `unattended.session_started` host notifications, and instant `hostEmergencyRevoke`. Keep host OS daemon services (`ADR-014`) stopped until Phase 2 native capture/input engines are built.
- **Reason**: Enforces strict opt-in cryptographic accountability without blocking Phase 3 security invariants or simulating non-existent native desktop capture.
- **Alternatives**: Allowing unattended toggle via generic `PATCH /devices/:id`, plaintext/unsalted tokens, or bypassing MFA/trusted-device checks.
- **Advantages**: Credential hashes never leave the backend (`REVOKE SELECT (credential_hash)` in SQL + sanitized DTOs + `AuditService` redaction), viewer key rotation invalidates stale trust automatically, and token replay is prevented atomically.
- **Disadvantages**: Cannot establish actual live remote desktop sessions until Phase 2 native media/input and OS service daemons are implemented.
- **Risks**: Live desktop unattended UX requires future OS service privilege design (`Windows Service` Session 0 isolation vs interactive user session helper, macOS `LaunchAgent` TCC scope, Linux XDG Portal persistence limitations).
- **Validation Required**: [`phase5-enterprise-rbac-unattended.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/__tests__/phase5-enterprise-rbac-unattended.spec.ts) (passed) + future Phase 2 native host integration HIL tests.

---

### ADR-023: Backend-Only AI Provider Gateway (`AI_PROVIDER_ADAPTER`) & Privacy-First Diagnostic Boundary
- **Status**: Accepted (`[IMPLEMENTED — CONTROL PLANE; DEFAULT DISABLED]`)
- **Decision**: Route all AI explanation calls strictly through [`apps/api/src/modules/ai/`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/ai/ai.service.ts) behind the `AI_PROVIDER_ADAPTER` interface (`disabled` by default, `openai_compatible` HTTPS adapter when configured), keeping all provider keys, quotas, redaction (`redactSensitiveText`), forbidden-key denylists, `<untrusted_diagnostic_data>` isolation, and output safety checks (`validateAiStructuredOutput`) strictly server-side. Never grant the AI adapter tool-calling permissions or access to screens, keystrokes, clipboard, or files.
- **Reason**: Prevents client-bundle key leakage, enforces organization `aiEnabled` policies and per-user/org request/budget limits uniformly, and prevents prompt injection from driving host actions.
- **Alternatives**: Calling provider SDKs directly from Tauri or Next.js clients, or allowing LLM responses to trigger host/OS mutations.
- **Advantages**: Safe graceful fallback to deterministic rule engines when unconfigured, timed out, over budget, or rejecting unsafe outputs.
- **Disadvantages**: Live natural-language explanations require an operator-provisioned API endpoint and key before activation.
- **Risks**: Unscrubbed PII if future endpoints accept unstructured notes without passing `assertNoForbiddenDiagnosticKeys` and `redactSensitiveText`.
- **Validation Required**: [`phase6-ai-diagnostics-security.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/__tests__/phase6-ai-diagnostics-security.spec.ts) (passed with `SpyAiProviderAdapter`; live provider pending operator key).

---

### ADR-024: Privacy-Minimised Local Health Metrics (`crates/diagnostics` + `sysinfo`) & Deterministic Rule Baseline
- **Status**: Accepted (`[IMPLEMENTED — MACOS TESTED; WIN/LINUX COMPILED]`)
- **Decision**: Isolate local hardware metric collection in [`crates/diagnostics`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/diagnostics/src/lib.rs) using `sysinfo 0.40.5` (`default-features = false`, `system` + `disk`), omitting mount strings/paths/hostnames/process lists, reporting unreadable or unimplemented telemetry explicitly as `null` / `unavailableMetrics`, and computing device health scores and connection diagnostic patterns deterministically in [`diagnostics-engine.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/ai/diagnostics-engine.ts).
- **Reason**: Guarantees zero fabricated metrics, honest reporting of missing Phase 2 WebRTC/media telemetry, and separation between observed facts and AI-generated narratives.
- **Alternatives**: Shelling out to OS CLI utilities (`top`, `df`, `wmic`) or using LLM estimates to score device health.
- **Advantages**: Pure Rust (`unsafe_code = "forbid"` in workspace crate), repeatable numeric thresholds, zero dependency on an active AI provider.
- **Disadvantages**: Adds `sysinfo 0.40.5` (~200 ms CPU sample interval offloaded via `spawn_blocking`).
- **Risks**: Linux container/Flatpak sandbox visibility differences require native Linux verification.
- **Validation Required**: `cargo test -p remotex-diagnostics` (3/3 passed on Apple M1) + Windows/Linux native host QA.

---

### ADR-025: OAuth 2.0 PKCE/Client-Credentials & Scoped Public API Separation
- **Status**: Accepted (`[IMPLEMENTED — CONTROL PLANE]`)
- **Decision**: Expose third-party APIs strictly under `/api/v1/oauth/*`, `/api/v1/developer/*`, and `/api/v1/public/*` ([`DeveloperPlatformModule`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/developer-platform/developer-platform.module.ts)), isolated from `/api/v1/admin/*` and `/v1/ws` desktop signaling. Require S256 PKCE for Authorization Code flows, `scryptSync` hashed secrets (`client_secret_hash`) for Client Credentials, single-use refresh token rotation with family-wide reuse revocation, explicit `PUBLIC_API_SCOPES`, and server-side plan rate/monthly limits from `BillingService`. Permanently exclude remote keyboard/mouse input, shell execution, and ROPC (`grant_type=password`).
- **Reason**: Prevents third-party apps from bypassing host consent, leaking client secrets, or accessing internal admin/signaling surfaces.
- **Alternatives**: Reusing Supabase user JWTs directly for third-party integrations or issuing long-lived non-rotatable static API keys.
- **Advantages**: Immediate app-level suspension & token revocation, automatic theft detection via refresh reuse revocation, per-plan API throttling.
- **Disadvantages**: State currently held in memory pending Supabase repository wiring for `0005_phase7_developer_platform.sql`.
- **Risks**: Unapplied SQL schema (`0005`) until operator review.
- **Validation Required**: [`phase7-developer-platform.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/__tests__/phase7-developer-platform.spec.ts) (passed against loopback server + `@remotex/sdk`).

---

### ADR-026: Anti-SSRF & Anti-DNS-Rebinding Signed Webhook Platform
- **Status**: Accepted (`[IMPLEMENTED — CONTROL PLANE]`)
- **Decision**: Require HTTPS URLs for webhooks (`webhooks.service.ts` + `webhook-ssrf.util.ts`), disallow embedded credentials and redirects (`redirect: 'error'`), block private/loopback/link-local/metadata IPv4 and IPv6 ranges (including `::ffff:*`), re-resolve DNS immediately before every outbound delivery, sign payloads with HMAC-SHA256 (`t=<ts>,v1=<hex>`), and auto-disable failing endpoints (`disabled_failing`) after 5 consecutive failures.
- **Reason**: Webhooks run from backend servers inside VPC/infrastructure networks; re-validating resolved IPs at connect time mitigates time-of-check/time-of-use DNS rebinding toward cloud metadata endpoints (`169.254.169.254`).
- **Alternatives**: Validating URL syntax only at creation time or allowing HTTP/redirects.
- **Advantages**: Blocks SSRF at both creation and dispatch, verified deterministically against DNS-rebinding test cases.
- **Disadvantages**: Outbound retry state is currently in memory; live internet delivery awaits staging worker queue integration.
- **Risks**: Custom DNS socket pinning at TCP connect level (`lookup` hook on custom HTTP agent) should be added alongside `validateWebhookTargetUrl` before public SaaS rollout.
- **Validation Required**: `phase7-developer-platform.spec.ts` + `@remotex/sdk` HMAC verification tests (passed).

---

### ADR-027: Unified TypeScript/Node SDK (`@remotex/sdk`) & Strict Sandbox Isolation
- **Status**: Accepted (`[IMPLEMENTED — TS/NODE ONLY; PYTHON/JAVA DEFERRED]`)
- **Decision**: Deliver a single zero-runtime-dependency TypeScript/Node.js SDK ([`packages/sdk`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/packages/sdk/src/index.ts)) covering OAuth PKCE/Client-Credentials, Public API v1, `Idempotency-Key`, retries, and webhook HMAC verification, while deferring Python and Java SDKs until dedicated CI test harnesses exist. Partition OAuth applications into `sandbox` (`rx_cid_sbx_*`) and `production` (`rx_cid_prd_*`) environments so sandbox tokens never access production records.
- **Reason**: Avoids shipping untested multi-language stubs while giving TS/Node developers a real, integration-tested SDK and safe sandbox fixtures.
- **Alternatives**: Generating unverified Python/Java stubs or letting sandbox tokens read real staging/production devices.
- **Advantages**: Zero dependency supply-chain bloat in SDK, real loopback integration test coverage in `apps/api`.
- **Disadvantages**: Python/Java teams remain queued for follow-up milestone.
- **Risks**: None in sandbox/prod partition (`403 SANDBOX_ENVIRONMENT_ISOLATION` verified).
- **Validation Required**: `sdk.spec.ts` (3/3) + `phase7-developer-platform.spec.ts` (4/4).

---

### ADR-028: Multi-Instance WebSocket Signaling via Bounded Redis TTL Mailbox & Lua Ownership Fencing
- **Status**: Accepted (`[IMPLEMENTED — LOCAL MULTI-INSTANCE VERIFIED]`)
- **Decision**: Coordinate multi-instance NestJS WebSocket signaling (`/v1/ws`) in [`SignalingGateway`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/signaling/signaling.gateway.ts) and [`RedisStoreService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/common/security/redis-store.service.ts) using a bounded Redis TTL mailbox (`ws:mailbox:<deviceUuid>`, max 64 entries, 60s TTL) paired with Pub/Sub wakeup (`remotex:ws:wakeup`), atomic `LRANGE`+`DEL` drain, Lua compare-and-delete socket ownership fencing (`ws:owner:<deviceUuid>`), and graceful `server.draining` (`1012`) notifications.
- **Reason**: Pure Redis Pub/Sub drops SDP/ICE frames if a client momentarily disconnects or switches instances during rolling deploys, and naive `close` handlers allow stale sockets to overwrite newer online presence on another replica.
- **Alternatives**: Sticky sessions alone (fails during instance restarts), Kafka/NATS (excessive operational complexity for ephemeral signaling), or un-fenced Pub/Sub.
- **Advantages**: Zero dropped signaling messages across instance drains, race-free presence ownership, bounded memory footprint, zero extra infrastructure beyond Redis.
- **Disadvantages**: Mailbox TTL caps offline buffering at 60 seconds (intended for reconnects, not durable offline chat).
- **Validation Required**: `phase8-ha-scalability-reliability.spec.ts` (`5/5` passed against 2 live NestJS instances + ephemeral Redis) and `scripts/phase8-load-benchmark.ts` (cross-instance ICE p95 `6.58 ms`, drain->reconnect `4.43 ms`).

---

### ADR-029: Regional TURN Health/Capacity Failover & Single-Primary Supabase Residency Model
- **Status**: Accepted (`[IMPLEMENTED — 0 CLOUD REGIONS DEPLOYED]`)
- **Decision**: Track 4 target regions (`ap-south-1`, `ap-southeast-1`, `eu-central-1`, `us-east-1`) in [`RelayService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/relay/relay.service.ts) with deterministic `FAILOVER_ORDER`, health/allocation/bandwidth gating, and fail-closed `503 NO_HEALTHY_TURN_RELAY` exhaustion. Retain a single-primary Supabase PostgreSQL write authority (`ap-south-1` baseline) with explicit `organizations.primary_region` metadata (`0006` migration, unapplied) rather than silently replicating customer PII across regions.
- **Reason**: Multi-region API/TURN containers do not create multi-region database HA, and advertising unhealthy/saturated relays causes user connection timeouts.
- **Alternatives**: Unconditional static TURN URL lists, premature active-active multi-region Postgres, or deploying idle regions before demand exists.
- **Advantages**: Deterministic regional failover, explicit regulatory residency posture, `$0.00/mo` idle cloud spend (`enabled = false` in OpenTofu blueprint).
- **Disadvantages**: Cross-region writes incur WAN RTT to the primary Supabase region until read replicas/multi-region strategy is approved.
- **Validation Required**: Unit/integration tests passed; live cloud Coturn throughput and inter-region WAN RTT remain pending first staging deployment.

---

### ADR-030: Graceful Redis Outage Degradation & Readiness Draining Probes
- **Status**: Accepted (`[IMPLEMENTED — VERIFIED]`)
- **Decision**: Configure `ioredis` with `maxRetriesPerRequest: 1` and `enableOfflineQueue: false`, wrap all [`RedisStoreService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/common/security/redis-store.service.ts) commands in `try/catch` falling back to bounded in-memory state (`mode: 'degraded_memory_fallback'`), and expose separate `/api/v1/health/live` (`200` process alive) and `/api/v1/health/ready` (`503` when draining, DB unreachable, or no healthy TURN region). Never treat Redis as the sole durable store.
- **Reason**: Prevents Redis hiccups from stalling control-plane HTTP pools or causing cascading OOM via unbounded offline command queues, while letting Nginx drain dying replicas cleanly before `SIGTERM` completes.
- **Alternatives**: Failing every API request hard on Redis disconnect or combining liveness and readiness into a single endpoint.
- **Advantages**: Resiliency during brief Redis failovers, immediate Prometheus alerting via `remotex_redis_connected == 0`, zero-downtime rolling replica replacement.
- **Disadvantages**: During `degraded_memory_fallback`, rate limits become per-replica until Redis reconnects.
- **Validation Required**: `phase8-ha-scalability-reliability.spec.ts` dead-port Redis outage test and draining `200 -> 503` test (passed).
