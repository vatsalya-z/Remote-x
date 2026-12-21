# RemoteX — System Architecture Specification

**Document Version:** 1.0 (Phase 0)  
**Architectural Style:** Modular Monolith Control Plane + Native Rust/Tauri 2 Desktop Client + WebRTC P2P-First Data/Media Plane  

---

## 1. Architectural Overview & Plane Separation

RemoteX strictly separates **Control/Signaling**, **Media & Data Transport**, **Relay Fallback**, and **Web SaaS Management** so that no sensitive screen frames, keystrokes, clipboard payloads, or transferred files ever traverse the application backend servers.

```mermaid
flowchart TB
    subgraph ClientSide["Desktop Endpoints (Windows 10/11, macOS 13+, Linux)"]
        Viewer["RemoteX Desktop (Viewer Role)\nTauri 2 + React/TS + Rust Core"]
        Host["RemoteX Desktop (Host Role)\nTauri 2 + React/TS + Rust Core"]
    end

    subgraph Edge["Edge & Relay Infrastructure (Linux VPS / Docker)"]
        Nginx["Nginx Reverse Proxy\nTLS 1.3 Termination & Rate Limiting"]
        Coturn["Coturn STUN / TURN Server\nUDP/TCP 3478 + TLS 443\nEphemeral HMAC Auth"]
    end

    subgraph ControlPlane["Control Plane (Modular Monolith)"]
        API["NestJS Backend (apps/api)\nREST /api/v1 + WSS Signaling\nAuth, Devices, Sessions, Billing"]
        PG[("PostgreSQL 16+\nRLS Tenant Isolation\nAppend-Only Audit Logs")]
        Redis[("Redis 7+\nPresence TTL, WS PubSub\nRate Limits, Challenges")]
    end

    subgraph WebApps["Web & SaaS Surfaces (Next.js + shadcn/ui)"]
        Web["Marketing & Downloads\n(apps/web)"]
        Dash["Customer Dashboard\n(apps/dashboard)"]
        Admin["Internal Admin Console\n(apps/admin)"]
    end

    subgraph Obs["Observability"]
        Prom["Prometheus + Grafana + Loki"]
    end

    Viewer <-->|"1. HTTPS REST + WSS Signaling"| Nginx
    Host <-->|"1. HTTPS REST + WSS Signaling"| Nginx
    Nginx <--> API
    Nginx <--> Web
    Nginx <--> Dash
    Nginx <--> Admin

    API <--> PG
    API <--> Redis

    Viewer <-->|"2. ICE/STUN Binding & Direct P2P\n(DTLS-SRTP Video + SCTP DataChannels)"| Host
    Viewer <-.->|"3. TURN Relay Fallback\n(Encrypted E2EE Packets Only)"| Coturn
    Host <-.->|"3. TURN Relay Fallback\n(Encrypted E2EE Packets Only)"| Coturn

    API -.->|"Metrics & Structured Logs"| Prom
    Coturn -.->|"Metrics & Logs"| Prom
    Nginx -.->|"Access & Error Logs"| Prom
```

### Key Architectural Invariants
1. **End-to-End Encrypted Media & Input**: DTLS-SRTP and SCTP keys are negotiated directly between Viewer and Host endpoints and bound to each peer's **Ed25519** device identity (`ADR-007`). Even when traffic falls back through `Coturn`, Coturn forwards opaque encrypted UDP/TCP/TLS datagrams and cannot inspect screen video, input, clipboard, or files.
2. **Modular Monolith Control Plane (`ADR-008`)**: During MVP and early growth, `apps/api` is deployed as a single NestJS codebase organized into strictly bounded domain modules (`auth`, `devices`, `signaling`, `sessions`, `address-book`, `billing`, `audit`, `relay`), avoiding distributed-systems overhead while keeping module boundaries clean for future extraction if scale demands.
3. **No C++ in Initial Implementation (`ADR-001`)**: All native desktop systems code is written in **Rust** (`windows` crate on Windows; `objc2` family on macOS, with a narrow Swift/Objective-C static shim evaluated only if `ScreenCaptureKit`/`VideoToolbox` bindings show gaps in Phase 1 PoCs per `ADR-002`; `ashpd`/`zbus`, `pipewire-rs`, `reis`/`libei`, and `x11rb` on Linux per `ADR-017`).

