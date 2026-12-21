# RemoteX — Cross-Platform Testing Strategy & Performance Verification

**Document Version:** 1.0 (Phase 0)  
**Scope:** Windows 10/11 (x64) ↔ macOS 13+ (`arm64` & `x86_64` where feasible) ↔ Linux (Ubuntu, Debian, Fedora — Wayland & X11)

---

## 1. Test Pyramid & Automation Layers

1. **Layer 1 — Unit & Property Tests (`cargo test`, `vitest`, `jest`)**:
   - Mocked OS traits (`ScreenCapturer`, `InputInjector`, `SecureKeyStore`, `ClipboardProvider`) testing `remotex-core` session state machines, normalized coordinate math, clipboard loop prevention, Ed25519 SDP signature verification, and `remotex-file-transfer` path traversal/chunking.
2. **Layer 2 — Backend Integration Tests (NestJS + Testcontainers)**:
   - Real PostgreSQL 16 (testing RLS policies and append-only `audit_logs` trigger) and real Redis 7 (presence TTL, nonce single-use, rate limits, token reuse revocation).
3. **Layer 3 — WebRTC & Coturn Loopback / Network-Impairment Harness**:
   - Automated headless peer-to-peer + Coturn Docker compose testbench injecting packet loss, latency, and NAT blocks (`iptables`/Docker isolated networks) to verify ICE negotiation, TURN UDP/TLS-443 fallback, and bitrate adaptation.
4. **Layer 4 — Cross-Platform Hardware-in-the-Loop (HIL) QA Matrix**:
   - Real physical/VM test nodes across Windows 10, Windows 11, macOS Apple Silicon, macOS Intel (where feasible), and Linux (Ubuntu 24.04/22.04, Debian 12, Fedora 40/41 on GNOME Wayland, KDE Plasma Wayland, and X11) before every release candidate.

---

## 2. Mandatory 9-Way (`3×3`) Cross-Platform Test Matrix

| Test ID | Viewer (Controller) | Host (Controlled) | OS / Hardware Variants Covered |
| :--- | :--- | :--- | :--- |
| **MX-01** | Windows 10/11 x64 | Windows 10/11 x64 | Win11→Win11, Win10 (1903+)→Win11, Hybrid GPU (Optimus) Host |
| **MX-02** | Windows 10/11 x64 | macOS 13+ (`arm64` / `x86_64`) | `Ctrl`↔`Cmd` modifier mapping & Retina host scaling |
| **MX-03** | Windows 10/11 x64 | Linux (Ubuntu / Debian / Fedora) | Wayland (GNOME `libei` + KDE Plasma 6 + older portal fallback) & X11 (`x11rb`) |
| **MX-04** | macOS 13+ (`arm64` / `x86_64`) | Windows 10/11 x64 | Retina trackpad smooth scroll & multi-monitor Windows host |
| **MX-05** | macOS 13+ (`arm64`) | macOS 13+ (`x86_64` / `arm64`) | Cross-arch Universal2 parity & TCC prompt behavior |
| **MX-06** | macOS 13+ (`arm64` / `x86_64`) | Linux (Ubuntu / Debian / Fedora) | `Cmd`↔`Ctrl` Productivity/Literal mode & Wayland fractional scaling |
| **MX-07** | Linux (`WebKitGTK 4.1`) | Windows 10/11 x64 | Linux Viewer decode/render parity on Intel, AMD, and NVIDIA GPUs |
| **MX-08** | Linux (`WebKitGTK 4.1`) | macOS 13+ (`arm64` / `x86_64`) | Linux Viewer → macOS Host Retina & modifier mapping |
| **MX-09** | Linux (Wayland / X11) | Linux (Wayland / X11) | Wayland↔Wayland, X11↔Wayland, mixed GNOME/KDE/X11 & portal revocation |

---

## 3. Mandatory Functional, Network & Resilience Scenarios (13 Core Suites)

