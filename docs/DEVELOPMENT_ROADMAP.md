# RemoteX — Phased Development Roadmap

**Document Version:** 1.0 (Phase 0)  
**Guiding Principle:** Validate the highest-risk native media, Rust binding, and WebRTC paths in Phase 1 before scaling application features.

---

## 1. Phase Overview

| Phase | Name | Primary Objective | Exit Gate |
| :--- | :--- | :--- | :--- |
| **Phase 0** | Engineering Foundation | Complete architecture, native specs (Win/macOS/Linux), protocol, DB, API, threat model, testing, and ADRs. | All 16 Phase 0 documents internally consistent (Current Phase). |
| **Phase 1** | Monorepo & High-Risk Technical PoCs | Initialize monorepo and prove the 5 highest-risk technical unknowns empirically across Win, macOS, and Linux. | All 5 PoCs pass measurable Go/No-Go gates; `ADR-002`, `ADR-005`, `ADR-006`, `ADR-017` open PoC items finalized. |
| **Phase 2** | Core Media, Input & P2P Engine | Implement production traits across Windows, macOS, and Linux, dual-channel input, clipboard, file transfer. | Reliable 9-way (`3×3`) OS media + control over local/NAT WebRTC + Coturn. |
| **Phase 3** | Control Plane, Security & MVP UX | Build NestJS API, PostgreSQL+RLS, Redis signaling, Ed25519 SDP binding, Tauri UI, History. | Full end-to-end MVP flows pass all security & resilience tests across all 3 OSes. |
| **Phase 4** | Signing, Packaging, SaaS Web & QA | Win/macOS signing & notarization, Linux GPG `.deb`/`.rpm`/AppImage, Next.js `web`/`dashboard`/`admin`, 9-way HIL QA. | Zero critical/high security findings; signed installers/packages pass Gatekeeper, SmartScreen, and APT/DNF verification. |
| **Phase 5+** | Post-MVP Expansion | Unattended OS services (`ADR-014`), Teams/RBAC, Audio, Chat, Recording, SSO, On-Prem, Windows ARM64. | Entry gate requires completed Phase 2–4 native media/input & signing; independent control-plane work (`5.0`, `5.1` API, `5.2`, `5.3`) implemented while dependent sub-phases remain gated/blocked (see `PHASE_5_COMPLETION_REPORT.md`). |

---

## 2. Phase 1: High-Risk PoC Validation Gates (Before Full Build)

Do not write full UI or SaaS billing code until these **5 mandatory Phase 1 PoCs** produce verified data:

1. **PoC #1 — macOS ScreenCaptureKit + VideoToolbox Binding (`ADR-002`)**:
   - Build minimal Rust spike using `objc2-screen-capture-kit` + `objc2-video-toolbox` on macOS 13+ (`arm64` and `x86_64`).
   - *Gate*: Stable 60fps `CVPixelBuffer` capture → H.264 hardware encode with zero memory leaks over 30 minutes. If Rust `objc2` async delegate/callback ergonomics fail within 5 days, trigger the documented minimal C-ABI Swift/ObjC static shim fallback.
2. **PoC #2 — Windows DXGI/WGC + Media Foundation Pipeline (`ADR-003`)**:
   - Build minimal Rust spike using `windows` crate: DXGI Desktop Duplication + WGC fallback → D3D11 Video Processor (`BGRA→NV12`) → Media Foundation hardware H.264 `IMFTransform`.
   - *Gate*: Verify behavior on Windows 10 (1903+), Windows 11, multi-monitor negative coordinates, and hybrid-GPU laptop.
3. **PoC #3 — Tauri 2 Cross-WebView Video Decode & Render Path (`ADR-005`)**:
   - Benchmark Option A (WebCodecs `VideoDecoder` over binary `tauri::ipc::Channel`) vs Option B (Rust native decode + WebGL2 YUV / native child view) across Windows `WebView2`, macOS `WKWebView` (13.0–15), and Linux `WebKitGTK 4.1` (Intel, AMD, NVIDIA).
   - *Gate*: Achieve target decode+render stage overhead ≤ 10 ms at 1080p60 without UI jank or NVIDIA WebKitGTK DMA-BUF black-screen hangs.
4. **PoC #4 — Rust WebRTC Stack Selection (`ADR-006`)**:
   - Benchmark `webrtc-rs` vs `str0m` pushing 1080p60 H.264 RTP + 5 DataChannels through local Coturn UDP and TLS-443.
   - *Gate*: Confirm clean ICE restart, TWCC congestion feedback, CPU/allocation efficiency, and full Coturn interoperability.