---

## 2. Component Separation & Interfaces

The 15 required architectural components are isolated into explicit modules with narrow interfaces:

| # | Component | Location | Responsibility & Interface Boundary |
| :--- | :--- | :--- | :--- |
| 1 | **Desktop User Interface** | `apps/desktop/src` (React + TS + Vite) | Renders local/remote views, approval dialogs, HUD kill-switch, file transfer UI, settings. Communicates with Rust core exclusively via typed Tauri 2 IPC commands, events, and binary channels. Holds **no** private keys or raw OS handles. |
| 2 | **Desktop Application Core** | `crates/remotex-core` & `apps/desktop/src-tauri` | Orchestrates app lifecycle, local config, session state machine, permission checks, crash recovery, and bridges UI IPC to engine traits. |
| 3 | **Device Identity** | `crates/remotex-crypto` + platform keystores | Manages Ed25519 keypair generation, CSR/PoP challenge signing, SDP DTLS fingerprint signing, SAS derivation, and OS keystore persistence (`SecureKeyStore` trait). |
| 4 | **Screen Capture** | `crates/remotex-capture` + platform crates | Exposes `ScreenCapturer` trait: monitor enumeration, DPI metadata, frame capture loop, dirty-region/cursor metadata, and monitor-change events. |
| 5 | **Video Encoding & Decoding** | `crates/remotex-video` | Exposes `VideoEncoder` & `VideoDecoder` traits: color conversion (`BGRA→NV12/I420`), hardware encoder wrappers (Media Foundation / VideoToolbox / VA-API & NVENC), software fallback evaluation (OpenH264 / `libvpx` / LGPL FFmpeg), keyframe/bitrate control. |
| 6 | **Input Handling** | `crates/remotex-input` + platform crates | Exposes `InputInjector` & `InputNormalizer`: cross-OS normalized pointer/scroll/keyboard events, modifier translation, scancode mapping, OS permission gating. |
| 7 | **Session Management** | `crates/remotex-core` + `apps/api/src/modules/sessions` | Desktop-side: Host/Viewer finite state machines, granular permission enforcement, idle timeout. Backend-side: session authorization records, TURN credential issuance, connection history. |
| 8 | **Network Transport** | `crates/remotex-transport` + `crates/remotex-protocol` | Exposes `TransportSession` trait wrapping WebRTC (`PeerConnection`, ICE/STUN/TURN, DTLS-SRTP, 5 SCTP DataChannels) and typed wire message codecs. Designed so WebRTC internals are swappable behind `TransportSession`. |
| 9 | **Cryptographic Identity & Session Security** | `crates/remotex-crypto` | Ed25519 signatures, SHA-256 digests, HMAC verification, SAS generation, anti-replay nonces, path sanitization helpers. |
| 10 | **File Transfer** | `crates/remotex-file-transfer` | Chunked streaming engine (64 KiB chunks), credit-based flow control, SHA-256 streaming verification, cancellation, and safe destination path resolution over the `file-transfer` DataChannel. |
| 11 | **Backend API** | `apps/api` (NestJS) | REST `/api/v1/*` endpoints for auth, MFA, devices, address book, sessions, subscriptions, webhooks, and admin operations. |
| 12 | **Signaling** | `apps/api/src/modules/signaling` + Redis Pub/Sub | Authenticated `wss://signal.remotex.io/v1/ws` gateway mediating presence, connection requests, approvals, SDP offers/answers, ICE candidates, and instant revocation events. |
| 13 | **Relay Infrastructure** | `infra/coturn` (Coturn) | Stateless/ephemeral-HMAC STUN & TURN servers relaying encrypted packets across restrictive NATs/firewalls with strict SSRF peer-IP filtering. |
| 14 | **Customer Dashboard** | `apps/dashboard` (Next.js + shadcn/ui) | Self-service portal for registered devices, key revocation, active/historical sessions, address book, MFA setup, and billing/subscriptions. |
| 15 | **Administration** | `apps/admin` (Next.js + shadcn/ui) + `apps/api/src/modules/admin` | Internal operations console: relay fleet health, abuse/rate-limit monitoring, customer support diagnostics (metadata only), audit log inspection, billing overrides. |

