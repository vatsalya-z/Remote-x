# RemoteX — Phase 7 Developer Security Audit

**Date:** 2026-12-18  
**Verification Suite:** [`phase7-developer-platform.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/__tests__/phase7-developer-platform.spec.ts), [`sdk.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/packages/sdk/src/__tests__/sdk.spec.ts)

---

## 1. Verified Controls

| Area | Control & Tested Behaviour | Outcome |
|---|---|---|
| **One-time secret security** | `clientSecret` and webhook `signingSecret` returned once on creation/rotation; stored as `scryptSync` (`N=16384,r=8,p=1`) / SHA-256; omitted from listings and scrubbed by `AuditService.FORBIDDEN_KEYS`. | **PASS** |
| **PKCE & OAuth 2.0** | Rejects `grant_type=password` (`400`), `code_challenge_method=plain` (`400`), wrong verifier (`401`), unregistered `redirectUri` (`400`), and code replay (`400` + revokes `issuedFamilyId` tokens). | **PASS** |
| **Refresh rotation & reuse** | Single-use rotation issues new refresh token; replaying old token triggers `401 REFRESH_TOKEN_REUSE_DETECTED` and revokes entire `familyId`. | **PASS** |
| **Scope, tenant & app kill-switch** | Missing scope rejected `403 INSUFFICIENT_SCOPE`; Org B tokens get `403` on Org A records; app suspension & `POST /oauth/revoke` reject live tokens (`401`). | **PASS** |
| **Sandbox isolation** | Sandbox tokens access only `sbx-dev-*` records (`isSimulatedSandboxData: true`) and fail (`403 SANDBOX_ENVIRONMENT_ISOLATION`) on prod UUIDs/orgs/sessions; prod tokens fail on sandbox simulator. | **PASS** |
| **Webhook HMAC + Anti-SSRF / DNS-rebinding** | Blocks `http://`, embedded credentials, `localhost`, private/loopback/metadata IPv4/IPv6 & `::ffff:*`, and `redirect: 'error'`. DNS rebinding to `169.254.169.254` at delivery time blocked before HTTP transport call. `@remotex/sdk` verifies HMAC-SHA256 + 300s timestamp skew. | **PASS** |
| **Billing quotas** | Server-side per-minute rate limit, monthly quota, and free-tier `maxDeveloperApps: 1` verified until HMAC webhook upgrade. | **PASS** |
| **Dependency & secret scan** | `pnpm audit --prod`: `0 critical | 0 high | 4 moderate`; secret scan found `0` exposed secrets. | **PASS** |

## 2. Open Security Risks (Non-Production Gaps)

1. App/token/webhook records currently reside in memory alongside best-effort Supabase inserts until `0005` is applied and persistent PostgreSQL repositories are implemented.
2. Live external TLS webhook endpoints were tested via loopback + injectable transport/DNS test doubles rather than internet-facing third-party SaaS servers.
