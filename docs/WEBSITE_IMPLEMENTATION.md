# RemoteX — Marketing Website (`apps/web`)

- **App Root:** [apps/web](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/web/package.json) (`@remotex/web`, Next.js 14.2.25 + Tailwind CSS, light theme default)

## Implemented Routes & SEO
All 11 App Router routes verified building statically via `next build`:
- `/` (Hero, Architecture showcase, 3-OS compatibility, Security highlights, Use cases, Pricing preview, FAQ, JSON-LD `SoftwareApplication`), `/features`, `/how-it-works`, `/security`, `/pricing` (fetches live `/api/v1/billing/plans` with honest fallback), `/download`, `/docs`, `/contact`, `/privacy`, `/terms`, `/blog`.
- Technical SEO: [sitemap.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/web/src/app/sitemap.ts), [robots.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/web/src/app/robots.ts), canonical URLs, and Open Graph metadata in [layout.tsx](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/web/src/app/layout.tsx).
- Zero fabricated security certifications, fake logos, testimonials, or uptime claims.