| Scenario | Test Setup & Simulation Tooling | Pass Criteria |
| :--- | :--- | :--- |
| **1. Same Network (LAN)** | Both devices on same gigabit/Wi-Fi LAN. | ICE selects `host` candidate pair; zero TURN traffic; target latency ≤ 40 ms p95. |
| **2. Different Networks (WAN)** | Separate ISPs / cellular hotspot vs broadband. | Successful STUN `srflx` hole-punching or TURN fallback; stable audio-less video & input. |
| **3. NAT Traversal** | Emulate Full Cone, Address-Restricted, Port-Restricted, and Symmetric NATs via Linux router/Docker namespaces. | Direct P2P succeeds on Cone/Restricted NATs; Symmetric-to-Symmetric cleanly transitions to TURN without hanging. |
| **4. TURN Relay Fallback** | Block all direct peer UDP ports (`ufw`/pf) and restrict outbound to TCP 443 (`turns:`). | Session connects via Coturn TLS-443 within ≤ 5.0 s; media + all 5 DataChannels functional. |
| **5. Network Interruption** | Sever Wi-Fi or drop interface for 5 s, then restore; also test 25 s hard drop. | <15 s drop triggers ICE restart and resumes seamlessly; >15 s triggers clean teardown + `release_all_modifiers()`. |
| **6. Weak Bandwidth** | Shape link to **500 kbps – 2 Mbps** (`tc netem` / macOS `dnctl` / Windows Clumsy). | ABR drops bitrate/FPS gracefully; mouse clicks and typing remain responsive without multi-second queue bloat. |
| **7. High Latency & Loss** | Inject **150–300 ms RTT + 40 ms jitter + 3–5% packet loss**. | `input-reliable` delivers every keystroke accurately; `input-unreliable` drops stale mouse moves without head-of-line blocking; PLI recovers corrupted frames within 1 s. |
| **8. Multiple Monitors** | 2x–3x mixed-orientation monitors (including negative virtual coordinates left/above primary) + live USB-C monitor unplug mid-session across Win, macOS, Wayland, and X11 (`XRandR`). | Accurate pointer alignment on every monitor; live unplug emits `MonitorTopologyChanged` and falls back to primary monitor without crash. |
| **9. Retina, HiDPI & Fractional Scaling** | macOS 2x Retina + Windows 150%/175% + Linux Wayland 125%/150% fractional scaling + X11 DPI. | Crisp text readability; clicking small UI controls hits exact target within ±1 logical pixel. |
| **10. Permission Denial & Portal Revocation** | Deny macOS Screen Recording/Accessibility, trigger Windows UAC/elevated window, cancel Linux XDG Portal dialog or click GNOME/KDE "Stop Sharing" mid-session; test locked GNOME Keyring/KWallet. | Zero crashes; explicit user guidance UI; Accessibility denial degrades cleanly to View-Only; Wayland stop-sharing tears down session cleanly; locked keyring refuses plaintext fallback. |
| **11. Application Restart / Crash** | `SIGKILL` / Task Manager terminate Host or Viewer mid-session; relaunch app; test PipeWire daemon restart on Linux. | Peer exits cleanly and releases all modifier keys; relaunched app preserves 9-digit ID & Ed25519 key; Redis presence recovers cleanly. |
| **12. Long-Running Soak Test** | Continuous 4–8 hour active session with periodic scrolling, clipboard use, and 500 MB file transfer across Win/macOS/Linux. | Zero memory leaks (RSS growth <10% after warmup), zero handle leaks, TURN credential refresh succeeds seamlessly before 10-min expiry. |
| **13. Security Failure & Adversarial Tests** | Spoofed Device ID, 1-byte mutated SDP DTLS fingerprint, expired/replayed nonce, TURN SSRF to `127.0.0.1` / `169.254.169.254`, `../` file path traversal, tampered update signature, input sent during View-Only session, X11 unapproved connection attempt. | 100% of attacks blocked, logged in `audit_logs` where applicable, and session immediately aborted on cryptographic mismatch. |
| **14. Linux Wayland/X11 & Packaging Matrix** | Test `.deb` (Ubuntu 24.04/22.04, Debian 12), `.rpm` (Fedora 40/41), AppImage, `WebKitGTK 4.1` on Intel/AMD/NVIDIA, `libei` vs Portal D-Bus fallback, and Wayland clipboard degradation banner. | Clean install/upgrade with declared distro deps; zero WebKitGTK black-screen freezes; fallback input works on Ubuntu 22.04/Debian 12. |

---

## 4. Measurable Performance Targets & Verification Harness

> **Note**: All figures below are **target acceptance thresholds** to be empirically measured during Phases 2–4, **not** claimed measurements.

