# RemoteX — Remote Connection Protocol Specification

**Document Version:** 1.0 (Phase 0)  
**Transport Foundation:** WebRTC (ICE/STUN/TURN, DTLS-SRTP, SCTP DataChannels) + Ed25519 Identity Attestation (`ADR-006`, `ADR-007`)

---

## 1. Plane Separation: Signaling vs. Transport vs. Relay

RemoteX does **not** invent a proprietary encrypted transport or NAT-traversal protocol when established IETF standards solve them securely and interoperably.

| Plane | Protocol / Tech | What Traverses It | Can It Read Screen / Input / Files? |
| :--- | :--- | :--- | :--- |
| **Signaling Plane** | TLS 1.3 WebSocket (`wss://signal.remotex.io/v1/ws`) via NestJS + Redis | Device presence, connection requests, approvals, SDP Offers/Answers (with Ed25519-signed DTLS fingerprints), ICE candidates, termination/revocation signals. | **No.** Zero video frames, zero keystrokes, zero clipboard/file data. |
| **Transport Plane** | WebRTC (`ICE` + `DTLS 1.2/1.3` + `SRTP` + `SCTP`) | Real-time video RTP stream + 5 encrypted SCTP DataChannels (`input-reliable`, `input-unreliable`, `clipboard`, `file-transfer`, `telemetry`). | **End-to-End Encrypted** between Viewer and Host peers. |
| **Relay Plane** | Coturn (`STUN` / `TURN` over UDP/TCP 3478 & TLS 443) | Opaque DTLS-SRTP/SCTP packets forwarded only when direct P2P hole-punching fails (e.g., symmetric NATs, strict UDP-blocking firewalls). | **No.** Coturn sees outer 5-tuple IP/port headers and opaque encrypted payloads only. |

---

## 2. WebRTC Stack Evaluation (`crates/remotex-transport`, `ADR-006`)

| Option | Architecture | Pros | Risks / Unknowns | Phase 0 Status |
| :--- | :--- | :--- | :--- | :--- |
| **`webrtc-rs`** | Async Tokio-native pure-Rust port of Pion WebRTC (`ice`, `dtls`, `srtp`, `sctp`, `webrtc`). | Mature battery of RFC implementations, async-native, integrates directly with `tokio`. | Higher memory allocations per packet; need to verify H.264 RTP packetization & TWCC feedback latency under 60fps load. | **Primary Candidate [PROPOSED]** |
| **`str0m`** | Sans-I/O pure-Rust WebRTC implementation. | Deterministic state machine, zero hidden thread pools, minimal allocations, great testability. | Requires writing/owning the async Tokio UDP/DTLS event loop wrapper and verifying TURN TCP/TLS allocation support. | **Strong Alternative [EVALUATE IN POC]** |

**[UNRESOLVED — POC REQUIRED]**: Phase 1 PoC #4 benchmarks `webrtc-rs` vs `str0m` across P2P LAN, Symmetric NAT TURN UDP, and TURN TLS-443 fallback before locking `ADR-006`.

---

