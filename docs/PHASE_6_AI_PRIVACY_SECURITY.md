# RemoteX — Phase 6 AI Privacy & Security Specification (`6.10`)

**Status:** Backend privacy pipeline implemented and tested ([`ai-privacy.util.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/ai/ai-privacy.util.ts), [`phase6-ai-diagnostics-security.spec.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/__tests__/phase6-ai-diagnostics-security.spec.ts)).

---

## 1. Exact Data Permitted to Reach an AI Provider

When an organization has `aiEnabled: true`, the server-side provider is configured, and the user granted `consentToInspectDiagnostics: true`, **only** the following sanitized objects leave the API toward the configured provider:
1. For `device_health`: computed `DeviceHealthReport` (`overallScore`, `overallStatus`, domain conditions, non-PII numeric measurements, warning codes, `knowledgeRef` tags).
2. For `troubleshooting`: `redactedQuestion`, OS kind (`windows`/`macos`/`linux`), `deviceStatus` (`isRevoked`, `presenceState`), redacted `DeviceHealthReport`, and deterministic `knowledgeRef` matches.
3. For `connection_diagnostics`: `ConnectionDiagnosticsReport` (ICE/RTT/loss/jitter/encode/decode metrics and pattern IDs; no IP addresses).

**Explicitly blocked & rejected (`400 FORBIDDEN_SENSITIVE_DIAGNOSTIC_FIELD`):** `password`, `passphrase`, `secret`, `token`, `accessToken`, `refreshToken`, `privateKey`, `clipboard`, `keystrokes`, `screenFrame`, `screenRecording`, `fileContent`, `fileBytes`, `rawSdp`.

## 2. Scrubbing, Prompt-Injection & Output Safety

- `redactSensitiveText` strips PEM blocks, JWTs (`eyJ...`), `sb_secret_` / `sb_publishable_` / `sk-` / `AIza` keys, email addresses, IPv4/IPv6 literals, and `/Users/<user>`, `/home/<user>`, `C:\Users\<user>` paths.
- User/device context is serialized exclusively inside `<untrusted_diagnostic_data>...</untrusted_diagnostic_data>` tags; suspicion patterns (`containsPromptInjectionAttempt`) emit an `ai.prompt_injection_flagged` audit event without halting safe deterministic diagnostics.
- `validateAiStructuredOutput` rejects malformed provider JSON and blocks dangerous suggestions (`rm -rf`, `curl | sh`, `powershell -enc`, `reg add`, disabling firewall/Defender, enabling unattended access, bypassing OS permissions), falling back safely to deterministic rule causes (`aiStatus: 'provider_error'`).
- AI provider responses have **zero tool-calling privileges** and cannot mutate sessions, unattended settings, RBAC roles, or OS permissions.
- Organizations can disable AI calls entirely via `PATCH /api/v1/organizations/:orgId { "aiEnabled": false }` (`security_policy.manage` permission).
