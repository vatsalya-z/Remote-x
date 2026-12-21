# RemoteX — REST & WebSocket Signaling API Specification

**Document Version:** 1.0 (Phase 0)  
**Backend Stack:** Node.js 22 LTS + NestJS + TypeScript (`apps/api`)  
**Base URLs:** `https://api.remotex.io/api/v1` (REST) | `wss://signal.remotex.io/v1/ws` (WebSocket)

---

## 1. Global API Conventions

1. **Transport**: HTTPS / WSS over **TLS 1.3** strictly enforced at Nginx; unencrypted HTTP requests redirect or reject (`426`/`308`).
2. **Error Format (RFC 9457 Problem Details)**:
   ```json
   {
     "type": "https://docs.remotex.io/errors/device-offline",
     "title": "Target device is offline",
     "status": 409,
     "code": "DEVICE_OFFLINE",
     "request_id": "req_01J...",
     "detail": "Device 482 910 334 does not have an active signaling channel."
   }
   ```
3. **Pagination**: Cursor-based (`?cursor=...&limit=25`, max `100`).
4. **Idempotency**: Mutating endpoints (`POST /devices/register`, `POST /sessions/request`, billing actions) support `Idempotency-Key` header.
5. **Rate-Limit Headers**: Every response returns `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`.

---

## 2. Authentication & Device Proof-of-Possession Model

- **User Auth**: Short-lived **EdDSA / ES256 JWT** access token (15 min TTL) + rotating opaque refresh token (`user_sessions`, 30-day sliding TTL, stored in OS keystore on desktop and `HttpOnly; Secure; SameSite=Strict` cookie on web).
- **Device Auth (Proof-of-Possession)**: Endpoints and WebSocket handshakes acting on behalf of a device require signed headers (`X-Device-Id`, `X-Device-Timestamp`, `X-Device-Nonce`, `X-Device-Signature`) signed with the device's **Ed25519** private key, preventing stolen Device IDs from impersonating a device.

---

## 3. REST API Endpoints (`/api/v1`)

### 3.1 Authentication (`/api/v1/auth`)
| Method & Path | Auth | Request / Behavior | Responses | Rate Limit |
| :--- | :--- | :--- | :--- | :--- |
| `POST /auth/register` | Public | `{ email, password, display_name }`; Argon2id hash; sends verification email. | `201 Created`, `409 EMAIL_EXISTS` | 5/min/IP |
| `POST /auth/login` | Public | `{ email, password, totp_code? }`; returns `mfa_required` + short `mfa_ticket` if MFA enabled, else JWT + refresh token. | `200 OK`, `401 INVALID_CREDENTIALS`, `429` | 10/15m/IP+email |
| `POST /auth/mfa/verify` | `mfa_ticket` | `{ mfa_ticket, code }` (TOTP 6-digit or single-use recovery code). | `200 OK`, `401 INVALID_MFA` | 5/5m/ticket |
| `POST /auth/mfa/enroll` | User JWT | Generates encrypted TOTP seed + QR URI (`otpauth://`) + 10 recovery codes (returned once). | `200 OK` | 5/hr/user |
| `POST /auth/refresh` | Refresh Token | Rotates refresh token family; reuse of revoked token invalidates entire family (theft detection). | `200 OK`, `401 TOKEN_REUSE_DETECTED` | 30/min |
| `POST /auth/logout` | User JWT | Revokes current `user_sessions` row and blacklists JWT `jti` in Redis. | `204 No Content` | 30/min |

### 3.2 Device Registration (`/api/v1/devices`)
| Method & Path | Auth | Request / Behavior | Responses |
| :--- | :--- | :--- | :--- |
| `POST /devices/register` | Optional User JWT + Device PoP | `{ public_key_b64, device_name, os, os_version, arch, app_version }`. Server verifies PoP signature using `public_key_b64`, generates random 9-digit `public_device_id`, persists `devices` + `device_credentials`. | `201 Created { device_uuid, public_device_id }` |
| `GET /devices` | User JWT | Lists user's registered devices (cursor-paginated) with `last_seen_at`, `os`, `is_revoked`. | `200 OK` |
| `PATCH /devices/:deviceId` | User JWT (Owner) | Update `device_name` or `device_permissions` (`default_allow_control`, etc.). | `200 OK` |
| `POST /devices/:deviceId/rotate-key` | User JWT + Old PoP | Rotates Ed25519 public key (`old` marked `rotated`, new key `active`). | `200 OK` |
| `POST /devices/:deviceId/revoke` | User JWT (Owner/Admin) | Marks device & active credentials `revoked`, writes Redis revocation flag + pushes WSS `device.revoked`. | `200 OK` |

