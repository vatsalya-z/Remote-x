# RemoteX — Customer Dashboard (`apps/dashboard`)

- **App Root:** [apps/dashboard](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/dashboard/package.json) (`@remotex/dashboard`, Next.js 14.2.25 + Tailwind CSS)
- **Supabase Browser Client Preserved:** [supabase.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/dashboard/src/lib/supabase.ts) & [supabase.spec.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/dashboard/src/__tests__/supabase.spec.ts) (2/2 tests passing).

## Routes & Security Controls
- Pages: `/` (Overview), `/devices`, `/sessions`, `/address-book`, `/billing`, `/account`, `/security`.
- Communicates with NestJS control plane via Bearer JWT (`src/lib/api.ts`) and browser-safe `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` only; service-role keys are rejected if supplied.
