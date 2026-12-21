# RemoteX — Security Threat Model & Controls

**Document Version:** 1.0 (Phase 0)  
**Methodology:** STRIDE Threat Modeling + Trust Boundary Analysis + Defense-in-Depth

---

## 1. Security Philosophy & Core Invariants

1. **Owner Sovereignty**: The physical owner of the Host device always holds final authority—visible session indicator, live permission toggles, and one-click local kill-switch.
2. **Zero Hidden Capture**: No silent background screen streaming in MVP; OS TCC (macOS), UAC/UIPI (Windows), and XDG Desktop Portal / PipeWire (Linux Wayland) boundaries are strictly respected. On Linux X11—where OS-level capture/input prompts do not exist—RemoteX's Host Approval Modal, persistent HUD, and kill-switch remain mandatory before any capture starts.
3. **Cryptographic Non-Impersonation**: A 9-digit Device ID (`XXX XXX XXX`) is a public routing handle only. Authentication and peer identity verification rely exclusively on **Ed25519** asymmetric cryptography.
4. **Least-Knowledge Control Plane**: Backend signaling and TURN relays never see unencrypted video, keystrokes, clipboard text, or transferred file bytes.

---

## 2. Trust Boundaries

```mermaid
flowchart LR
    subgraph TB1["Trust Boundary 1: Viewer Endpoint"]
        VUI["React UI (WebView)"] -->|"IPC"| VCore["Rust Core + OS Keystore"]
    end

    subgraph TB2["Trust Boundary 2: Untrusted Internet / NATs"]
        TLS["TLS 1.3 (API / WSS)"]
        DTLS["DTLS-SRTP + SCTP (E2EE)"]
        Relay["Coturn Relay (Semi-Trusted Infra)"]
    end

    subgraph TB3["Trust Boundary 3: Control Plane"]
        API["NestJS API"] --> DB[("PostgreSQL + Redis")]
    end

    subgraph TB4["Trust Boundary 4: Host Endpoint"]
        HCore["Rust Core + OS Keystore"] -->|"TCC / SendInput / Portal-libei-X11"| HOS["Windows / macOS / Linux OS"]
    end

    VCore <-->|"TLS 1.3"| API
    HCore <-->|"TLS 1.3"| API
    VCore <-->|"E2EE P2P or Opaque TURN"| DTLS
    DTLS <--> HCore
    DTLS -.->|"Fallback"| Relay
```

---

## 3. Comprehensive Threat Matrix (All 11 Mandatory Risk Categories)