*(Clipboard sharing is cleanly encapsulated in `crates/remotex-clipboard` implementing `ClipboardProvider` alongside Input & File Transfer.)*

---

## 3. Canonical Monorepo Structure

The repository uses a **Cargo Workspace** for Rust crates and **pnpm Workspaces** for TypeScript/Node.js applications (`ADR-012`). Every directory has an explicit Phase 1+ responsibility—no empty placeholder modules are permitted.

```text
REMOTEX/
├── docs/                                # Phase 0–N architecture, specs, ADRs, runbooks
├── apps/
│   ├── desktop/                         # Tauri 2 desktop client (Windows, macOS, Linux)
│   │   ├── src/                         # React + TypeScript + Vite UI
│   │   └── src-tauri/                   # Tauri 2 entry point, IPC handlers, updater, tray
│   ├── api/                             # NestJS modular monolith (REST + WSS Signaling)
│   ├── web/                             # Next.js public marketing site & signed binary downloads
│   ├── dashboard/                       # Next.js customer portal (devices, sessions, billing)
│   └── admin/                           # Next.js internal operations & support console
├── crates/
│   ├── remotex-core/                    # Session state machine, orchestrator, config, profiling
│   ├── remotex-protocol/                # Wire schemas (signaling JSON + DataChannel binary codecs)
│   ├── remotex-crypto/                  # Ed25519 identity, SDP fingerprint signing, SAS, hashing
│   ├── remotex-capture/                 # Cross-platform ScreenCapturer trait & frame types
│   ├── remotex-video/                   # VideoEncoder/VideoDecoder traits, ABR, codec adapters
│   ├── remotex-input/                   # InputInjector trait, normalized key/mouse events
│   ├── remotex-clipboard/               # ClipboardProvider trait, sanitization, loop guard
│   ├── remotex-transport/               # TransportSession trait & WebRTC/ICE/SCTP adapter
│   ├── remotex-file-transfer/           # Chunked E2EE file transfer state machine & integrity
│   ├── remotex-platform-windows/        # Windows: DXGI/WGC, SendInput, MF encode, DPAPI/CredMan
│   ├── remotex-platform-macos/          # macOS: ScreenCaptureKit, CGEvent, VideoToolbox, Keychain
│   │   └── swift-shim/                  # [Optional] Only if ADR-002 PoC requires minimal ObjC/Swift bridge
│   └── remotex-platform-linux/          # Linux: Wayland (Portal/PipeWire/libei) & X11 (x11rb), VA-API, Secret Service
├── packages/
│   ├── shared-types/                    # Shared TS API DTOs, WebSocket events, error codes
│   ├── ui/                              # Shared shadcn/ui + Tailwind primitives (web/dash/admin/desktop)
│   └── config/                          # Shared ESLint, TypeScript, Tailwind configs
├── database/
│   └── migrations/                      # Versioned SQL migrations & RLS policies for PostgreSQL
├── infra/
│   ├── docker/                          # Dockerfiles & compose stacks (dev, staging, prod)
│   ├── coturn/                          # turnserver.conf templates & SSRF IP blocklists
│   ├── nginx/                           # TLS 1.3 reverse proxy, security headers, WS upgrade config
│   └── monitoring/                      # Prometheus scrape rules, Grafana dashboards, Loki config
├── Cargo.toml                           # Root Rust workspace manifest
├── pnpm-workspace.yaml                  # Root JS/TS workspace manifest
└── package.json                         # Monorepo task runner scripts
```

### First-Class 3-OS Modularity & Future Platform Extensibility
Windows, macOS, and Linux are **co-equal MVP targets** isolated into `remotex-platform-windows`, `remotex-platform-macos`, and `remotex-platform-linux` (`CROSS_PLATFORM_COMPATIBILITY.md`). Future targets (such as Windows ARM64 or additional Linux display ecosystems) attach behind the exact same platform traits without changing `remotex-protocol`, `remotex-crypto`, `remotex-transport`, `remotex-file-transfer`, `apps/api`, or `apps/dashboard`.