| Metric | Target Threshold | How It Will Be Measured |
| :--- | :--- | :--- |
| **LAN Glass-to-Glass Latency (1080p60)** | ≤ 40 ms (p95) | Host renders a high-contrast binary/QR microsecond clock pattern; Viewer captures decoded frame timestamp and compares against synchronized NTP/PTP/local loopback clock (on single-machine or hardware photodiode harness). |
| **Capture-to-Encode Pipeline Latency** | ≤ 12 ms (p95) | Rust `tracing` spans (`capture_done - encode_done`) logged in ring buffer across 10,000 frames. |
| **Session Setup Time (Approve → First Frame)** | ≤ 3.0 s (P2P), ≤ 5.0 s (TURN) | Timestamp delta from Host `session.request.respond` to Viewer `first_decoded_keyframe`. |
| **Host CPU Utilization (HW Encode, 1080p30)** | ≤ 12% average on baseline 4-core laptop | Windows Performance Recorder (WPR/ETW), macOS `powermetrics` / Instruments, and Linux `perf` / `pw-top` / `vainfo` over 10-minute active browse/edit workload. |
| **Idle Bandwidth Consumption** | ≤ 50 kbps when screen is static | WebRTC `RTCStatsReport` outbound bytes/sec while Host desktop has zero visual changes. |
| **File Transfer Throughput (LAN / Good WAN)** | ≥ 70% of available bottleneck bandwidth without starving mouse input | Transferring 250 MB binary file while measuring concurrent `input-unreliable` RTT delta (< +15 ms impact). |
| **Memory Footprint (Idle / Active Session)** | ≤ 180 MB idle, ≤ 400 MB active 1080p60 | OS process working set (`Private Bytes` / `Physical Footprint`) sampled during 4-hour soak test. |

---

## Phase 6 Verification Scope (`PHASE_6_TEST_RESULTS.md`)

- **Local Diagnostics (`remotex-diagnostics`):** Tested against Apple M1 host OS (`3/3` unit/live tests verifying percentage validation, system volume preference, explicit `unavailableMetrics`, and zero mount-path leakage).
- **AI Privacy, Consent, RBAC & Budgets (`phase6-ai-diagnostics-security.spec.ts`):** Tested with `SpyAiProviderAdapter` covering disabled fallback, malformed/unsafe output rejection, timeout handling, PII/key/JWT/path scrubbing, prompt-injection audit tagging, cross-tenant `403`, consent enforcement, and micro-USD budget caps.
- **Unverified / Blocked:** Live LLM provider accuracy benchmarking against labeled support incidents, and Windows/Linux native health snapshot execution.

## Phase 7 Verification Scope (`PHASE_7_TEST_RESULTS.md`)

- **`@remotex/sdk` Unit Suite (`sdk.spec.ts`):** `3/3` tests passed for PKCE `S256`, webhook HMAC signature/replay validation, and `503` retry + `RemoteXApiError` parsing.
- **Public API, OAuth, Sandbox & Anti-SSRF Suite (`phase7-developer-platform.spec.ts`):** `4/4` suites passed against loopback NestJS HTTP + `@remotex/sdk`, covering app quotas/one-time secrets, PKCE + Client Credentials + refresh reuse revocation, sandbox isolation, SSRF IPv4/IPv6 + DNS-rebinding defense, HMAC verification, and 5-failure webhook circuit breaking.
- **Unverified / Blocked:** Live external SaaS connectors (Slack, Jira, Zendesk, Entra ID) and Python/Java SDKs.

## Phase 8 HA, Fault-Injection & Loopback Load Verification
- **HA Integration Suite (`apps/api/src/__tests__/phase8-ha-scalability-reliability.spec.ts`):** `5/5` passed covering `/health/live`, `/health/ready` (`200 -> 503` draining), 2-instance Redis mailbox cross-instance `ADR-007` SDP/ICE routing, `1012` drain + buffered ICE reconnect, Lua ownership fencing, dead-Redis degradation, TURN regional failover + `503` exhaustion, and `backup-and-verify.sh --local-drill`.
- **Reproducible Loopback Benchmark (`scripts/phase8-load-benchmark.ts`):** Exact results recorded in `docs/PHASE_8_LOAD_TEST_RESULTS.md`.
- **Not Tested:** Live multi-region WAN traffic, cloud Coturn relay Mbps, live Supabase `pg_restore`, and concurrent WebRTC video media sessions.
