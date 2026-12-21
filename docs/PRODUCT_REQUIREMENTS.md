# RemoteX — Product Requirements Document (PRD)

**Document Version:** 1.0 (Phase 0)  
**Product Name:** RemoteX  
**Bundle / Application Identifier:** `io.remotex.desktop`  
**Target Platforms (MVP):** Windows (Windows 10 1903+ x64, Windows 11 x64), macOS (macOS 13.0 Ventura+ Universal2: Apple Silicon `arm64` primary + Intel `x86_64` where technically feasible), and Linux (Ubuntu 24.04/22.04, Debian 12/13, Fedora 40/41+ on Wayland & X11)

---

## 1. Epistemic Legend & Engineering Discipline

Throughout this specification, claims and design elements are explicitly categorized:

- **[VERIFIED]**: Established operating system APIs, RFC standards, or documented framework behaviors.
- **[PROPOSED]**: Architectural choices, UX flows, and implementation strategies selected by the RemoteX engineering team.
- **[UNRESOLVED — POC REQUIRED]**: Technical parameters, library selections, or performance-sensitive paths requiring Phase 1 empirical validation before final commitment.

RemoteX is a **greenfield commercial product**. No proprietary source code, branding, UI assets, or private network protocols from AnyDesk or any other third-party remote desktop vendor shall be copied or reverse-engineered.

---

## 2. Product Vision & Strategic Goals

RemoteX is a secure, low-latency, cross-platform remote desktop and remote support application built with a native Rust core and Tauri 2 desktop interface, backed by a modular NestJS control plane and WebRTC P2P-first media/data transport.

### 2.1 Core Value Propositions
1. **Zero-Friction Cross-Platform Support**: Connect seamlessly across Windows, macOS, and Linux using a human-readable 9-digit Device ID (`XXX XXX XXX`) without requiring manual router port forwarding.
2. **Owner Sovereignty & Explicit Consent**: No hidden capture, no silent remote control, and no unauthenticated access. Every live session is visible to the host device owner with granular permission toggles and an instant kill-switch.
3. **End-to-End Encrypted Transport**: Peer-to-peer DTLS-SRTP media and SCTP DataChannels bound to per-device Ed25519 cryptographic identities (`ADR-007`), with TURN relay fallback when symmetric NATs or strict firewalls block direct P2P.
4. **Native Performance Without Bloat**: Rust systems core driving DXGI/WGC on Windows, ScreenCaptureKit/VideoToolbox on macOS, and Wayland PipeWire/XDG Portal/`libei` + X11 `x11rb` on Linux, paired with hardware-accelerated video encoding where available.

### 2.2 Target User Personas

| Persona | Primary Use Case | Key Expectations |
| :--- | :--- | :--- |
| **Remote Support Technician** | Helping customers or colleagues troubleshoot issues on Windows or macOS machines ad hoc. | Fast connection via 9-digit ID, multi-monitor switching, responsive mouse/keyboard across OSes, bidirectional file transfer, clipboard sync. |
| **Individual / Prosumer User** | Accessing a secondary personal computer or helping family members remotely. | Simple UI, clear permission prompts, strong security without complex networking setup, reliable connection history. |
| **IT Administrator (Post-MVP)** | Managing fleets of company workstations, enforcing access policies, and auditing sessions. | Unattended access with strong auth, organization address books, MFA/SSO enforcement, immutable audit logs, role-based access control. |

---

## 3. Supported OS Matrix & Future Expansion

### 3.1 MVP 9-Way (`3×3`) Cross-Platform Connection Matrix

| Viewer (Controller) ↓ \ Host (Controlled) → | Windows 10 (1903+) / 11 (x64) | macOS 13.0+ (`arm64` / `x86_64` where feasible) | Linux (Ubuntu / Debian / Fedora — Wayland & X11) |
| :--- | :--- | :--- | :--- |
| **Windows 10 (1903+) / 11 (x64)** | **Supported Target (MVP)** | **Supported Target (MVP)** | **Supported Target (MVP)** |
| **macOS 13.0+ (`arm64` / `x86_64`)** | **Supported Target (MVP)** | **Supported Target (MVP)** | **Supported Target (MVP)** |
| **Linux (Ubuntu / Debian / Fedora)** | **Supported Target (MVP)** | **Supported Target (MVP)** | **Supported Target (MVP)** |

