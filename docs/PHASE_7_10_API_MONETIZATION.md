# RemoteX — Phase 7.10: API Usage & Monetization

**Status:** Plan entitlements, per-minute rate limits, and monthly quota enforcement implemented in [`BillingService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/billing/billing.service.ts) and [`DeveloperAppsService`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/developer-platform/developer-apps.service.ts). Dedicated `enterprise` API pricing tiers are **not invented**; existing Free/Pro/Business plan prices remain unchanged.

| Plan | `maxDeveloperApps` | `maxWebhooks` | `publicApiRequestsPerMinute` | `publicApiMonthlyRequests` |
|---|---|---|---|---|
| `free` | `1` | `1` | `30` | `1,000` |
| `pro` | `3` | `5` | `120` | `25,000` |
| `business` | `10` | `25` | `600` | `250,000` |

Entitlements revert cleanly to `free` if subscription status is not `active` or `trialing`, and paid upgrades activate solely through verified Razorpay/Stripe HMAC webhooks.
