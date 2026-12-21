# RemoteX — Phase 7.2: Versioned Public REST API Architecture

**Status:** Versioned REST endpoints under `/api/v1/public/*` and OpenAPI `3.1.0` schema (`GET /api/v1/public/openapi.json`) implemented and tested in [`public-api.controller.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/developer-platform/public-api.controller.ts). Support-ticket creation awaits Phase 5.5 + Phase 2.

## Governance & Protocol Separation

- Isolated from internal NestJS `/api/v1/admin/*` routes and the `/v1/ws` desktop WebRTC signaling gateway.
- Never exposes remote keyboard injection, mouse control, file-system browsing, or shell execution.
- Attaches `X-Request-Id` on every response, validates inputs via `ValidationPipe`, enforces OAuth scopes + tenant/org boundaries + environment (`sandbox` vs `production`), supports `limit`/`offset` pagination, enforces `Idempotency-Key` replay caching on `POST` mutations, and rate-limits via `BillingService` plan entitlements.