## 3. Complete 13-Stage Connection Lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant V as "Viewer Desktop"
    participant API as "NestJS API & Signaling (WSS)"
    participant R as "Redis + PostgreSQL"
    participant T as "Coturn (STUN/TURN)"
    participant H as "Host Desktop"

    Note over H,R: "Stage 1–3: Registration, Identity & Presence"
    H->>H: "Generate Ed25519 Keypair (OS Keystore)"
    H->>API: "POST /api/v1/devices/register (Ed25519 PubKey)"
    API->>R: "Store device + assign random 9-digit Device ID"
    H->>API: "WSS Connect + Ed25519 Challenge-Response Auth"
    API->>R: "SET presence:{device_id} = online (TTL 35s)"

    Note over V,H: "Stage 4–6: Request, Approval & Authentication"
    V->>API: "POST /api/v1/sessions/request (target_device_id, caps)"
    API->>H: "WSS session.request.incoming (requester info, PubKey FP)"
    H->>H: "Display Approval Dialog + 6-char SAS Preview"
    H->>API: "WSS session.request.respond (accept, granted_caps)"
    API->>R: "Create session record + issue ephemeral TURN HMAC creds (10m TTL)"
    API-->>V: "WSS session.approved (session_id, ice_servers, host_pubkey)"
    API-->>H: "WSS session.started (session_id, ice_servers, viewer_pubkey)"

    Note over V,H: "Stage 7–10: Signaling, ICE, P2P & TURN Fallback"
    V->>V: "Create PeerConnection + local DTLS cert"
    V->>V: "Sign (session_id || dtls_fp || role) with Viewer Ed25519 PrivKey"
    V->>API: "WSS signal.sdp.offer (sdp + ed25519_sig)"
    API->>H: "Relay signal.sdp.offer"
    H->>H: "Verify Viewer Ed25519 signature over SDP DTLS fingerprint!"
    H->>H: "Sign Host (session_id || dtls_fp || role) with Host Ed25519 PrivKey"
    H->>API: "WSS signal.sdp.answer (sdp + ed25519_sig)"
    API->>V: "Relay signal.sdp.answer + Verify Host Ed25519 signature!"
    V<-->API: "Trickle ICE Candidates"
    API<-->H: "Trickle ICE Candidates"
    V<-->T: "STUN Binding / TURN Allocation (if needed)"
    H<-->T: "STUN Binding / TURN Allocation (if needed)"
    V<-->H: "Stage 9/10: Direct P2P DTLS-SRTP+SCTP (or via Coturn Relay)"

    Note over V,H: "Stage 11–13: Encrypted Media/Input, Termination & Revocation"
    V<-->H: "Verify SAS match; stream H.264 Video + 5 SCTP DataChannels"
    H->>API: "Host Kill-Switch or Viewer Disconnect -> WSS session.terminate"
    API->>V: "WSS session.terminated + release_all_modifiers()"
    Note over API,R: "Stage 13: Device/Token Revocation pushes WSS device.revoked immediately"
```

### Detailed Stage Specifications
1. **Device Registration**: Desktop generates an Ed25519 keypair in OS Keychain/DPAPI and registers public key + metadata via `POST /api/v1/devices/register`.
2. **Unique Device Identity**: Backend assigns immutable UUIDv7 (`devices.id`) and random 9-digit handle (`100000000`–`999999999`). The 9-digit ID is a **routing handle only**, never an authentication secret.
3. **Device Online Presence**: Desktop holds an authenticated WebSocket (`wss://signal.remotex.io/v1/ws`), sending `presence.heartbeat` every 15 s; Redis holds presence with 35 s TTL.
4. **Connection Request**: Viewer initiates `POST /api/v1/sessions/request` specifying `target_device_id` and requested capabilities (`view`, `control`, `clipboard`, `file_transfer`). Backend enforces rate limits and blocks self-connections or offline targets.
5. **Remote User Approval**: Host receives `session.request.incoming` and renders a modal with requester Device ID, account display name (if signed in), key fingerprint, and capability toggles. Request auto-expires in 60 seconds if unanswered.
6. **Authentication**: Both peers already proved possession of their Ed25519 keys on WebSocket connect (`challenge_nonce` signature) and user JWT if signed in. On approval, backend generates short-lived (10-minute TTL) Coturn REST HMAC credentials (`timestamp:session_id:device_id`).
7. **Signaling & Anti-MITM Fingerprint Binding (`ADR-007`)**:
   - Every SDP Offer/Answer **must** include an auxiliary `identity_proof` object: `ed25519_sig = Sign_PrivKey("REMOTEX-SDP-V1" || session_id || role || dtls_fingerprint_sha256 || nonce)`.
   - Peer **aborts** ICE/DTLS immediately if `ed25519_sig` fails verification against the expected peer public key or if the DTLS certificate fingerprint seen during handshake differs from the signed SDP fingerprint.
   - Both sides compute a **6-character Short Authentication String (SAS)** (`SHA-256(host_dtls_fp || viewer_dtls_fp || session_id)`) displayed in the HUD for optional out-of-band voice verification.