5. **PoC #5 — Linux Wayland (PipeWire + XDG Portal + `libei`/D-Bus) & X11 (`x11rb`) Pipeline (`ADR-017`)**:
   - Build minimal Rust spike in `crates/remotex-platform-linux` exercising:
     - Wayland `ScreenCast` + `RemoteDesktop` (`ashpd`) → `pipewire-rs` DMA-BUF/MemFd capture → `reis`/`libei` input + D-Bus fallback on Ubuntu 24.04 (GNOME), Fedora 40/41 (GNOME & KDE Plasma 6), and Debian 12 / Ubuntu 22.04.
     - X11 `x11rb` (`MIT-SHM` + `XDamage` + `XTest` + `XRandR`) fallback.
     - VA-API / NVENC vs `OpenH264` fallback and `org.freedesktop.portal.Clipboard` availability check.
   - *Gate*: Verify zero crashes on fractional scaling, monitor hotplug, portal stop-sharing revocation, and confirm zero Linux crate leakage into Windows/macOS Cargo builds (`cargo check` across targets).

---

## 3. Detailed Phase Breakdown (Phases 1–4)

### Phase 1: Workspace Bootstrap & PoCs (Weeks 1–3)
- Initialize `Cargo.toml` workspace, `pnpm-workspace.yaml`, `packages/config`, `packages/shared-types`.
- Stand up local Docker Compose (`postgres:16`, `redis:7`, `coturn`) for developer testing.
- Execute and document PoCs #1–#5 and lock open ADRs.

### Phase 2: Desktop Native Engine & Transport (Weeks 4–9)
- Implement `remotex-crypto` (Ed25519 identity, SDP fingerprint attestation, 6-char SAS) and OS `SecureKeyStore` (macOS Keychain, Windows DPAPI/CredMan, Linux Secret Service via `oo7`).
- Implement `remotex-capture`, `remotex-video`, `remotex-input`, `remotex-clipboard`, `remotex-file-transfer` with unit tests.
- Complete `remotex-platform-windows`, `remotex-platform-macos`, and `remotex-platform-linux` (Wayland Portal/PipeWire/`libei`+fallback & X11 `x11rb`, fractional/Retina/DPI scaling, multi-monitor hotplug, TCC/UIPI/Portal detection).
- Complete `remotex-transport` WebRTC session manager + ABR controller.

### Phase 3: Backend Control Plane & Tauri MVP UI (Weeks 10–14)
- Apply `database/migrations/0001_initial_schema.sql` with RLS and append-only `audit_logs`.
- Build NestJS `apps/api` modules (`auth`, `mfa`, `devices`, `signaling`, `sessions`, `address-book`, `billing`, `audit`, `relay`).
- Build Tauri 2 React/TS UI (`apps/desktop/src`): Home (Device ID & Connect), Onboarding Permissions Wizard (macOS TCC & Linux Wayland Portal status), Host Approval Modal + Always-Visible Floating Kill-Switch HUD, Viewer Toolbar (Monitor Switcher, Scale/Fit, Modifier Mode, File Transfer Drawer, Stats HUD), Address Book & History.

### Phase 4: Production Infra, Signing, Packaging, Web Apps & QA (Weeks 15–19)
- Build Next.js apps: `apps/web` (marketing + downloads), `apps/dashboard` (customer portal + Stripe billing), `apps/admin` (internal ops).
- Deploy staging & production Linux VPS (`infra/docker`, `infra/nginx`, `infra/coturn` with SSRF rules, `infra/monitoring` Prometheus/Grafana/Loki).
- Configure CI/CD code signing & packaging: Windows Authenticode (`.exe`/`.msi`), macOS Universal2 Developer ID + `notarytool` + `.dmg`, Linux GPG-signed `.deb` / `.rpm` repos + AppImage, and Tauri Ed25519 updater manifests.
- Execute full 9-way (`3×3`) `TESTING_STRATEGY.md` QA, soak tests, and external/internal security penetration checks before MVP release.

---

## 4. Phase 1 Prerequisites & Environment Checklist

