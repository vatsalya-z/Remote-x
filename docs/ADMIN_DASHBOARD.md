# RemoteX — Internal Admin Dashboard (`apps/admin`)

- **Frontend:** [apps/admin](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/admin/package.json) (`@remotex/admin`, Next.js 14.2.25)
- **Backend Module:** [admin.guard.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/admin/admin.guard.ts), [admin.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/admin/admin.service.ts), [admin.controller.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/admin/admin.controller.ts)

## Security Architecture
- **Network Restriction**: `infrastructure/nginx/remotex.conf` restricts `admin.remotex.io` to VPN/operator CIDRs (`allow 10.8.0.0/24; deny all;`).
- **Server-Side MFA + Allowlist (`AdminGuard`)**: Every `/api/v1/admin/*` route enforces `SupabaseAuthGuard` + verified email membership in `ADMIN_USER_EMAILS` + `user.mfaEnabled === true` (`ADMIN_MFA_REQUIRED`). Zero browser service-role keys.
- **Confirmed Mutations & Audit Trails**: Device revocation requires confirmation and writes append-only entries to `audit_logs`.
