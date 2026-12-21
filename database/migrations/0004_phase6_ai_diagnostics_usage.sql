-- RemoteX Phase 6 — AI Diagnostics, Health Snapshots & Server-Side Usage/Cost Ledger.
-- STRICTLY ADDITIVE: preserves existing tables, data, and RLS guarantees.
-- NOT YET APPLIED to the live Supabase project. Apply only after operator review.

-- ---------------------------------------------------------------------------
-- 1. Organization AI policy controls (opt-out / budget limits enforced server-side)
-- ---------------------------------------------------------------------------
ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS ai_enabled BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS ai_monthly_request_limit INTEGER NOT NULL DEFAULT 200
    CHECK (ai_monthly_request_limit >= 0);

ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS ai_monthly_budget_micro_usd BIGINT
    CHECK (ai_monthly_budget_micro_usd IS NULL OR ai_monthly_budget_micro_usd >= 0);

-- ---------------------------------------------------------------------------
-- 2. Privacy-minimised device health snapshots (no secrets, screen, keystrokes, or paths)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS device_health_snapshots (
    id                  UUID PRIMARY KEY,
    device_id           UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    organization_id     UUID REFERENCES organizations(id) ON DELETE SET NULL,
    reported_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    overall_score       SMALLINT CHECK (overall_score IS NULL OR overall_score BETWEEN 0 AND 100),
    overall_status      TEXT NOT NULL
                        CHECK (overall_status IN ('healthy', 'degraded', 'critical', 'insufficient_data')),
    metrics             JSONB NOT NULL,
    findings            JSONB NOT NULL,
    collected_at        TIMESTAMPTZ NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_device_health_device_time
    ON device_health_snapshots (device_id, collected_at DESC);

-- ---------------------------------------------------------------------------
-- 3. Server-side AI usage & cost ledger (never populated from client-reported counts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ai_usage_events (
    id                      UUID PRIMARY KEY,
    actor_user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id         UUID REFERENCES organizations(id) ON DELETE SET NULL,
    feature                 TEXT NOT NULL,
    provider                TEXT NOT NULL,
    model                   TEXT NOT NULL,
    prompt_tokens           INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
    completion_tokens       INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
    estimated_cost_micro_usd BIGINT CHECK (estimated_cost_micro_usd IS NULL OR estimated_cost_micro_usd >= 0),
    latency_ms              INTEGER NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
    outcome                 TEXT NOT NULL
                            CHECK (outcome IN ('success', 'fallback_rules_only', 'denied_limit', 'denied_policy', 'provider_error')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time
    ON ai_usage_events (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_org_time
    ON ai_usage_events (organization_id, created_at DESC)
    WHERE organization_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------
ALTER TABLE device_health_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS device_health_select_auth ON device_health_snapshots;
CREATE POLICY device_health_select_auth ON device_health_snapshots
    FOR SELECT TO authenticated USING (
        EXISTS (
            SELECT 1 FROM devices d
            WHERE d.id = device_id AND d.owner_user_id = auth.uid()
        )
        OR (organization_id IS NOT NULL AND public.remotex_is_org_member(organization_id))
    );

DROP POLICY IF EXISTS ai_usage_self_select_auth ON ai_usage_events;
CREATE POLICY ai_usage_self_select_auth ON ai_usage_events
    FOR SELECT TO authenticated USING (actor_user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Manual post-apply verification:
--   SELECT relname, relrowsecurity FROM pg_class
--     WHERE relname IN ('device_health_snapshots', 'ai_usage_events');
--
-- Rollback:
--   DROP TABLE IF EXISTS ai_usage_events, device_health_snapshots;
--   ALTER TABLE organizations
--     DROP COLUMN IF EXISTS ai_monthly_budget_micro_usd,
--     DROP COLUMN IF EXISTS ai_monthly_request_limit,
--     DROP COLUMN IF EXISTS ai_enabled;
-- ---------------------------------------------------------------------------