---

## 4. Cross-Platform Abstraction Strategy

### 4.1 Dependency Inversion & Target Isolation Rule
Platform-agnostic crates (`remotex-core`, `remotex-transport`, `remotex-file-transfer`) **never** import `windows`, `objc2`, `pipewire`, `ashpd`, or `x11rb` crates. Instead:
1. Domain crates define traits (`ScreenCapturer`, `VideoEncoder`, `InputInjector`, `ClipboardProvider`, `SecureKeyStore`, `PermissionChecker`).
2. `remotex-platform-windows`, `remotex-platform-macos`, and `remotex-platform-linux` implement those traits using OS-native APIs.
3. `apps/desktop/src-tauri/Cargo.toml` isolates OS dependencies via `[target.'cfg(target_os = "...")'.dependencies]` and instantiates the concrete platform factory at startup via `#[cfg(target_os = "...")]` so Linux dependencies never leak into Windows/macOS builds (and vice versa).

### 4.2 Swappable Transport Boundary
`remotex-core` interacts with networking solely through the `TransportSession` trait (`start_offer`, `accept_offer`, `add_ice_candidate`, `send_video_frame`, `send_channel_message`, `subscribe_events`, `close`). This ensures that if WebRTC internals change (`webrtc-rs` vs `str0m`, `ADR-006`) or a future enterprise transport is introduced, capture, encoding, input, and UI remain untouched.

---

## 5. Infrastructure & Deployment Architecture

### 5.1 MVP Single-Region / Multi-Relay VPS Topology
- **Compute**: Linux VPS nodes running Ubuntu 24.04 LTS.
  - **Control Node**: Nginx (TLS 1.3), NestJS `apps/api` (2+ local container replicas behind Nginx for zero-downtime rolling reloads), Next.js `apps/web`, `apps/dashboard`, `apps/admin`, PostgreSQL 16+ (with automated encrypted WAL/pg_dump backups to off-site object storage), Redis 7+ (AOF persistence for non-ephemeral queues).
  - **Relay Nodes (1..N Geo-Distributed VPS)**: Coturn running directly on host network (`network_mode: host`) for UDP port-range performance (`49152–65535`) plus TCP `3478` and TLS `443` for restrictive corporate firewalls.
- **Networking & TLS**:
  - TLS 1.3 (and TLS 1.2 fallback only where strictly required for legacy proxies) via Let's Encrypt / ACME automated renewal in Nginx.
  - HSTS, strict CSP, and WebSocket upgrade timeouts configured at Nginx.
- **Observability Stack**:
  - **Metrics**: Prometheus scraping NestJS `/metrics` (internal network only), Node Exporter, Postgres Exporter, Redis Exporter, and Coturn Prometheus endpoint.
  - **Dashboards & Alerts**: Grafana alerting on WS disconnect spikes, TURN relay saturation, DB connection pool exhaustion, 5xx spikes, and auth brute-force anomalies.
  - **Structured Logging**: JSON logs collected by Promtail/Loki with mandatory redaction of tokens, passwords, IPs (hashed/truncated per retention policy), and zero logging of clipboard/file contents.

---

## 6. Cross-Cutting Engineering Concerns

### 6.1 Secure Auto-Updates
- **Desktop**: Uses Tauri 2's built-in updater verifying **Ed25519** signatures over HTTPS against a pinned update manifest (`updates.remotex.io/<target>/<arch>`). Additionally, Windows binaries carry Authenticode signatures, macOS bundles carry Developer ID + Notarization, and Linux packages (`.deb` / `.rpm` / AppImage) use GPG-signed repositories plus Ed25519 AppImage updater verification (`ADR-013`).
- **Staged Rollouts**: Update manifests support percentage/channel rings (`canary`, `stable`) and minimum-supported-version enforcement to force security patches on critical CVEs.

