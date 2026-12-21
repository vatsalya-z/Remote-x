# RemoteX — Phase 6 AI Architecture & Provider Evaluation

**Date:** 2026-12-18  
**Architecture Principle:** Keep AI isolated inside the NestJS backend behind [`AiProviderAdapter`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/ai/ai-provider.adapter.ts), make deterministic rule engines authoritative, and never expose provider keys to Tauri or Next.js browser bundles.

---

## 1. AI Provider Evaluation Matrix

| Criteria | OpenAI API | Anthropic Claude API | Google Gemini Developer / Vertex AI | Self-Hosted OpenAI-Compatible (vLLM / Ollama on VPS) |
|---|---|---|---|---|
| **API Reliability & SDK** | Mature REST + JSON schema mode | Mature REST + tool/JSON output | High availability; Vertex offers regional VPC/data residency | Depends on self-managed GPU VPS sizing |
| **Data Handling & Retention** | Zero-data-retention / non-training enterprise API tiers | Zero-retention API defaults / enterprise agreements | Vertex AI enterprise zero-training / regional pin | Full data control inside customer/RemoteX infrastructure |
| **Structured Output** | Native `response_format` JSON | Strong structured tool/JSON output | Schema-constrained JSON output | Varies by model quantization/server |
| **Latency & Cost** | Fast mini/nano tiers; low cost per 1M tokens | Fast Haiku/Sonnet tiers | Fast Flash tiers; low cost | Higher infra fixed cost unless amortized |
| **Decision for Phase 6** | **Supported via `openai_compatible` adapter** | **Add future adapter behind `AI_PROVIDER_ADAPTER` if selected** | **Supported via Gemini OpenAI-compatible endpoint or future native adapter** | **Supported via `openai_compatible` (`AI_PROVIDER_BASE_URL`)** |

**Current Runtime Selection:** `AI_PROVIDER=disabled` by default until an operator supplies a server-side provider endpoint, verified API key, and signed data-processing/retention terms.

---

## 2. Implemented Backend Components (`apps/api/src/modules/ai/`)

- **`AiProviderAdapter` (`EnvConfiguredAiProviderAdapter`)**: Supports `disabled` and `openai_compatible` (`https://` enforced in [`env.validation.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/config/env.validation.ts)) with `AbortSignal.timeout(AI_REQUEST_TIMEOUT_MS)`.
- **`ai-privacy.util.ts`**: Key denylist, PII/secret redaction, prompt-injection tagging, strict output JSON & unsafe-command validation.
- **`diagnostics-engine.ts`**: Deterministic scoring for Device Health (`6.1`), Troubleshooting (`6.2`), and Connection Diagnostics (`6.3`).
- **`AiUsageService`**: Server-side monthly per-user / per-org request & micro-USD cost tracking (`AI_USER_MONTHLY_REQUEST_LIMIT`, `AI_ORG_MONTHLY_REQUEST_LIMIT`, org `aiMonthlyBudgetMicroUsd`).

## 3. Gated / Unimplemented AI Components

The following remain halted per [`PHASE_6_ENTRY_READINESS_AUDIT.md`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/docs/PHASE_6_ENTRY_READINESS_AUDIT.md):
- `6.4` AI Support Agent & `6.7` Session Summaries (blocked on Phase 5.5 support tickets & session notes).
- `6.5` Semantic Knowledge Base (requires authored KB corpus & provider embeddings).
- `6.6` Approval-Based Automation Engine (blocked on Phase 5.6 native host service operations).
- `6.8` Predictive Monitoring & `6.9` Organization Insights (blocked on persisted multi-snapshot telemetry & production DB application of migration `0004`).
