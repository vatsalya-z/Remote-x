# RemoteX — Phase 7.9: Integration Marketplace Design

**Status:** Architecture specified; marketplace catalog UI, publisher onboarding, and security review workflows remain **Deferred / Not Implemented** until Phase 7.8 adapters and verified partner integrations exist.

- **Security baseline:** No arbitrary third-party plugins execute inside the Tauri/Rust desktop runtime; integrations must run exclusively via server-side OAuth 2.0 scopes and HMAC-signed HTTPS webhooks.
- **Publisher governance:** Planned controls require publisher KYC/verification, minimal declared `PUBLIC_API_SCOPES`, automated SSRF/secret review, version pinning, and instant kill-switch suspension (`DeveloperAppsService.setApplicationStatus`).