*(See [PLATFORM_CAPABILITY_MATRIX.md](PLATFORM_CAPABILITY_MATRIX.md) for OS-specific capabilities, portal requirements, and degraded/unsupported boundaries.)*

### 3.2 Future Platform Expansion Readiness
- **Windows ARM64 (Post-MVP)**: Cross-compilation target `aarch64-pc-windows-msvc` supported behind existing `remotex-platform-windows` traits once native Media Foundation / WebView2 validation is completed on ARM64 hardware.
- **Additional Linux Compositors & ARM64 Linux (Post-MVP)**: Extending beyond GNOME/KDE Wayland and X11 (`x86_64`) to additional wlroots compositors or `aarch64-unknown-linux-gnu` attaches cleanly inside `remotex-platform-linux` without changing core crates.

---

## 4. Scope Boundary: MVP vs. Post-MVP

Reliability, cryptographic integrity, and OS compliance take strict precedence over feature breadth.

### 4.1 MVP Features (Phase 1–4)

| ID | Feature | Summary |
| :--- | :--- | :--- |
| **MVP-01** | **Unique Device ID** | Server-issued random 9-digit numeric lookup handle (`100000000`–`999999999`, displayed as `XXX XXX XXX`) mapped to an internal UUIDv7 (`devices.id`) and an on-device Ed25519 keypair. |
| **MVP-02** | **Device Registration** | Authenticated or anonymous-trial device onboarding that binds a newly generated Ed25519 public key and device metadata to the RemoteX control plane. |
| **MVP-03** | **Remote Screen Viewing** | Real-time desktop video streaming over WebRTC (P2P-first via ICE/STUN, Coturn TURN relay fallback) with adaptive bitrate and frame scaling. |
| **MVP-04** | **Authorized Remote Control** | Low-latency mouse movement, clicks, scroll wheels, and keyboard input (with cross-OS modifier mapping) gated by explicit host permission. |
| **MVP-05** | **Interactive Session Approval** | Host receives an unmistakable modal/notification displaying requester identity, device fingerprint / 6-char SAS code, and granular permission checkboxes (`View`, `Control`, `Clipboard`, `File Transfer`). |
| **MVP-06** | **Encrypted Communication** | Mandatory TLS 1.3 for API/WebSocket signaling, WebRTC DTLS-SRTP + SCTP encryption for media/data, and Ed25519-signed SDP DTLS fingerprint verification (`ADR-007`). |
| **MVP-07** | **Secure File Transfer** | Bidirectional chunked file transfer over dedicated `file-transfer` SCTP DataChannel with SHA-256 integrity verification, per-session authorization, path traversal protection, and host visibility. |
| **MVP-08** | **Clipboard Sharing** | Permission-gated text/image clipboard synchronization over the `clipboard` DataChannel with size caps, format sanitization, and echo-loop suppression. |
| **MVP-09** | **Multi-Monitor Support** | Discovery of all active host displays, display switcher in Viewer UI, per-monitor DPI/Retina coordinate normalization, and dynamic reconfiguration handling. |
| **MVP-10** | **Connection History** | Local and account-backed history of past incoming and outgoing sessions (peer Device ID, alias, timestamps, duration, transport mode P2P/TURN, termination reason). |

### 4.2 Post-MVP Features (Phase 5+)

