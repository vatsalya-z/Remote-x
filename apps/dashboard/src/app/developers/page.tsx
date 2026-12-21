export default function DevelopersPortalPage() {
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-slate-900">Developer Platform &amp; Public API</h1>
        <p className="text-sm text-slate-600">
          Manage OAuth 2.0 applications, scoped API credentials, HMAC-signed HTTPS webhooks, and
          isolated sandbox testing via <code className="rounded bg-slate-200 px-1">/api/v1</code>.
        </p>
      </header>

      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <strong>Security &amp; Integration Boundary:</strong> Client secrets and webhook signing
        secrets are returned once at creation and stored strictly hashed server-side. Public OAuth
        tokens cannot invoke remote keyboard/mouse input, shell commands, or bypass host session
        approval. Third-party SaaS connectors (Slack, Jira, Zendesk, Entra ID) remain unverified
        until external test tenants are provisioned.
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">OAuth 2.0 Flows</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li>Authorization Code + PKCE (S256 required) via /api/v1/developer/oauth/authorize</li>
            <li>Client Credentials via POST /api/v1/oauth/token</li>
            <li>Automatic Refresh Token Rotation with family-wide reuse revocation</li>
            <li>Token revocation via POST /api/v1/oauth/revoke</li>
          </ul>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-semibold text-slate-900">Public API &amp; SDK</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li>OpenAPI 3.1 Schema: GET /api/v1/public/openapi.json</li>
            <li>
              Official SDK: <code className="rounded bg-slate-100 px-1">@remotex/sdk</code>{' '}
              (TypeScript &amp; Node.js)
            </li>
            <li>Strict sandbox isolation (rx_cid_sbx_*) vs production (rx_cid_prd_*)</li>
            <li>HMAC-SHA256 webhooks with DNS-rebinding &amp; SSRF IP validation</li>
          </ul>
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-semibold text-slate-900">Quick Start (@remotex/sdk)</h2>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">{`import { RemoteXClient, verifyWebhookSignature } from '@remotex/sdk';

const client = new RemoteXClient({
  baseUrl: process.env.REMOTEX_API_BASE_URL!,
  clientCredentials: {
    clientId: process.env.REMOTEX_CLIENT_ID!,
    clientSecret: process.env.REMOTEX_CLIENT_SECRET!,
    scopes: ['devices:read'],
  },
});

const devices = await client.listDevices({ limit: 25 });`}</pre>
      </section>
    </div>
  );
}
