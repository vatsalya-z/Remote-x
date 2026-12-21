# RemoteX — Phase 7.3: OAuth 2.0 Flows & Authorization Rules

**Implemented Flows (`apps/api/src/modules/developer-platform/developer-apps.service.ts`):**
1. **Authorization Code + PKCE (`S256` mandatory):** 60-second single-use codes bound to exact registered `redirectUri`, user, org, scopes, and SHA-256 `codeChallenge`. Replaying a code revokes its minted token family.
2. **Client Credentials:** Server-to-server integration verifying `scryptSync` + `timingSafeEqual` over `clientSecret`, issuing 15-minute access tokens (zero refresh tokens).
3. **Refresh Token Rotation & Reuse Detection:** Every `refresh_token` exchange invalidates the used refresh token and issues a fresh pair in the same `familyId`; presenting a previously used refresh token revokes the entire `familyId` (`401 REFRESH_TOKEN_REUSE_DETECTED`).
4. **Revocation & Suspension:** `POST /api/v1/oauth/revoke` and `POST /api/v1/developer/applications/:appId/suspend` revoke active tokens immediately.
5. **Prohibited Flows:** Resource Owner Password Credentials (`grant_type=password`) returns `400 UNSUPPORTED_GRANT_TYPE`.
