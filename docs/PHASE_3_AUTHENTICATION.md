# RemoteX Phase 3 — Supabase Authentication (`Sub-Phase 3.1`)

- **Backend Module:** [auth.module.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/auth/auth.module.ts), [auth.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/auth/auth.service.ts), [auth.controller.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/auth/auth.controller.ts), [auth.guard.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/auth/auth.guard.ts)
- **Database Migration:** [0002_phase3_supabase_auth_alignment.sql](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0002_phase3_supabase_auth_alignment.sql)
- **Desktop Screen:** [AccountScreen.tsx](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src/features/account/AccountScreen.tsx)

## Implemented Flows
1. `POST /api/v1/auth/register`: Registers account via Supabase Auth (`signUp`), indicates `requiresEmailVerification` until confirmed, and syncs profile metadata without storing plaintext passwords or dummy credentials.
2. `POST /api/v1/auth/login` & `POST /api/v1/auth/refresh`: Authenticates via `signInWithPassword` and refreshes tokens via `refreshSession`.
3. `POST /api/v1/auth/logout`: Protected endpoint revoking session via user-scoped Supabase client and recording audit log.
4. `POST /api/v1/auth/password-reset`: Triggers `resetPasswordForEmail`.
5. `POST /api/v1/auth/mfa/enroll` & `POST /api/v1/auth/mfa/verify`: Uses native Supabase Auth TOTP (`mfa.enroll` + `challenge` + `verify`).
6. `GET /api/v1/account/me`, `PATCH /api/v1/account/me`, `GET /api/v1/account/audit-logs`: Strictly authenticates Bearer tokens server-side (`getUser(token)`); frontend-supplied user IDs are never trusted.

## Rate Limiting & Controls
- Register (`5/min`), Login (`10/15m`), Password Reset (`5/5m`), Refresh (`30/min`), MFA Enroll (`5/hr`), MFA Verify (`10/5m`) via `RateLimiterService`.
- Service-role keys stay exclusively in `apps/api` and are never embedded in `apps/desktop`.

## Known Limitations
- Desktop password-auth integration was verified against mocked Supabase Auth clients in automated tests; live Supabase Cloud interactive signup/email-verification QA depends on live project SMTP settings and manual user credentials.
