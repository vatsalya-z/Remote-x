-- RemoteX Phase 7 — Developer Portal, OAuth 2.0, Signed Webhooks & Public API Usage.
-- STRICTLY ADDITIVE: preserves existing tables, data, and RLS guarantees.
-- NOT YET APPLIED to the live Supabase project. Apply only after operator review.

-- ---------------------------------------------------------------------------
-- 1. Developer applications (hashed secret only; never plaintext secrets)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS developer_applications (
    id                  UUID PRIMARY KEY,
    owner_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id     UUID REFERENCES organizations(id) ON DELETE CASCADE,
    name                TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
    description         TEXT CHECK (description IS NULL OR char_length(description) <= 500),
    website_url         TEXT CHECK (website_url IS NULL OR website_url LIKE 'https://%'),
    environment         TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
    client_id           TEXT NOT NULL UNIQUE,
    client_secret_hash  TEXT NOT NULL CHECK (client_secret_hash LIKE 'scrypt$%'),
    secret_prefix       TEXT NOT NULL,
    redirect_uris       JSONB NOT NULL DEFAULT '[]'::jsonb,
    allowed_scopes      JSONB NOT NULL DEFAULT '[]'::jsonb,
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'suspended', 'revoked')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dev_apps_owner ON developer_applications (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_dev_apps_org ON developer_applications (organization_id)
    WHERE organization_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. OAuth authorization codes (PKCE S256 required; single-use SHA-256 digest)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
    code_sha256         BYTEA PRIMARY KEY CHECK (octet_length(code_sha256) = 32),
    application_id      UUID NOT NULL REFERENCES developer_applications(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id     UUID REFERENCES organizations(id) ON DELETE CASCADE,
    redirect_uri        TEXT NOT NULL,
    scopes              JSONB NOT NULL,
    code_challenge      TEXT NOT NULL,
    expires_at          TIMESTAMPTZ NOT NULL,
    used_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 3. OAuth tokens (rotation families & immediate revocation; digests only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS oauth_tokens (
    id                      UUID PRIMARY KEY,
    application_id          UUID NOT NULL REFERENCES developer_applications(id) ON DELETE CASCADE,
    user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id         UUID REFERENCES organizations(id) ON DELETE CASCADE,
    environment             TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
    access_token_sha256     BYTEA NOT NULL UNIQUE CHECK (octet_length(access_token_sha256) = 32),
    refresh_token_sha256    BYTEA UNIQUE CHECK (refresh_token_sha256 IS NULL OR octet_length(refresh_token_sha256) = 32),
    family_id               UUID NOT NULL,
    scopes                  JSONB NOT NULL,
    access_expires_at       TIMESTAMPTZ NOT NULL,
    refresh_expires_at      TIMESTAMPTZ,
    refresh_used_at         TIMESTAMPTZ,
    revoked_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_app ON oauth_tokens (application_id);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_family ON oauth_tokens (family_id);

-- ---------------------------------------------------------------------------
-- 4. Webhook endpoints & deliveries
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webhook_endpoints (
    id                  UUID PRIMARY KEY,
    application_id      UUID NOT NULL REFERENCES developer_applications(id) ON DELETE CASCADE,
    organization_id     UUID REFERENCES organizations(id) ON DELETE CASCADE,
    owner_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    environment         TEXT NOT NULL CHECK (environment IN ('sandbox', 'production')),
    target_url          TEXT NOT NULL CHECK (target_url LIKE 'https://%'),
    events              JSONB NOT NULL,
    signing_secret_sha256 BYTEA NOT NULL CHECK (octet_length(signing_secret_sha256) = 32),
    secret_prefix       TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'disabled', 'disabled_failing')),
    consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_webhooks_app ON webhook_endpoints (application_id);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id                  UUID PRIMARY KEY,
    webhook_id          UUID NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
    event_type          TEXT NOT NULL,
    payload             JSONB NOT NULL,
    status              TEXT NOT NULL CHECK (status IN ('delivered', 'retrying', 'failed')),
    http_status         INTEGER,
    attempt_count       INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
    next_retry_at       TIMESTAMPTZ,
    last_error          TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delivered_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_hook
    ON webhook_deliveries (webhook_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 5. Monthly API usage counters
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public_api_usage_monthly (
    period_month            TEXT NOT NULL CHECK (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
    application_id          UUID NOT NULL REFERENCES developer_applications(id) ON DELETE CASCADE,
    organization_id         UUID REFERENCES organizations(id) ON DELETE SET NULL,
    request_count           BIGINT NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    webhook_delivery_count  BIGINT NOT NULL DEFAULT 0 CHECK (webhook_delivery_count >= 0),
    PRIMARY KEY (period_month, application_id)
);

-- ---------------------------------------------------------------------------
-- 6. Row-Level Security (RLS)
-- ---------------------------------------------------------------------------
ALTER TABLE developer_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_authorization_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_api_usage_monthly ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dev_apps_owner_select_auth ON developer_applications;
CREATE POLICY dev_apps_owner_select_auth ON developer_applications
    FOR SELECT TO authenticated USING (
        owner_user_id = auth.uid()
        OR (organization_id IS NOT NULL AND public.remotex_is_org_member(organization_id))
    );
REVOKE SELECT (client_secret_hash) ON developer_applications FROM authenticated, anon;

DROP POLICY IF EXISTS webhooks_owner_select_auth ON webhook_endpoints;
CREATE POLICY webhooks_owner_select_auth ON webhook_endpoints
    FOR SELECT TO authenticated USING (
        owner_user_id = auth.uid()
        OR (organization_id IS NOT NULL AND public.remotex_is_org_member(organization_id))
    );

DROP POLICY IF EXISTS webhook_deliveries_select_auth ON webhook_deliveries;
CREATE POLICY webhook_deliveries_select_auth ON webhook_deliveries
    FOR SELECT TO authenticated USING (
        EXISTS (
            SELECT 1 FROM webhook_endpoints w
            WHERE w.id = webhook_id
              AND (w.owner_user_id = auth.uid()
                   OR (w.organization_id IS NOT NULL AND public.remotex_is_org_member(w.organization_id)))
        )
    );

DROP POLICY IF EXISTS public_api_usage_select_auth ON public_api_usage_monthly;
CREATE POLICY public_api_usage_select_auth ON public_api_usage_monthly
    FOR SELECT TO authenticated USING (
        EXISTS (
            SELECT 1 FROM developer_applications a
            WHERE a.id = application_id
              AND (a.owner_user_id = auth.uid()
                   OR (a.organization_id IS NOT NULL AND public.remotex_is_org_member(a.organization_id)))
        )
    );

-- oauth_authorization_codes and oauth_tokens have no client RLS policies => denied to direct clients.

-- ---------------------------------------------------------------------------
-- Manual post-apply verification:
--   SELECT relname, relrowsecurity FROM pg_class
--     WHERE relname IN ('developer_applications','oauth_authorization_codes',
--       'oauth_tokens','webhook_endpoints','webhook_deliveries','public_api_usage_monthly');
--
-- Rollback:
--   DROP TABLE IF EXISTS public_api_usage_monthly, webhook_deliveries,
--     webhook_endpoints, oauth_tokens, oauth_authorization_codes, developer_applications;
-- ---------------------------------------------------------------------------
