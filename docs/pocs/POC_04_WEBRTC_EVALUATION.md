# PoC #4 — Rust WebRTC Stack Evaluation (`webrtc-rs` vs `str0m` + Coturn + `ADR-007`)

**Completion State**:
- **Implemented**: Yes ([pocs/poc-04-webrtc-eval/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-04-webrtc-eval/Cargo.toml))
- **Compiled**: Yes (`cargo build --release`)
- **Executed & Benchmarked (macOS Apple M1)**: Yes (`webrtc-rs 0.12` local P2P + ICE restart + local Coturn STUN & TURN UDP; `str0m 0.7` local P2P + synthetic 5% loss / 40ms jitter / 1000 kbps cap + 300ms outage recovery)
- **Partially Blocked / Pending Staging**: CA-signed `turns://` (`TLS 443`) test (`15349` failed cleanly with untrusted self-signed cert), multi-host WAN NAT / corporate firewall traversal, and `str0m` external TURN relay allocation client validation.

---

## 1. Objective

Compare **`webrtc-rs` (`webrtc 0.12`)** and **`str0m` (`0.7`, sans-I/O)** using synthetic H.264 Annex-B RTP traffic and 5 isolated SCTP DataChannels (`input-reliable`, `input-unreliable`, `clipboard`, `file-transfer`, `telemetry`) without transmitting any real user screen data:
1. Validate P2P ICE connectivity, STUN, TURN over UDP, and TURN over TLS (`Coturn 4.19.2`).
2. Validate ICE restart / outage recovery.
3. Verify all 5 required DataChannel reliability modes (ordered/reliable vs unordered `maxRetransmits: 0` + 512 KiB SHA-256 integrity).
4. Verify **`ADR-007` Ed25519 SDP DTLS Fingerprint Attestation** (immediate abort on 1-character SDP `a=fingerprint` tampering).

---

## 2. Environment & Dependencies

- **Host**: macOS 26.6.2 (`arm64`), Apple M1 (8 cores, 8 GiB RAM)
- **Coturn**: `/opt/homebrew/bin/turnserver` `4.19.2` (`--listening-port 13478`, `--tls-listening-port 15349`, HMAC-SHA1 time-limited credentials, `allow-loopback-peers`)
- **Crates**:
  - [common](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-04-webrtc-eval/common/src/lib.rs): `ed25519-dalek 2.1`, `sha2 0.10`, `rand 0.8`, `getrusage` CPU time & RSS accounting
  - [webrtc-rs-bench](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-04-webrtc-eval/webrtc-rs-bench/src/main.rs): `webrtc 0.12`, `tokio 1`, `hmac 0.12`, `sha1 0.10`
  - [str0m-bench](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-04-webrtc-eval/str0m-bench/src/main.rs): `str0m 0.7`, `tokio 1`, `rand 0.8`
- **Safety Constraint**: `BYPASS_SANDBOX` / unsandboxed local sockets were required because `sandbox-exec` drops localhost UDP loop packets with `EPERM`.

---

## 3. Commands Executed

```zsh
cargo build --release --manifest-path "pocs/poc-04-webrtc-eval/Cargo.toml"
./pocs/poc-04-webrtc-eval/target/release/str0m-bench
./pocs/poc-04-webrtc-eval/target/release/webrtc-rs-bench \
  --stun-url stun:127.0.0.1:13478 \
  --turn-url turn:127.0.0.1:13478 \
  --turn-tls-url "turns:127.0.0.1:15349?transport=tcp" \
  --turn-secret "<ephemeral-local-secret>"
```

---

## 4. Measured Benchmark Results

### 4.1 Direct P2P Comparison (`127.0.0.1`, 90 synthetic H.264 frames + 5 DataChannels + 512 KiB SHA-256)

| Metric | `webrtc-rs (0.12)` Direct P2P + ICE Restart | `str0m (0.7 sans-I/O)` Direct P2P |
|---|---:|---:|
| **Handshake Time (`ms`)** | `32.46 ms` (standalone run: `6.31 ms`) | `8.83 ms` |
| **ICE Restart Renegotiation (`ms`)** | `2.64 ms` (standalone run: `1201.96 ms`) | N/A (tested via 300ms outage scenario below) |
| **DataChannels Verified** | 5/5 (`clipboard`, `file-transfer`, `input-reliable`, `input-unreliable`, `telemetry`) | 5/5 |
| **RTP Sent / Received** | `90` frames -> `363` fragmented RTP packets | `90` -> `90` reassembled media samples |
| **Input Reliable / Unreliable** | `50/50` / `100/100` | `50/50` / `100/100` |
| **Telemetry RTT Avg / p95 (`ms`)** | `0.26 ms` / `0.40 ms` | `6.81 ms` / `7.48 ms` (bounded by 5 ms loop poll timeout) |
| **512 KiB File Transfer + SHA-256** | `18.31 Mbps` (`207.51 Mbps` w/ STUN), `sha256_ok: true` | `133.04 Mbps`, `sha256_ok: true` |
| **ADR-007 1-char SDP Tamper Rejected** | `true` | `true` |
| **Process CPU Time (`ms`)** | `158.76 ms` (`166.03 ms` standalone) | **`78.60 ms` (~2.0x lower CPU)** |
| **Peak RSS (`MB`)** | `12.86 MB` | **`11.39 MB`** |

### 4.2 Coturn 4.19.2 Traversal (`webrtc-rs 0.12`)

