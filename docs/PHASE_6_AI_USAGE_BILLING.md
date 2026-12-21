# RemoteX — Phase 6 AI Usage Limits & Billing Controls (`6.11`)

**Status:** Server-side quota, budget tracking, and RBAC-scoped usage endpoint (`GET /api/v1/ai/usage`) implemented and tested in [`AiUsageService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/ai/ai-usage.service.ts).

---

## 1. Server-Side Controls

1. **Client-reported counts rejected:** Global `ValidationPipe` (`forbidNonWhitelisted: true`) rejects spoofed `promptTokens`, `completionTokens`, or cost fields in client request bodies.
2. **Per-user & per-organization quotas:** Monthly request counts are enforced server-side against `AI_USER_MONTHLY_REQUEST_LIMIT` (default `50`) and `AI_ORG_MONTHLY_REQUEST_LIMIT` (default `250`). Exceeding either falls back deterministically with `aiStatus: 'quota_exceeded'` and `denied_limit` audit recording.
3. **Budget cap:** Organization `security_policy.manage` (Owner) can set `aiMonthlyBudgetMicroUsd` (`PATCH /api/v1/organizations/:orgId`). When `estimatedCostMicroUsd >= budget`, further AI provider invocations are blocked until the next UTC calendar month.
4. **Honest cost estimation:** `estimateCostMicroUsd` computes integer micro-USD strictly when both `AI_INPUT_COST_PER_1M_MICRO_USD` and `AI_OUTPUT_COST_PER_1M_MICRO_USD` are set by the server operator; otherwise it stores `null` (`costRatesConfigured: false`) without fabricating rates.
5. **RBAC access:** `GET /api/v1/ai/usage?organizationId=...` requires `activity.view` or `billing.manage`.
