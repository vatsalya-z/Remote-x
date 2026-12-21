-- RemoteX Phase 8 — Regional Residency Metadata, Relay Capacity Columns & Keyset Indexes.
-- STRICTLY ADDITIVE: preserves existing tables, data, and RLS policies.
-- NOT YET APPLIED to the live Supabase project. Apply only after operator review.

-- ---------------------------------------------------------------------------
-- 1. Organization primary data-residency region (explicit opt-in; no silent cross-region copy)
-- ---------------------------------------------------------------------------
ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS primary_region TEXT NOT NULL DEFAULT 'ap-south-1'
    CHECK (primary_region IN ('ap-south-1', 'ap-southeast-1', 'eu-central-1', 'us-east-1'));

-- ---------------------------------------------------------------------------
-- 2. Regional TURN relay allocation tracking
-- ---------------------------------------------------------------------------
ALTER TABLE relay_servers
    ADD COLUMN IF NOT EXISTS active_allocations INTEGER NOT NULL DEFAULT 0
    CHECK (active_allocations >= 0);

ALTER TABLE relay_servers
    ADD COLUMN IF NOT EXISTS max_allocations INTEGER NOT NULL DEFAULT 2000
    CHECK (max_allocations > 0);

-- ---------------------------------------------------------------------------
-- 3. Composite & partial indexes for cursor/keyset pagination and retry queues
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_sessions_host_user_cursor
    ON sessions (host_user_id, started_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_sessions_viewer_user_cursor
    ON sessions (viewer_user_id, started_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_cursor
    ON audit_logs (organization_id, occurred_at DESC, id DESC)
    WHERE organization_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_retry_queue
    ON webhook_deliveries (next_retry_at ASC)
    WHERE status = 'retrying';

CREATE INDEX IF NOT EXISTS idx_health_snapshots_org_time
    ON device_health_snapshots (organization_id, collected_at DESC)
    WHERE organization_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Manual post-apply verification:
--   SELECT indexname FROM pg_indexes WHERE tablename IN
--     ('sessions','audit_logs','webhook_deliveries','device_health_snapshots');
--   SELECT relname, relrowsecurity FROM pg_class WHERE relname IN
--     ('organizations','relay_servers','sessions','audit_logs');
--
-- Rollback:
--   DROP INDEX IF EXISTS idx_health_snapshots_org_time;
--   DROP INDEX IF EXISTS idx_webhook_deliveries_retry_queue;
--   DROP INDEX IF EXISTS idx_audit_logs_org_cursor;
--   DROP INDEX IF EXISTS idx_sessions_viewer_user_cursor;
--   DROP INDEX IF EXISTS idx_sessions_host_user_cursor;
--   ALTER TABLE relay_servers
--     DROP COLUMN IF EXISTS max_allocations,
--     DROP COLUMN IF EXISTS active_allocations;
--   ALTER TABLE organizations DROP COLUMN IF EXISTS primary_region;
-- ---------------------------------------------------------------------------
