# RemoteX Phase 3 — Authenticated WebSocket Signaling (`Sub-Phase 3.5`)

- **Backend Gateway:** [signaling.gateway.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/signaling/signaling.gateway.ts)
- **Endpoint:** `/v1/ws` (`ws://localhost:4000/v1/ws` dev, `wss://signal.remotex.io/v1/ws` TLS edge)

## Security & Protocol Guarantees
1. **Challenge-Response Authentication**: Server immediately sends `auth.challenge` (`24-byte` CSPRNG hex nonce). Socket remains locked until client returns `auth.verify` signed by the registered device's Ed25519 key (`REMOTEX_DEVICE_POP_V1|...|websocket_connect|...`), verified with `ReplayGuardService`.
2. **Never Proxies Video Frames**: Explicit `MEDIA_PROXY_FORBIDDEN` check closes sockets attempting `video.*` / `media.frame*` payloads, and `maxPayload` caps signaling frames at `64 KiB`.
3. **Session Participant Authorization**: Every `signal.sdp.*`, `signal.ice.*`, and `session.terminate` validates that the sending socket's `deviceUuid` is an active, non-revoked participant of `sessionId` (blocks cross-session injection).
4. **`ADR-007` SDP Fingerprint Attestation**: `signal.sdp.offer` and `signal.sdp.answer` require a valid Ed25519 signature binding `(sessionId, role, dtlsFingerprintSha256, sigNonce)` against the SDP `a=fingerprint:sha-256` line. Any 1-char mutation fails with `INVALID_SDP_ATTESTATION`.
5. **Immediate Revocation Kick**: Revoking a device closes its live socket (`4003 device_revoked`) and drops Redis presence.