| ID | Feature | Deferral Rationale |
| :--- | :--- | :--- |
| **POST-01** | **Unattended Access** | Requires privileged OS background service architecture (`RemoteXService` on Windows / `LaunchDaemon` + session agent on macOS / `systemd` service on Linux where Wayland/DM allows, `ADR-014`), trusted-device enrollment, and strict MFA/credential policies. |
| **POST-02** | **Team & Organization Management** | Organization-scoped RBAC, member invitations, seat billing, and shared address books build atop the single-user MVP schema already reserved in `DATABASE_SCHEMA.md`. |
| **POST-03** | **Multiple Simultaneous Sessions** | Requires multi-pipeline GPU encoder scheduling, multi-window Viewer tabs, and per-session bandwidth isolation. |
| **POST-04** | **Remote Reboot & Reconnect** | Depends directly on **POST-01** privileged service running across login screen / Session 0 / pre-login `LoginWindow`. |
| **POST-05** | **System Audio Streaming** | Requires separate WASAPI loopback (Windows) and ScreenCaptureKit audio capture (macOS) plus Opus encoding and A/V sync. |
| **POST-06** | **In-Session Text Chat** | Useful support UX, straightforward DataChannel addition once core transport and UI stabilize. |
| **POST-07** | **Session Recording** | Requires explicit dual-party consent indicator, local/cloud encrypted container muxing, and compliance retention controls. |
| **POST-08** | **Enterprise Policies** | Organization-wide policies (disable clipboard, enforce view-only, allowlist IPs, restrict file sizes). |
| **POST-09** | **SSO (OIDC / SAML 2.0)** | Enterprise identity provider integration (Okta, Entra ID, Google Workspace). |
| **POST-10** | **On-Premises / Self-Hosted Deployment** | Containerized control-plane + Coturn bundle for air-gapped or regulated enterprise networks. |

---

## 5. Detailed Functional Requirements (MVP)

### FR-1: Device Identity & Registration (`MVP-01`, `MVP-02`)
1. On first launch, the desktop engine shall generate a fresh **Ed25519** keypair inside the platform-native crypto/storage module (`remotex-crypto` backed by `remotex-platform-windows`, `remotex-platform-macos`, or `remotex-platform-linux`).
2. The private key shall **never** be exported in plaintext to disk logs, backend APIs, or the React UI (`DESKTOP_APPLICATION_SPEC.md`, `SECURITY_THREAT_MODEL.md`).
3. The app registers its public key, OS type, OS version, architecture, and client version via `POST /api/v1/devices/register`.
4. The backend assigns:
   - An immutable UUIDv7 internal identifier (`devices.id`).
   - A unique, random 9-digit numeric Device ID (`100000000`–`999999999`)—sequential IDs are prohibited to prevent enumeration.
5. **Acceptance Criteria**:
   - Restarting the app preserves the same Device ID and Ed25519 identity.
   - Rotating or revoking a device key invalidates active device credentials immediately.
   - Attempting to register a duplicate public key or spoof an existing Device ID returns `409 Conflict` / `403 Forbidden`.

### FR-2: Presence & Address Book (`MVP-02`, `MVP-10`)
1. While the desktop application is running and signed in / registered, it maintains a single authenticated TLS WebSocket connection (`wss://signal.remotex.io/v1/ws`) with heartbeat pings.
2. Presence state (`online`, `busy`, `offline`) is stored ephemerally in Redis with a short TTL so stale connections expire automatically.
3. Authenticated users can save frequently accessed devices in their personal Address Book (`alias`, `notes`, `tags`) via `/api/v1/address-book`.
4. **Acceptance Criteria**:
   - Closing or crashing the host app transitions its presence to `offline` within the Redis heartbeat TTL window (target: ≤ 35 seconds).

### FR-3: Connection Request & Explicit Host Approval (`MVP-05`)
1. A Viewer enters a target 9-digit Device ID (or selects from Address Book) and requests specific capabilities (`view`, `control`, `clipboard`, `file_transfer`).
2. The Host displays a prominent, non-dismissible-by-accident approval dialog showing:
   - Requester account name / email (if signed in) and requester Device ID.
   - Requester key fingerprint short code / **6-character Short Authentication String (SAS)** derived from session handshake keys.
   - Independent toggles for `Allow Remote Control`, `Allow Clipboard`, and `Allow File Transfer` (Screen View is mandatory for an active session).
   - `Accept` and `Decline` buttons, plus an automatic expiration timer (60 seconds).
