# RemoteX Phase 3 — Device Registration & Proof-of-Possession (`Sub-Phase 3.2`)

- **Backend Module:** [devices.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/devices/devices.service.ts), [devices.controller.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/devices/devices.controller.ts), [ed25519.util.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/common/security/ed25519.util.ts)

## Implemented Flows
1. **Ed25519 Device Registration (`POST /api/v1/devices/register`)**:
   - Validates User JWT + Ed25519 public key length (exact 32 raw bytes) + canonical PoP signature (`REMOTEX_DEVICE_POP_V1|register|{keyId}|device_register|{timestamp}|{nonce}`).
   - Enforces timestamp skew (`<= 300s`) and single-use replay prevention (`ReplayGuardService`).
   - Assigns cryptographically random 9-digit `publicDeviceId` (`100000000`..`999999999`) and `deviceUuid` (UUIDv4).
2. **Public Status Lookup (`GET /api/v1/devices/:publicDeviceId/status`)**:
   - Strictly rate-limited (`15 lookups / 60s`), returning only `{ online, acceptsIncoming, presenceState }` with zero pre-approval PII (no IP address, email, or OS details) and indistinguishable `404` for missing or revoked devices.
3. **Key Rotation (`POST /api/v1/devices/:deviceId/rotate-key`)**:
   - Requires owner JWT + PoP signed by currently active Ed25519 key over `rotate:{newFingerprintHex}`. Increments `keyVersion`.
4. **Device Revocation (`POST /api/v1/devices/:deviceId/revoke`)**:
   - Marks device revoked, wipes Redis presence, auto-terminates any active remote sessions via `onDeviceRevoked` hooks, kicks live WebSocket (`4003`), and records an audit event.
5. **Unattended Guard**: `PATCH /api/v1/devices/:deviceId` explicitly rejects `allowUnattendedAccess: true` (`403 UNATTENDED_OUT_OF_SCOPE`).