| # | Threat Category | Concrete Attack Vector | Severity | Required Mitigations | Validation Method |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Unauthorized Remote Access** | Attacker guesses 9-digit ID and connects silently or brute-forces approvals. | Critical | Random non-sequential 9-digit IDs; strict lookup rate limiting (15/min); mandatory explicit Host UI approval (`MVP-05`); Post-MVP unattended access disabled (`allow_unattended_access=false`) and gated behind MFA + trusted-device ACLs. | Integration negative tests; ID enumeration fuzzing. |
| 2 | **Device Impersonation** | Attacker claims someone else's `public_device_id` during signaling or registration. | Critical | Ed25519 PoP signature on registration, WS handshake (`auth.challenge`), and every request; private key locked in OS Keychain/DPAPI. | Spoofed Device ID signature rejection test. |
| 3 | **Session Hijacking** | Attacker steals JWT or intercepts signaling to inject ICE candidates / take over live session. | Critical | Short-lived 15m JWT + rotating refresh tokens with reuse-detection family revocation; WebSocket bound to device Ed25519 session; DTLS session bound to peer Ed25519 keys. | Token reuse test; mid-session rogue ICE candidate test. |
| 4 | **Replay Attacks** | Attacker replays captured `auth.verify`, `POST /sessions/request`, or SDP signatures. | High | Single-use 60s Redis `auth:challenge` nonces; signed `X-Device-Timestamp` (±30s window) + `X-Device-Nonce` deduplication; signed SDP includes unique `session_id` + `sig_nonce`. | Replay captured HTTP/WS frames in integration suite. |
| 5 | **Man-in-the-Middle (MITM)** | Compromised signaling node or rogue proxy swaps SDP DTLS fingerprints during WebRTC setup. | Critical | Mandatory TLS 1.3; **Ed25519-signed SDP DTLS fingerprint attestation** (`ADR-007`) verified peer-to-peer before DTLS completes; visual 6-char SAS code displayed in Host/Viewer HUD. | Unit/integration test mutating 1 byte of SDP `a=fingerprint` must abort connection. |
| 6 | **Malicious File Transfers** | Path traversal (`../../.ssh/authorized_keys`), zip-bombs, or deceptive silent drops. | High | Explicit Host permission (`file_transfer`) + visible progress UI; strict `basename` sanitization + symlink/traversal rejection; target directory locked to `Downloads/RemoteX/`; SHA-256 verification; no auto-execution of received files. | Path traversal & malformed filename unit test suite. |
| 7 | **Credential Theft** | Extraction of passwords, JWTs, or Ed25519 private keys from disk, logs, or WebView XSS. | Critical | Argon2id password hashes; zero private keys in React WebView or logs; OS Keychain (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), Windows DPAPI/CredMan, & Linux Secret Service (`oo7`, zero plaintext fallback); strict CSP in Tauri WebView. | Static secret scan; inspect local files & locked-keyring negative test on Linux. |
| 8 | **Relay Abuse (SSRF / Open Proxy)** | Attacker uses Coturn `TURN` credentials to scan internal VPC metadata (`169.254.169.254`) or relay arbitrary traffic. | High | Ephemeral 10-min HMAC-SHA1 TURN credentials bound to `session_id`; Coturn `denied-peer-ip` blocking RFC1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), loopback (`127.0.0.0/8`), link-local (`169.254.0.0/16`), multicast; `no-cli`, `stale-nonce`, per-allocation bandwidth quotas (`max-bps`). | Automated SSRF test attempting TURN `CreatePermission` to `127.0.0.1` and `169.254.169.254`. |
| 9 | **Denial of Service (DoS)** | Flooding signaling WS, spamming connection requests to annoy a victim, or saturating Coturn bandwidth. | High | Nginx connection limits; Redis sliding-window rate limits per IP, User, and Target Device (max 3 pending requests per target); Coturn `user-quota` and `total-quota`; 60s request expiration + ability to mute incoming requests. | Load/flood test against staging Nginx + NestJS + Coturn. |
| 10 | **Insecure Updates** | Attacker compromises CDN/DNS or APT/DNF mirror to push trojanized binary. | Critical | HTTPS + Tauri Ed25519 updater signature verification (offline root/release key); Windows Authenticode + macOS Developer ID + Apple Notarization + Linux GPG-signed `.deb`/`.rpm` repos; reproducible CI builds (`Cargo.lock`, `pnpm-lock.yaml`). | Tampered update manifest/binary/package signature rejection test. |
| 11 | **Permission Escalation** | Viewer sends input/file commands when Host granted `view`-only, or abuses OS elevation / `/dev/uinput`. | High | Host Rust core enforces permission bitmask locally on every incoming `input-*`, `clipboard`, and `file-transfer` message—never trusts Viewer UI state; OS UIPI (Windows), TCC/Secure Input (macOS), and unprivileged XDG Portal/`libei` (Linux — never root/`uinput`) honored strictly. | Adversarial Viewer test sending `InputEvent` / `FileOffer` during View-Only session must be dropped and audited. |

---

## 4. Deep-Dive Security Architecture Controls

### 4.1 Device Identity & Key Lifecycle
- **Key Generation**: Cryptographically secure OS CSPRNG (`OsRng` / `SecRandomCopyBytes` / `BCryptGenRandom`) creates an Ed25519 keypair.
- **Storage**:
  - **macOS**: Keychain item scoped to `io.remotex.desktop`, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (non-iCloud-synced so cloned/restored backups on another Mac do not inherit device identity!).
  - **Windows**: Protected with `CryptProtectData` (DPAPI, `CRYPTPROTECT_LOCAL_MACHINE` only for future service; `CURRENT_USER` for MVP) or CNG Key Storage Provider (`NCRYPT_ALLOW_EXPORT_FLAG` disabled if supported, else DPAPI-wrapped blob in user app data + Credential Manager).
  - **Linux**: Stored via Freedesktop Secret Service (`org.freedesktop.secrets` using pure-Rust `oo7`) backed by GNOME Keyring or KDE KWallet. If the session keyring is locked or absent, RemoteX refuses plaintext fallback and prompts the user to unlock their keyring.
