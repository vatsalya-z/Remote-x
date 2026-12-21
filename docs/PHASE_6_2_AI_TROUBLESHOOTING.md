# RemoteX — Phase 6.2: AI Troubleshooting Assistant

**Status:** Consent-gated backend troubleshooting endpoint (`POST /api/v1/ai/troubleshoot`) and desktop assistant panel ([`DiagnosticsScreen.tsx`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src/features/diagnostics/DiagnosticsScreen.tsx)) are implemented and tested. Rule-based ranked causes with RemoteX knowledge references always run; natural-language LLM explanations remain inactive (`provider_not_configured`) until an operator configures a backend AI provider. Customer dashboard UI and curated KB article pages (`6.5`) are pending.

---

## 1. Security & Honesty Controls

1. **Explicit diagnostic consent:** Requests supplying `deviceUuid` or `telemetry` must set `consentToInspectDiagnostics: true` (`400 DIAGNOSTIC_CONSENT_REQUIRED` otherwise).
2. **Tenant & device RBAC:** Inspecting `deviceUuid` checks ownership or `devices.view` organization permission (plus org MFA policy).
3. **Privacy scrubbing & prompt-injection defense:** User questions pass through `redactSensitiveText` (stripping JWTs, `sb_secret_` / `sk-` keys, PEMs, emails, IPs, and user home paths) and `containsPromptInjectionAttempt` (audit-tagged via `ai.prompt_injection_flagged`) before wrapping inside `<untrusted_diagnostic_data>`.
4. **No premature resolution claims:** Responses include `resolutionPrompt` instructing the operator/user to verify fixes empirically; RemoteX never marks an issue resolved automatically.
5. **Honest Phase 2 status:** Questions about screen capture, remote input, clipboard, or file transfer cite `KB-PLAT-MACOS-TCC`, `KB-PLAT-LINUX-WAYLAND`, or `KB-PHASE2-MEDIA-PENDING` so unsupported features are never misrepresented.
