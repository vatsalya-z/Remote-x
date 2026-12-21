# RemoteX — Phase 7 Public API Reference (`/api/v1`)

Machine-readable schema served at `GET /api/v1/public/openapi.json`.

| Method | Path | Scope / Auth | Notes |
|---|---|---|---|
| `POST` | `/api/v1/oauth/token` | Client / PKCE / Refresh | Supports `authorization_code` (PKCE S256), `client_credentials`, `refresh_token`. Rejects `password` (ROPC). |
| `POST` | `/api/v1/oauth/revoke` | Token | Revokes access/refresh token family immediately. |
| `GET` | `/api/v1/public/openapi.json` | Public | OpenAPI `3.1.0` document. |
| `GET` | `/api/v1/public/devices` | `devices:read` | Paginated (`limit`, `offset`, `os`). Sandbox tokens see only `sbx-dev-*` fixtures. |
| `GET` | `/api/v1/public/devices/:deviceUuid` | `devices:read` | Single authorized device metadata. |
| `PATCH` | `/api/v1/public/devices/:deviceUuid` | `devices:write` | Rename authorized device (`deviceName`). |
| `GET` | `/api/v1/public/organizations/:orgId` | `organizations:read` | Organization metadata, members, and teams (production only). |
| `GET` | `/api/v1/public/sessions` | `sessions:read` | Paginated permitted session metadata (`0` in sandbox). |
| `GET` | `/api/v1/public/sessions/:sessionId` | `sessions:read` | Permitted session metadata. |
| `POST` | `/api/v1/public/sessions/:sessionId/terminate` | `sessions:write` | Idempotent session termination (`Idempotency-Key`). |
| `GET` | `/api/v1/public/diagnostics/devices/:deviceUuid/health` | `diagnostics:read` | Latest stored device health snapshot report (Phase 6.1). |
| `POST` | `/api/v1/public/webhooks` | `webhooks:manage` | Idempotent HTTPS webhook creation (`Idempotency-Key`). |
| `GET` | `/api/v1/public/webhooks` | `webhooks:manage` | List app webhooks (omits signing secrets). |
| `PATCH` | `/api/v1/public/webhooks/:webhookId` | `webhooks:manage` | Update URL/events/status. |
| `DELETE` | `/api/v1/public/webhooks/:webhookId` | `webhooks:manage` | Delete webhook endpoint. |
| `GET` | `/api/v1/public/webhooks/:webhookId/deliveries` | `webhooks:manage` | Delivery history & attempt errors. |
| `POST` | `/api/v1/public/webhooks/:webhookId/deliveries/:deliveryId/retry` | `webhooks:manage` | Manual delivery retry. |
| `POST` | `/api/v1/public/sandbox/simulate-event` | `webhooks:manage` (sandbox) | Fires labeled synthetic event to sandbox webhooks only. |