Verified on current macOS development workstation during Phase 0 inspection:
- **Already Installed**: `node` (v24.22.0 via `/usr/local/bin/node`), `npm`, `pnpm` (`/opt/homebrew/bin/pnpm`), `swiftc`, `xcodebuild`, `redis-cli`.
- **Missing / Required Before Phase 1**:
  1. **Rust Toolchain** (`rustup`, `rustc`, `cargo`, plus `aarch64-apple-darwin`, `x86_64-apple-darwin`, and Windows cross-check targets).
  2. **Docker Desktop / OrbStack** (for local PostgreSQL 16, Redis 7, and Coturn containers).
  3. **PostgreSQL Client (`psql`)** (for migration execution and RLS verification).
  4. **Tauri 2 CLI (`@tauri-apps/cli`)** & **NestJS CLI**.
  5. **Windows 10/11 x64 Build & Test Environment** (physical Windows PC or dedicated cloud/VM Windows runner with MSVC Build Tools, Windows SDK 10.0.22621+, WiX v4 / NSIS, and WebView2) for Windows native capture/input validation.
  6. **Linux Build & Test Environments** (physical/VM nodes or dedicated runners for **Ubuntu 24.04 LTS / 22.04 LTS**, **Debian 12**, and **Fedora 40/41** with `libwebkit2gtk-4.1-dev`, `libpipewire-0.3-dev`, `libclang-dev`, `libva-dev`, `libxkbcommon-dev`, GNOME Wayland, KDE Plasma Wayland, and X11 test sessions).

---

## 5. Phase 6 Incremental Status (`PHASE_6_COMPLETION_REPORT.md`)

- **Completed Foundation (Entry-Gate Compliant):** `6.0` Entry Readiness Audit, `6.1` Local OS metric collection (`crates/diagnostics`) + deterministic health scoring, `6.2` consent-gated troubleshooting API + desktop panel (`DiagnosticsScreen`), `6.3` deterministic connection telemetry rules (synthetic inputs tested), `6.10` backend AI privacy/redaction/output validation (`ADR-023`), `6.11` server-side usage/budget limits + migration `0004` (awaiting DB apply).
- **Blocked / Deferred:** Live LLM provider activation (`AI_PROVIDER=disabled`), live WebRTC telemetry feed (`6.3`), `6.4` AI Support Agent & `6.7` Session Summaries (blocked on Phase 5.5 tickets/notes), `6.5` Semantic KB embeddings, `6.6` Host Automation (blocked on Phase 5.6 OS operations), `6.8`–`6.9` Historical Monitoring/Org Insights, and `6.13` cross-OS Windows/Linux validation.

---

## 6. Phase 7 Developer Ecosystem Status (`PHASE_7_COMPLETION_REPORT.md`)

- **Completed Control Plane & SDK:** `7.0` Entry Readiness Audit, `7.1`–`7.3` Developer Portal API, Public REST API v1 + OpenAPI `3.1.0`, OAuth 2.0 (PKCE S256, Client Credentials, Refresh Rotation/Reuse Revocation, ROPC blocked), `7.4` Signed Anti-SSRF/DNS-Rebinding Webhooks, `7.5` `@remotex/sdk` (TypeScript/Node.js), `7.7` Isolated Sandbox (`sbx-dev-*`), `7.10` Billing Plan API Quotas, `7.12` `apps/dashboard/developers` overview, and migration `0005` (awaiting DB apply).
- **Deferred / Blocked:** Python/Java SDKs (`7.5`), Third-Party SaaS Integrations (`7.8`: `0` external credentials available), Integration Marketplace (`7.9`), and persistent DB queues/repositories (`0003`–`0005`).

---

## Phase 8 — Global Infrastructure, HA, Scalability & Reliability Engineering (Implemented Locally)

- **Delivered & Verified Locally:** Readiness audit (`PHASE_8_ENTRY_READINESS_AUDIT.md`), migration `0006` (unapplied), multi-instance Redis TTL mailbox + Lua ownership fencing + `1012` graceful drain, Redis outage fallback, 4-region TURN failover pool + `/api/v1/relay/regions`, `/health/live` & `/health/ready` draining probes, Prometheus latency histograms & 9 alerts, Nginx `least_conn` + Compose dual replicas + OpenTofu blueprint (`enabled = false`), `backup-and-verify.sh --local-drill`, HA fault suite (`5/5`), and reproducible loopback load benchmark (`PHASE_8_LOAD_TEST_RESULTS.md`).
- **Pending Staging / Operator Gate:** `0` cloud regions deployed (`$0.00/mo` VPS/TURN spend), migrations `0003`–`0006` unapplied on live Supabase, live Coturn/WebRTC video media capacity not tested, and live Supabase `pg_restore` drill pending staging project.