8. **ICE Negotiation**: Trickle ICE gathers `host` (LAN), `srflx` (STUN), and `relay` (TURN UDP/TCP/TLS) candidates concurrently.
9. **Direct P2P Connection Attempt**: ICE checks prioritize `host` → `srflx` connectivity pairs to establish a direct peer-to-peer UDP path with zero relay hop.
10. **TURN Relay Fallback**: If direct UDP fails within ICE timeout (e.g., symmetric NAT or corporate firewall blocking UDP), ICE seamlessly promotes the `relay` candidate over Coturn UDP 3478, TCP 3478, or TLS 443 (`turns:`).
11. **Encrypted Screen & Input Transport**: DTLS-SRTP carries video; DTLS-SCTP carries the 5 DataChannels. Host enforces granted permissions locally before executing any injected input, clipboard write, or file write.
12. **Session Termination**: Either peer clicks Disconnect (or Host triggers emergency kill-switch). Host immediately stops capture, calls `InputInjector::release_all_modifiers()`, closes `PeerConnection`, and notifies backend (`session.terminate`) to record `ended_at` and `termination_reason`.
13. **Credential Revocation**: Revoking a device or user session via API/Dashboard inserts the device/token ID into Redis revocation sets and immediately pushes `device.revoked` / `session.force_terminate` over active WebSockets so connected peers drop compromised sessions within seconds.

---

## 4. SCTP DataChannel Multiplexing Specification

All DataChannels are created by the Viewer (offerer) with negotiated IDs and explicit reliability semantics:

| Channel Label | Ordered | Reliability | Payload Format | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **`input-reliable`** | `true` | Reliable | Binary (`bincode`/framed) | Mouse button down/up, keyboard key down/up, Unicode text, modifier reset. Loss cannot be tolerated (would leave stuck keys). |
| **`input-unreliable`** | `false` | `maxRetransmits: 0` | Binary (compact 20B struct) | High-frequency mouse move (`nx`, `ny`, `display_id`, `seq`) and smooth scroll deltas. Latest position supersedes dropped older packets. |
| **`clipboard`** | `true` | Reliable | Binary header + UTF-8/PNG | Clipboard offer/payload (`sha256`, `mime`, `size <= 10 MiB`). |
| **`file-transfer`** | `true` | Reliable | Binary (`FileOffer`, `FileAccept`, `FileChunk` 64 KiB, `FileAck`, `FileComplete`) | P2P encrypted file streaming with SHA-256 verification and credit window (`max 8 chunks`). |
| **`telemetry`** | `true` | Reliable | JSON / CBOR | `MonitorTopology`, `PermissionUpdate`, `KeyFrameRequest`, `SecureDesktopAlert`, `Ping/Stats`. |

---

## 5. Video Adaptation & Resilience

- **Congestion Control**: WebRTC Transport-Wide Congestion Control (`TWCC`) / receiver feedback dynamically adjusts encoder target bitrate between **300 kbps** (weak cellular/congested WAN) and **25 Mbps** (4K60 LAN).
- **Resolution & FPS Scaling**: If bitrate drops below 1.2 Mbps, Host scales capture/encode resolution (e.g., 1080p → 720p) and lowers FPS (60 → 30 → 15) rather than letting packet queuing bloat input latency.
- **Keyframe Recovery**: Decoder frame drops trigger an RTCP `PLI` (Picture Loss Indication) or `telemetry` `KeyFrameRequest` (rate-limited to max 1 per 500 ms) to force an immediate IDR frame.
- **Network Interruption & ICE Restart**: If ICE enters `disconnected` for >2 s, Viewer initiates an **ICE Restart** over the signaling WebSocket (if signaling is reachable) for up to 15 seconds before cleanly terminating.