3. **Rule**: No screen frame, clipboard item, file chunk, or input event may be transmitted before the Host explicitly clicks `Accept` and OS permissions (e.g., macOS Screen Recording, Linux Wayland XDG Desktop Portal consent) are verified.
4. **Host Visibility & Kill Switch**: While a session is active, the Host **must** render an always-visible floating status pill/HUD indicating an active remote session, the active permissions, and a single-click **Disconnect** button plus a **Pause Input** toggle (`Ctrl+Alt+Shift+Esc` / `Cmd+Option+Shift+Esc` emergency local hotkey).

### FR-4: Real-Time Screen Viewing & Multi-Monitor (`MVP-03`, `MVP-09`)
1. Upon session start, the Host enumerates all active monitors (ID, friendly name, physical pixel resolution, logical coordinates, DPI/Retina scale factor, primary flag) and sends the monitor topology over `telemetry`.
2. By default, the Host captures the primary monitor; the Viewer may switch displays or select an "All Displays" / individual display view via a toolbar selector.
3. Monitor hotplug, sleep/wake, or resolution change on the Host triggers a `MonitorTopologyChanged` telemetry message and reconfigures the capture/encode pipeline cleanly without crashing the session.
4. Video transport adapts target bitrate and frame rate dynamically in response to network feedback (`TWCC` / packet loss / RTT) without stalling input responsiveness.

### FR-5: Authorized Remote Control (`MVP-04`)
1. Input injection on the Host is **disabled** unless:
   - The Host granted `control` permission at approval (or enabled it mid-session), AND
   - On macOS, Accessibility permission (`AXIsProcessTrusted`) is granted, AND
   - On Linux Wayland, the user approved `RemoteDesktop` device control in the XDG Portal dialog.
2. Viewer pointer coordinates are normalized relative to the currently selected display (`[0.0, 1.0]` X and Y) so differing resolutions and HiDPI/Retina/fractional scaling on Viewer and Host map accurately.
3. Keyboard events transmit physical USB HID / platform-independent keycodes alongside modifier states, with a Viewer UI toggle for cross-OS shortcut mapping (`Cmd` ↔ `Ctrl` between macOS and Windows/Linux; 1:1 `Ctrl`/`Super` between Windows and Linux).
4. **OS Security Boundary Compliance**:
   - On Windows, if the Host runs unelevated, Windows UIPI blocks input into elevated (UAC/Admin) windows; the UI notifies the Viewer clearly (`"Elevated window requires host interaction"`) rather than attempting privilege bypasses.
   - On macOS, Secure Input fields (password prompts) block synthetic keystrokes by OS design; RemoteX surfaces this state rather than attempting workarounds.
   - On Linux Wayland, lock screens, TTYs, and Polkit authentication dialogs are isolated by the compositor; RemoteX surfaces this boundary transparently and never uses root/`/dev/uinput` bypasses.

### FR-6: Clipboard Sharing (`MVP-08`)
1. Clipboard sync is bidirectional when `clipboard` permission is active, with independent host-side mute toggle. On Linux Wayland compositors lacking `org.freedesktop.portal.Clipboard`, RemoteX clearly indicates focused/manual sync mode (`PLATFORM_CAPABILITY_MATRIX.md`).
2. Supported MVP formats: UTF-8 plain text (max 1 MiB) and PNG/DIB bitmap images (max 10 MiB). Rich file-drop clipboard paths are excluded in MVP for security (use File Transfer instead).
3. Loop prevention: Every clipboard payload carries a source origin ID and content SHA-256 hash; applying a remote clipboard update suppresses the immediately resulting local OS clipboard change notification.

### FR-7: Secure File Transfer (`MVP-07`)
1. File transfers occur P2P (or via TURN) over the encrypted `file-transfer` SCTP DataChannel—files **never** pass through or persist on RemoteX backend servers.
2. Metadata (`filename`, `size_bytes`, `sha256_expected`, `sender_device_id`) is sent first; the receiving Host/User must see transfer progress and destination folder (`Downloads/RemoteX/` by default, sanitized via `basename` + traversal rejection).
3. Files are streamed in 64 KiB chunks with sliding-window flow control so file transfers never starve real-time input or video streams.
4. Upon completion, the receiver verifies the full SHA-256 digest and logs a metadata-only audit event (`file_transfers` metadata if account-linked; zero file contents stored on server).

