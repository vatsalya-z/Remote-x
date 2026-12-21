# RemoteX — Phase 7 Webhook Architecture (`PHASE_7_WEBHOOK_ARCHITECTURE.md`)

1. **Creation (`POST /api/v1/public/webhooks`):** Enforces `webhooks:manage`, checks `BillingService` `maxWebhooks`, validates URL + DNS resolution (`validateWebhookTargetUrl`), generates `rx_whsec_*` signing secret (returned once; SHA-256 stored in `webhook_endpoints`).
2. **Delivery (`dispatchEvent` / `retryDelivery`):** Serializes envelope `{ id, event, environment, timestamp, data }`, signs `${ts}.${deliveryId}.${rawBody}`, re-resolves DNS to prevent DNS rebinding, sends `POST` with `redirect: 'error'` and `5000 ms` `AbortSignal.timeout`.
3. **Resilience:** Exponential backoff (`30s * 2^(attempt-1)` capped at 1 hour); transitions webhook to `disabled_failing` at `MAX_CONSECUTIVE_FAILURES = 5`; manual retry resets failures upon 2xx.