### 3.3 Device Status (`/api/v1/devices/:publicDeviceId/status`)
| Method & Path | Auth | Behavior | Responses |
| :--- | :--- | :--- | :--- |
| `GET /devices/:publicDeviceId/status` | User JWT or Device PoP | Returns `{ online: bool, accepts_incoming: bool }` **without** leaking IP address, user email, or OS version before approval. Rate-limited strictly to stop 9-digit ID enumeration (`15 lookups / min`). | `200 OK`, `404` (constant-time / indistinguishable for revoked/missing) |

### 3.4 Connection Requests (`/api/v1/sessions/request` & `/respond`)
| Method & Path | Auth | Behavior | Responses |
| :--- | :--- | :--- | :--- |
| `POST /sessions/request` | Device PoP (+ optional User JWT) | `{ target_public_device_id, requested_capabilities: { view, control, clipboard, file_transfer } }`. Validates target online, creates `connection_requests` (60s TTL), forwards via WSS to Host. | `202 Accepted { request_id, expires_at }`, `409 DEVICE_OFFLINE` |
| `POST /sessions/requests/:requestId/respond` | Host Device PoP | `{ decision: "approve" | "decline", granted_capabilities }`. On `approve`, creates `sessions` row and issues ephemeral 10-minute TURN credentials. | `200 OK { session_id, ice_servers }` |

### 3.5 Session Management (`/api/v1/sessions`)
| Method & Path | Auth | Behavior | Responses |
| :--- | :--- | :--- | :--- |
| `GET /sessions` | User JWT | Paginated connection history (incoming/outgoing, duration, `transport_mode`, peer alias). | `200 OK` |
| `GET /sessions/:sessionId` | User JWT (Participant) | Session detail + `session_events` timeline + `file_transfers` metadata. | `200 OK` |
| `POST /sessions/:sessionId/turn-credentials` | Participant Device PoP | Refreshes ephemeral Coturn HMAC-SHA1 credentials (`username = "<unix_exp>:<session_id>"`, `credential = base64(hmac_sha1(secret, username))`, `ttl = 600`) for active long sessions. | `200 OK` |
| `POST /sessions/:sessionId/terminate` | Participant Device PoP or Owner JWT | Ends session (`ended` or `force_terminated`), emits WSS `session.terminated` to both peers. | `200 OK` |

### 3.6 Address Book (`/api/v1/address-book`)
| Method & Path | Auth | Behavior |
| :--- | :--- | :--- |
| `GET /address-book` | User JWT | Lists saved devices with live Redis presence state (`online`/`offline`) merged. |
| `POST /address-book` | User JWT | `{ target_public_device_id, alias, notes, tags }`. |
| `PATCH /address-book/:entryId` | User JWT | Updates alias/notes/tags. |
| `DELETE /address-book/:entryId` | User JWT | Removes saved entry. |

### 3.7 File Transfer Metadata (`/api/v1/sessions/:sessionId/file-transfers`)
| Method & Path | Auth | Behavior |
| :--- | :--- | :--- |
| `POST /sessions/:sessionId/file-transfers` | Participant Device PoP | Logs P2P file transfer metadata (`file_name_sanitized`, `byte_size`, `sha256_digest`, `status`) for compliance/audit; **never** accepts file contents. |
| `PATCH /sessions/:sessionId/file-transfers/:transferId` | Participant Device PoP | Updates completion/rejection status. |

### 3.8 Account Management (`/api/v1/account`)
| Method & Path | Auth | Behavior |
| :--- | :--- | :--- |
| `GET /account/me` | User JWT | Profile, MFA status, active `user_sessions`, subscription summary. |
| `PATCH /account/me` | User JWT | Update display name; password change requires current password + revokes other sessions. |
| `GET /account/audit-logs` | User JWT | Read-only export of user's security audit events. |
| `DELETE /account/me` | User JWT + Password/MFA | Soft-deletes account, revokes all owned devices & sessions immediately. |

### 3.9 Subscription Management (`/api/v1/billing`)
| Method & Path | Auth | Behavior |
| :--- | :--- | :--- |
| `GET /billing/subscription` | User JWT | Current plan, seat count, status, period end. |
| `POST /billing/checkout-session` | User JWT | Creates Stripe Checkout URL for plan upgrade. |
| `POST /billing/portal-session` | User JWT | Creates Stripe Customer Portal URL. |
| `GET /billing/invoices` | User JWT | Lists `invoices` history. |
| `POST /billing/webhooks/stripe` | Stripe Signature | Verifies `Stripe-Signature` HMAC header with raw body; idempotently updates `subscriptions` & `invoices`. |

---

## 4. WebSocket Signaling Protocol (`wss://signal.remotex.io/v1/ws`)