### FR-8: Connection History (`MVP-10`)
1. Both local desktop storage (for quick recent connections) and the PostgreSQL `sessions` table (for authenticated users) record session metadata: direction (`incoming`/`outgoing`), peer Device ID, start/end timestamps, transport path (`p2p_host`, `p2p_srflx`, `turn_relay`), and termination reason.
2. Users can view and filter recent sessions in the Desktop History tab and Customer Dashboard.

---

## 6. Non-Functional Requirements & Measurable Engineering Targets

> **Important Note**: Because Phase 0 contains no running implementation, the numeric values below are **engineering targets to be validated in Phase 1–4 testing** (`TESTING_STRATEGY.md`), **not** observed benchmarks.

| Category | Target Metric | Measurement Method |
| :--- | :--- | :--- |
| **LAN Glass-to-Glass Latency** | Target: ≤ 40 ms p95 at 1080p60 | Timestamped frame-counter / optical-loopback harness (`TESTING_STRATEGY.md`) |
| **WAN P2P Glass-to-Glass Latency** | Target: RTT + ≤ 45 ms encoding/decoding overhead p95 | Stage-by-stage `tracing` spans + WebRTC stats |
| **Frame Rate** | Target: 30–60 fps adaptive on active screen changes; ≤ 2 fps idle delta | Capture & encode frame timestamps |
| **Connection Establishment Time** | Target: ≤ 3.0 s P2P, ≤ 5.0 s TURN fallback after host click | Signaling timestamp to first decoded keyframe |
| **Host CPU Overhead (Hardware Encode)** | Target: ≤ 12% average CPU on modern 4+ core laptops during 1080p30 | OS profiler (`etw`/PerfMon on Win, `Instruments`/Powermetrics on macOS, `perf`/`pw-top` on Linux) |
| **P2P Connection Success Rate** | Target: ≥ 75% direct P2P across consumer NATs; ≥ 99% combined with TURN | Cross-network NAT matrix tests |
| **Control Plane Availability** | Target: 99.9% uptime for Signaling & Auth APIs (post-launch SLA goal) | Prometheus blackbox + synthetic WebSocket probes |
| **Security & Privacy** | 0 plaintext secrets; 100% OS permission compliance; mandatory E2EE | Static audit, DAST, TCC/UAC verification suite |

---

## 7. Compliance With Mandatory Engineering Rules

1. **No fake functionality / no mocked production paths**: Every MVP feature connects end-to-end through real OS APIs, real WebRTC/Coturn transport, and real NestJS/PostgreSQL/Redis services.
2. **No unauthorized remote access / hidden capture**: Unattended access is explicitly deferred to Post-MVP (`POST-01`) with dedicated privileged service + strong auth; MVP requires explicit live user approval per session and displays a persistent Host HUD.
3. **No OS security bypasses**: macOS TCC (Screen Recording + Accessibility), Windows UAC/UIPI, and Linux Wayland XDG Desktop Portal / compositor isolation are strictly respected and transparently communicated in UI.
4. **No plaintext credentials**: Passwords use Argon2id; refresh tokens/API tokens stored as SHA-256 digests; device private keys remain inside OS Keychain / DPAPI-CNG.
5. **No premature microservices**: Backend is a single NestJS modular monolith (`apps/api`) backed by PostgreSQL and Redis.
6. **Clean IP**: 100% original codebase, protocols, and design system.
7. **Honest AI & Diagnostics**: Measured device/network metrics are always distinguished from AI-generated explanations, unmeasurable metrics stay `null`/`unavailable`, and AI features remain explicitly marked inactive unless a server-side provider is configured.
8. **Strict Public API & Ecosystem Separation**: Third-party apps integrate exclusively via OAuth 2.0 scopes, isolated sandbox credentials, and signed anti-SSRF webhooks—never bypassing host session consent or invoking remote input/shell commands.
9. **Evidence-Based Scalability & Residency**: Regional deployments (`ap-south-1`, `ap-southeast-1`, `eu-central-1`, `us-east-1`), RPO/RTO claims, and media capacity figures require measured reproducible benchmarks; tenant data residency uses explicit `organizations.primary_region` with zero silent cross-region replication.