| Scenario | Handshake (`ms`) | DCs Verified | Avg / p95 DC RTT (`ms`) | File Transfer (`Mbps`) | CPU (`ms`) | RSS (`MB`) | Result |
|---|---:|---|---:|---:|---:|---:|---|
| **`stun:127.0.0.1:13478`** | `7.25 ms` | 5/5 | `0.20 / 0.25 ms` | `207.51 Mbps` (`sha256_ok`) | `126.00 ms` | `16.00 MB` | **PASSED** |
| **`turn:127.0.0.1:13478` (Forced Relay UDP)** | `2036.78 ms` | 5/5 | `1.65 / 4.10 ms` | `135.69 Mbps` (`sha256_ok`) | `147.06 ms` | `16.16 MB` | **PASSED** |
| **`turns:127.0.0.1:15349?transport=tcp`** | — | — | — | — | — | — | **FAILED cleanly (self-signed cert timeout)** |

### 4.3 Impaired Network & Outage Recovery (`str0m 0.7`: 5% Packet Loss, 40 ms Jitter, 1000 kbps Cap, 300 ms Total Outage)

- **Handshake (`ms`)**: `1046.55 ms`
- **300 ms Outage Recovery (`PING:999` round-trip post-outage)**: `745.89 ms`
- **Media & Reliable Controls**: `5/5` DataChannels verified, `52/90` RTP frames arrived through 5% loss + 1 Mbps cap, `50/50` reliable, `100/100` unreliable, `524288 B` `sha256_ok: true` (`0.473 Mbps`)
- **Process CPU / RSS**: `397.90 ms` CPU, `10.97 MB` RSS

---

## 5. Observed Failure Cases & Architectural Findings

1. **`webrtc-rs` 64 KiB SCTP Burst Failure (`state=Closed`)**:
   - In the initial `webrtc-rs-bench` run using 64 KiB chunks (`chunks(64 * 1024)`), `webrtc-rs` threw `Error: send file chunk 4, state=Closed / DataChannel is not opened`.
   - **Root Cause**: Rapidly writing 64 KiB chunks saturated/tripped SCTP stream limits without flow-control backpressure. Switching to RFC 8831 safe **16 KiB chunks (`16 * 1024`)** combined with **`buffered_amount()` yielding (> 256 KiB)** completely eliminated the failure across all direct, STUN, and TURN-UDP runs.
2. **`str0m` SCTP Send-Buffer Backpressure & Head-of-Line Latency**:
   - `str0m`'s `Channel::write()` returns a partial/zero count (`Ok(0)`) or error once internal SCTP write buffers fill (~491 KiB in initial run) — callers **must** track byte offsets and retry after polling `Output`.
   - Furthermore, dumping a 512 KiB file transfer onto a `1000 kbps` link caused `telemetry` RTT pings to wait `8933 ms` behind queued SCTP packets (`avg_dc_rtt_ms: 8933.79 ms` in impaired scenario), proving **RemoteX MUST implement explicit per-DataChannel bandwidth scheduling so `input-*` and `telemetry` always preempt `file-transfer`**.
3. **TURN over TLS (`turns://`) Root Certificate Requirement**:
   - Against Coturn configured with an untrusted self-signed cert on `15349`, `webrtc-rs` timed out cleanly (`timed out waiting for webrtc-rs connected`). Production Coturn nodes **must** deploy valid CA-signed certificates (Let's Encrypt / ACME) on TCP/TLS port `443` and undergo staging verification before Phase 3 shipping.
4. **Native TURN Client Gap in `str0m`**:
   - Unlike `webrtc-rs` (`RTCIceServer`), `str0m 0.7` is pure sans-I/O and **does not bundle an async TURN UDP/TCP/TLS allocation client**. Using `str0m` in production would require building and maintaining a dedicated TURN client crate underneath `str0m`'s candidate loop.
5. **Security Clarification (`ADR-007`)**:
   - WebRTC DTLS-SRTP only guarantees encryption against passive wire observers; without peer authentication, a compromised signaling server can swap SDP DTLS fingerprints. Our PoC verified **Ed25519 signature binding over `(session_id, role, dtls_fingerprint_sha256, sig_nonce)`**, immediately aborting when `a=fingerprint` is altered by 1 character (`sdp_tamper_rejected: true`).

---

## 6. Go / No-Go Recommendation (`ADR-006`)

- **Recommendation**: **Select `webrtc-rs` (`0.12`) behind `crates/session` / `TransportSession` trait for MVP Phase 2/3, paired with mandatory 16 KiB SCTP chunking, `buffered_amount()` flow control, `input > clipboard/video > file-transfer` QoS pacing, and `ADR-007` Ed25519 SDP signature verification.**
- **Rationale**: `webrtc-rs` passed P2P, ICE restart, Coturn STUN (`7.25 ms`), and Coturn forced TURN-UDP (`135.69 Mbps`) out-of-the-box with built-in TWCC/NACK interceptors. While `str0m` demonstrated ~2.0x lower CPU (`78.6 ms` vs `158.8 ms`), lacking built-in TURN-UDP/TLS-443 support adds schedule and security-implementation risk for MVP. Keeping `TransportSession` trait-abstracted preserves an easy future swap to `str0m` in Phase 4+ if high-FPS CPU profiling justifies adding a custom TURN allocator.
- **Required Before Production Ship**: Verify `turns://:443` against Coturn with a valid CA-signed TLS certificate on two separate physical/WAN networks behind symmetric NAT.