- **Rotation & Revocation**: Owners can rotate or revoke a lost/stolen laptop from the Customer Dashboard (`apps/dashboard`). Revocation updates PostgreSQL, sets Redis `revoked:device:{id}`, and immediately terminates active WebSockets/sessions.

### 4.2 Unattended Access Guardrails (Post-MVP Policy)
Because unattended access (`POST-01`) carries high risk if misconfigured, Phase 5+ implementation is gated on:
1. Explicit opt-in by device owner (default `FALSE`).
2. User account **MFA mandatory** (`mfa_enabled = TRUE`) before enabling unattended access.
3. Separate unattended authorization secret (Argon2id/Ed25519 trusted-device pairing) + optional IP/org allowlist.
4. Persistent local banner + OS notification whenever an unattended session connects, plus configurable delay/abort grace timer.

### 4.3 Tamper-Evident Audit Logging
- Security-critical events (`auth.login`, `auth.mfa_failed`, `device.registered`, `device.revoked`, `session.requested`, `session.approved`, `session.terminated`, `file_transfer.completed`, `billing.plan_changed`) append synchronously or via reliable outbox to `audit_logs`.
- Database triggers block `UPDATE` and `DELETE` on `audit_logs` (`DATABASE_SCHEMA.md`).

### 4.4 Supply-Chain & CI Hardening
- Pin `Cargo.lock` and `pnpm-lock.yaml`; run `cargo audit`, `cargo deny` (license + vulnerability check—reject GPL dependencies), and `pnpm audit` in CI.
- Code signing keys live strictly in cloud HSM / Azure Trusted Signing / ephemeral GitHub OIDC-scoped macOS keychain during signed release workflows—never committed or exposed on pull requests from forks.

### 4.5 Phase 6 AI Privacy & Prompt-Injection Controls (`PHASE_6_AI_PRIVACY_SECURITY.md`)
- AI provider API keys exist solely in server-side `apps/api` configuration; `AI_PROVIDER=disabled` until provisioned.
- Inbound diagnostic payloads reject forbidden keys (`clipboard`, `password`, `keystrokes`, `privateKey`, `screenFrame`, `fileBytes`) and spoofed client token/cost fields (`promptTokens`, `completionTokens`).
- `redactSensitiveText` strips JWTs, API keys, PEM blocks, emails, IPs, and user home paths before serialization inside `<untrusted_diagnostic_data>`.
- Prompt-injection patterns trigger `ai.prompt_injection_flagged` audit records; LLM outputs recommending destructive shell commands, Defender/firewall tampering, permission bypasses, or unattended enabling are rejected by `validateAiStructuredOutput` in favor of rule-based fallback.

### 4.6 Phase 7 Developer Platform, OAuth 2.0 & Anti-SSRF Controls (`PHASE_7_SECURITY_AUDIT.md`)
- OAuth 2.0 rejects ROPC (`grant_type=password`), mandates `S256` PKCE, revokes `issuedFamilyId` on authorization-code replay, and revokes token families upon refresh-token reuse.
- Webhooks enforce HTTPS, disallow URL credentials and redirects, block private/loopback/metadata IPv4/IPv6 + `::ffff:*` CIDRs, re-run DNS resolution immediately before outbound delivery (DNS-rebinding defense), sign payloads via HMAC-SHA256, and suspend endpoints after 5 consecutive failures.

### Phase 8 HA, Relay & Multi-Region Security Controls
- Lua atomic socket-ownership fencing (`releaseSocketOwnerIfMatch`) prevents stale signaling closes from spoofing offline presence across replicas.
- Internal services (`redis:6379`, `prometheus:9090`, `loki:3100`) are bound solely to `remotex_internal`; Grafana is loopback-only (`127.0.0.1:3005`); `/api/v1/metrics` denies public ingress at Nginx.
- Regional TURN exhaustion fails closed (`503 NO_HEALTHY_TURN_RELAY`); private/metadata destination CIDRs stay blocked; `organizations.primary_region` prevents silent cross-region data replication.
- Production dependency audit (2026-12-19): `0 critical`, `0 high`, `4 moderate` (`express > qs`).