### 4.1 Connection & Challenge-Response Handshake
1. Client connects to `wss://signal.remotex.io/v1/ws` with `X-Device-Id`.
2. Server sends `auth.challenge` containing a random 32-byte `nonce` (stored in Redis for 60s).
3. Client responds with `auth.verify` containing `Ed25519_Sign(nonce || timestamp)` and optional User JWT.
4. Server verifies key is active and not revoked, marks `presence:device:{id} = online` in Redis, and replies `auth.ok`.

### 4.2 Signaling Message Envelope & Catalog

```json
{
  "v": 1,
  "type": "signal.sdp.offer",
  "msg_id": "01J...",
  "ts": "2026-12-18T11:00:00Z",
  "session_id": "01J...",
  "payload": {}
}
```

| Direction | Event `type` | Payload Summary |
| :--- | :--- | :--- |
| C → S | `presence.heartbeat` | `{ active_session_count }` (every 15 s) |
| S → C | `session.request.incoming` | `{ request_id, requester_device_id, requester_public_id, requester_pubkey_fp, requester_name, requested_capabilities, expires_at }` |
| S → C | `session.approved` / `session.declined` | `{ session_id, host_pubkey_b64, ice_servers, granted_capabilities }` |
| C ↔ S ↔ C | `signal.sdp.offer` / `signal.sdp.answer` | `{ sdp, dtls_fingerprint_sha256, ed25519_sig, sig_nonce }` |
| C ↔ S ↔ C | `signal.ice.candidate` | `{ candidate, sdp_mid, sdp_mline_index }` |
| C ↔ S ↔ C | `session.terminate` | `{ reason }` (`user_disconnect`, `host_kill_switch`, `idle_timeout`, `error`) |
| S → C | `device.revoked` / `session.force_terminate` | `{ reason }` — client must drop active `PeerConnection` immediately. |

---

## Phase 5 & Phase 6 Control-Plane Endpoints (`/api/v1`)

- **Organizations & RBAC (`5.3`):** `POST/GET /organizations`, `GET/PATCH /organizations/:orgId`, `GET/POST /organizations/:orgId/invitations`, `POST /organizations/invitations/accept`, `PUT/DELETE /organizations/:orgId/members/:userId...`, `GET/POST /organizations/:orgId/teams`, `PUT/DELETE /organizations/teams/:teamId/members/:userId`, `GET /organizations/:orgId/activity`.
- **Enterprise Device Groups (`5.2`):** `GET /organizations/:orgId/devices`, `GET .../export`, `GET/POST /organizations/:orgId/devices/groups`, `PATCH/DELETE .../groups/:groupId`, `POST .../assign`, `POST .../bulk-revoke`, `POST .../bulk-policy`, `PATCH/DELETE .../devices/:deviceUuid`, `POST .../devices/:deviceUuid/disconnect`.
- **Opt-In Unattended Access (`5.1`):** `GET/PUT/DELETE /unattended-access/devices...`, `POST .../rotate-credential`, `GET/POST/DELETE .../trusted-devices...`, `POST .../authorize`, `POST /unattended-access/sessions/redeem`, `POST .../emergency-revoke`.
- **AI Diagnostics & Usage (`6.1`–`6.3`, `6.10`–`6.11`):** `GET /ai/status`, `POST/GET /ai/devices/:deviceUuid/health`, `POST /ai/troubleshoot`, `POST /ai/connection-diagnostics`, `GET /ai/usage`.
- **Developer Portal, OAuth 2.0 & Public API (`7.1`–`7.7`):** `POST/GET /developer/applications`, `POST /developer/applications/:appId/{rotate-secret,suspend}`, `GET /developer/applications/:appId/usage`, `POST /developer/oauth/authorize`, `POST /oauth/{token,revoke}`, `GET /public/openapi.json`, `GET/PATCH /public/devices...`, `GET /public/organizations/:orgId`, `GET/POST /public/sessions...`, `GET /public/diagnostics/devices/:deviceUuid/health`, `/public/webhooks...`, `POST /public/sandbox/simulate-event`.
- **Phase 8 HA, Health & Regional Relay (`8.2`–`8.4`):**
  - `GET /api/v1/health/live` — Liveness probe (`200 { status: "alive", region, instanceId, uptimeSeconds }`).
  - `GET /api/v1/health/ready` — Readiness/draining probe (`200` when ready; `503` when draining, Supabase unreachable, or no healthy TURN region). Includes Redis mode (`redis` vs `degraded_memory_fallback`) and `outageCount`.
  - `GET /api/v1/relay/regions` (`SupabaseAuthGuard`) — Lists 4-region TURN pool health, allocations, bandwidth, and URLs.
  - Response correlation headers on all routes: `X-Request-Id`, `X-RemoteX-Region`, `X-RemoteX-Instance`.
  - WebSocket `/v1/ws` graceful drain event: `server.draining` (`{ reconnectAfterMs, drainingInstanceId }`) followed by WS close code `1012` (`service_restart`).