### 6.2 Crash Recovery & Watchdog Behavior
1. **Clean Session Teardown**: Drop guards in Rust immediately release screen capture streams, reset any stuck modifier keys (`Shift`/`Ctrl`/`Alt`/`Meta` key-up synthesis on Host if Viewer drops unexpectedly), and send a signaling `session.terminate` best-effort notice.
2. **Process Restart & Re-attach**: Local state persists active device identity in OS secure storage and recent connection metadata in local SQLite (`WAL` mode). Upon crash restart, the app displays a crash-recovery banner and offers opt-in anonymized crash report submission (symbolized Rust backtrace without memory dumps containing screen/clipboard buffers).
3. **Host Safety on Crash**: If the Host crashes or exits, OS-level capture handles close immediately and the Host desktop returns instantly to full local owner control.

### 6.3 Performance Profiling & Telemetry
- **Local Diagnostics**: `tracing` + `tracing-subscriber` instruments every media pipeline stage (`t_capture`, `t_color_convert`, `t_encode`, `t_packetize`, `t_decode`, `t_render`) with ring-buffered local export (`Export Diagnostics ZIP`, scrubbed of secrets) for support troubleshooting.
- **Live Session HUD Stats**: Optional technical overlay in Viewer showing RTT (ms), transport path (`P2P Direct` vs `TURN Relay`), codec, encode/decode ms, FPS, bitrate (kbps), and packet loss %.

---

## 7. Architectural Decisions Referenced
- `ADR-001` (Tauri 2 + Rust Core, No C++)
- `ADR-002` (macOS Native Bridge Strategy)
- `ADR-006` (WebRTC Transport & Rust Stack Evaluation)
- `ADR-008` (NestJS Modular Monolith + PostgreSQL + Redis)
- `ADR-009` (Self-Hosted Coturn Relay)
- `ADR-012` (Monorepo Layout)
- `ADR-013` (Signing, Notarization, Updates)
- `ADR-014` (Process Model Evolution)
- `ADR-016` (Next.js Web & SaaS Surface Separation)
- `ADR-017` (Linux Native Integration Architecture)
- `ADR-023` (Backend-Only AI Provider Gateway & Privacy Boundary)
- `ADR-024` (Privacy-Minimised Local Health Metrics via `crates/diagnostics`)

---

## Phase 6 Extensions (AI Diagnostics & Privacy Boundary)

- **Rust Diagnostics Crate (`crates/diagnostics`):** Collects privacy-minimised CPU, memory, and system storage capacity locally off the Tauri UI thread (`collect_health_snapshot`), returning `null` / `unavailableMetrics` for unmeasured network/media dimensions.
- **NestJS AI Module (`apps/api/src/modules/ai`):** Separates deterministic health/connection evaluators from optional server-side LLM explanation providers (`AI_PROVIDER_ADAPTER`). Desktop and web clients never hold AI provider credentials.

## Phase 7 Extensions (Developer Platform & Ecosystem)

- **NestJS Developer Platform (`apps/api/src/modules/developer-platform`):** Isolated `/api/v1/developer/*`, `/api/v1/oauth/*`, and `/api/v1/public/*` routes implementing OAuth 2.0 (`ADR-025`), anti-SSRF signed webhooks (`ADR-026`), and sandbox/production isolation (`ADR-027`).
- **Official TypeScript/Node SDK (`packages/sdk`):** `@remotex/sdk` package exposing strongly typed REST methods, PKCE S256 helpers, retries, and webhook HMAC verification.

## Phase 8 Extensions (HA, Multi-Instance Signaling & Regional Readiness)

- **Stateless Dual-Replica API & Signaling (`ADR-028`, `ADR-030`):** Nginx `least_conn` pools route across `api-1`/`api-2`, gated by `/api/v1/health/ready` (`503` draining). Cross-instance `/v1/ws` delivery uses Redis bounded TTL mailboxes (`ws:mailbox:*`) + Pub/Sub wakeup + Lua socket ownership fencing (`ws:owner:*`).
- **Regional TURN Failover & Single-Primary Residency (`ADR-029`):** `RelayService` gates 4 regional TURN pools by health/allocation/bandwidth (`503 NO_HEALTHY_TURN_RELAY` when exhausted). `0` cloud regions are deployed yet; OpenTofu blueprints remain `enabled = false` pending operator approval.
