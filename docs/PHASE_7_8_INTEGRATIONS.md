# RemoteX — Phase 7.8: Third-Party Integrations Architecture

No live third-party SaaS credentials or test tenants exist in this environment. Rather than shipping fake adapters, RemoteX defines strict server-side integration boundaries for future adapter modules:

| Category | Target Providers | Scopes Required | Exchanged Data |
|---|---|---|---|
| **Communication** | Slack, Microsoft Teams, SMTP/Email | `webhooks:manage` | Sanitized session/device/diagnostic summaries (never screen/clipboard/keys). |
| **ITSM** | Jira Service Management, Zendesk, Freshservice | `devices:read`, `diagnostics:read`, `sessions:read` | Device metadata, session metadata, approved health score. |
| **Identity** | Microsoft Entra ID, Google Workspace | SAML 2.0 / OIDC (Phase 5.4 gated) | Verified enterprise identity assertions & org group claims. |
| **Automation** | n8n, Zapier, Make | OAuth PKCE + HMAC Webhooks | Signed event webhooks + scoped REST callbacks. |

Credentials must be encrypted server-side and isolated from Tauri desktop bundles (`PHASE_7_INTEGRATIONS.md`).
