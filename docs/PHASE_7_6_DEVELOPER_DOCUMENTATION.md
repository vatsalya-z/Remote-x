# RemoteX — Phase 7.6: Developer Documentation

Consolidated developer onboarding guide matching implemented `/api/v1` endpoints:

1. **Create an application:** Sign into Supabase Auth and call `POST /api/v1/developer/applications` (`sandbox` permits loopback `http://127.0.0.1` redirects; `production` requires HTTPS non-localhost redirect URIs). Record `clientSecret` immediately—only `secretPrefix` is readable afterward.
2. **Authenticate:** Use `createPkcePair()` + `POST /api/v1/developer/oauth/authorize` + `RemoteXClient.exchangeAuthorizationCode()` for user-delegated PKCE apps, or configure `clientCredentials` on `RemoteXClient` for backend jobs. Never use `grantType=password`.
3. **Inspect OpenAPI & Scopes:** Fetch `GET /api/v1/public/openapi.json` for exact route schemas and supported scopes (`devices:read`, `devices:write`, `organizations:read`, `sessions:read`, `sessions:write`, `diagnostics:read`, `webhooks:manage`).
4. **Test Safely in Sandbox:** See [`PHASE_7_7_SANDBOX_ENVIRONMENT.md`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/PHASE_7_7_SANDBOX_ENVIRONMENT.md).
5. **Handle Errors & Limits:** Every API error returns HTTP status, structured `{ code, message }`, and `X-Request-Id`. Enforce `Idempotency-Key` headers on `POST /public/webhooks` and `POST /public/sessions/:id/terminate`.
