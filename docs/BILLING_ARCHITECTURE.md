# RemoteX — Billing & Subscription Architecture (`Razorpay` + `Stripe`)

- **Backend Module:** [billing.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/billing/billing.service.ts), [billing.controller.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/billing/billing.controller.ts), [billing.types.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/billing/billing.types.ts)

## Multi-Provider Design & Plan Catalogue
- **Providers Evaluated & Supported**:
  - **Razorpay (`INR`)**: Configured for Indian billing. Verified via `X-Razorpay-Signature` HMAC-SHA256 hex digest with timing-safe comparison.
  - **Stripe (`USD`)**: Configured for eligible international markets. Verified via `Stripe-Signature` (`t=<ts>,v1=<hex>`) HMAC-SHA256 over `${t}.${rawBody}` using NestJS `rawBody: true`.
- **Plans (`GET /api/v1/billing/plans`)**: `free` (2 devices), `pro` (10 devices, multi-monitor, file transfer, priority relay), `business` (50 devices). Prices live in backend configuration, never hardcoded in frontend apps.

## Entitlement & Webhook Security
- `POST /api/v1/billing/checkout-session` returns checkout metadata (`entitlementsActivated: false`).
- Paid entitlements activate **exclusively** inside `processWebhook` after cryptographic signature verification, with duplicate `eventId` idempotency preventing double activation or duplicate invoice creation. Zero raw card details touch RemoteX servers.
