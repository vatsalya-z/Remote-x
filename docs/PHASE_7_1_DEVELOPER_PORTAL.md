# RemoteX — Phase 7.1: Developer Portal

**Status:** Control-plane endpoints ([`developer-portal.controller.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/developer-platform/developer-portal.controller.ts)) and [`apps/dashboard/src/app/developers/page.tsx`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/dashboard/src/app/developers/page.tsx) overview are implemented. Interactive web CRUD forms, standalone `developers.remotex.io` routing, and database repository hydration (`0005`) remain pending.

## Capabilities Implemented (`/api/v1/developer`)

| Endpoint | Purpose | Security Rule |
|---|---|---|
| `POST /applications` | Register `sandbox` or `production` app | Checks `maxDeveloperApps` plan quota, enforces `org.manage`/`roles.manage` for org apps, returns `clientSecret` once (`scrypt` hashed in backend). |
| `GET /applications` | List owned or org-visible apps | Exposes `secretPrefix` only; never returns plaintext secret or `clientSecretHash`. |
| `POST /applications/:appId/rotate-secret` | Rotate client secret | Returns replacement secret once and records audit event. |
| `POST /applications/:appId/suspend` | Suspend or revoke application | Immediately marks all issued access/refresh tokens revoked. |
| `GET /applications/:appId/usage` | View monthly request counts & limits | Scoped to app owner or org `devices.view`. |
| `POST /oauth/authorize` | Mint 60s PKCE authorization code | Requires `codeChallengeMethod=S256` and exact registered `redirectUri`. |
