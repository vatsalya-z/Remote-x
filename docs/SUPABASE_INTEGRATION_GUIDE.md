# RemoteX — Supabase Integration Guide

**Preserved Project:** RemoteX Managed PostgreSQL 17 + Supabase SDK  
**Migration:** [0001_initial_schema.sql](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0001_initial_schema.sql) (18 tables in `public`, all with RLS enabled)

---

## 1. Architecture & Key Separation

| Surface | Package / File | Key Used | RLS Behavior |
| :--- | :--- | :--- | :--- |
| **NestJS Admin Client** | `apps/api/src/modules/supabase/supabase.service.ts` (`getAdminClient()`) | `SUPABASE_SECRET_KEY` (server-only `.env`) | Bypasses RLS for trusted backend workflows after explicit authorization checks. |
| **NestJS Public Client** | `apps/api/src/modules/supabase/supabase.service.ts` (`getPublicClient()`) | `SUPABASE_PUBLISHABLE_KEY` | Enforces RLS (`anon` role). |
| **NestJS User-Scoped Client** | `apps/api/src/modules/supabase/supabase.service.ts` (`createUserScopedClient(jwt)`) | `SUPABASE_PUBLISHABLE_KEY` + `Authorization: Bearer <jwt>` | Enforces RLS (`authenticated` role). |
| **Dashboard Browser Client** | `apps/dashboard/src/lib/supabase.ts` (`createSupabaseBrowserClient()`) | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Enforces RLS; explicitly throws if a `sb_secret_` key is passed. |
| **Desktop App (`apps/desktop`)** | None | None | Desktop communicates with NestJS `/api/v1`—never holds `SUPABASE_SECRET_KEY`. |

## 2. Security Rules
1. Never commit `.env` or `.env.local` files or print credentials in logs (`RedactedLogger` strips `sb_secret_*` and `sb_publishable_*`).
2. Rotate any secret key immediately if shared outside secure secret managers (`Project Settings → API Keys`).
3. Never disable Row-Level Security (`RLS`) to debug queries; all 18 `public` tables have RLS enabled, with 13 backend-only tables locked to server-side access by default.
4. Never run destructive migrations (`DROP TABLE`, `TRUNCATE`, or `db reset`) on the live project.

## 3. Verification
```bash
pnpm verify:supabase
```
Checks Auth `/auth/v1/settings` with `SUPABASE_PUBLISHABLE_KEY` and queries `public.devices` / `public.audit_logs` via `SUPABASE_SECRET_KEY` without printing any key values.
