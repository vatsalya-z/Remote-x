# RemoteX — Phase 7 OAuth 2.0 Threat Model (`PHASE_7_OAUTH_SECURITY.md`)

| Threat | Mitigation Implemented & Tested |
|---|---|
| **Authorization code interception** | `codeChallengeMethod=S256` mandatory (`PKCE_S256_REQUIRED`); wrong verifier returns `401 INVALID_PKCE_VERIFIER`. |
| **Authorization code replay** | Atomic `usedAt` consumption; second exchange fails `400 AUTHORIZATION_CODE_REPLAYED` and revokes `issuedFamilyId`. |
| **Redirect URI manipulation / open redirect** | Exact string match against registered `redirectUris`; production apps forbid `http://` and localhost; fragments/credentials rejected. |
| **Refresh token theft / replay** | Single-use rotation + `familyId` tracking; reuse immediately revokes all access/refresh tokens in the family (`REFRESH_TOKEN_REUSE_DETECTED`). |
| **Client secret exposure** | Returned once at creation/rotation, hashed with `scryptSync` (`N=16384, r=8, p=1`), scrubbed from logs (`AuditService.FORBIDDEN_KEYS`). |
| **Compromised app** | App suspension revokes every active token across `tokensById` immediately (`APPLICATION_INACTIVE`). |
| **Scope & tenant escalation** | Token scopes must be subset of `allowedScopes`; Public API checks `requiredScope`, `organizationId`, and `environment`. |
