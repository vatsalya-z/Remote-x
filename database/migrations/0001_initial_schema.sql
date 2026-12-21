-- RemoteX Initial PostgreSQL Schema (Phase 1 Bootstrap)
-- Target: PostgreSQL 16+ / Supabase Managed PostgreSQL

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Custom Enum Types
CREATE TYPE account_status AS ENUM ('active', 'suspended', 'deleted');
CREATE TYPE org_role AS ENUM ('owner', 'admin', 'member', 'auditor');
CREATE TYPE os_platform AS ENUM ('windows', 'macos', 'linux');
CREATE TYPE cpu_arch AS ENUM ('x86_64', 'arm64');
CREATE TYPE credential_status AS ENUM ('active', 'rotated', 'revoked');
CREATE TYPE request_status AS ENUM ('pending', 'approved', 'declined', 'expired', 'canceled');
CREATE TYPE session_status AS ENUM ('negotiating', 'active', 'ended', 'failed', 'force_terminated');
CREATE TYPE transport_mode AS ENUM ('p2p_host', 'p2p_srflx', 'turn_relay', 'unknown');
CREATE TYPE transfer_status AS ENUM ('initiated', 'completed', 'rejected', 'failed', 'canceled');
CREATE TYPE subscription_status AS ENUM ('trialing', 'active', 'past_due', 'canceled');

-- 1. USERS
CREATE TABLE users (
    id                  UUID PRIMARY KEY,
    email               TEXT NOT NULL,
    email_verified_at   TIMESTAMPTZ,
    password_hash       TEXT NOT NULL,
    display_name        TEXT NOT NULL,
    status              account_status NOT NULL DEFAULT 'active',
    mfa_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ
);
CREATE UNIQUE INDEX uq_users_email_active ON users (LOWER(email)) WHERE deleted_at IS NULL;

-- Companion: USER_SESSIONS
CREATE TABLE user_sessions (
    id                  UUID PRIMARY KEY,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash  BYTEA NOT NULL UNIQUE,
    token_family_id     UUID NOT NULL,
    device_label        TEXT,
    ip_address          INET,
    user_agent          TEXT,
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_user_sessions_user ON user_sessions (user_id) WHERE revoked_at IS NULL;

-- Companion: MFA_FACTORS
CREATE TABLE mfa_factors (
    id                  UUID PRIMARY KEY,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    factor_type         TEXT NOT NULL CHECK (factor_type IN ('totp', 'recovery_codes')),
    secret_ciphertext   BYTEA NOT NULL,
    verified_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_mfa_factors_user ON mfa_factors (user_id);

-- 2. ORGANIZATIONS
CREATE TABLE organizations (
    id                  UUID PRIMARY KEY,
    name                TEXT NOT NULL,
    slug                TEXT NOT NULL UNIQUE,
    owner_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    enforce_mfa         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. ORGANIZATION_MEMBERS
CREATE TABLE organization_members (
    id                  UUID PRIMARY KEY,
    organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role                org_role NOT NULL DEFAULT 'member',
    invited_by          UUID REFERENCES users(id) ON DELETE SET NULL,
    joined_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, user_id)
);
CREATE INDEX idx_org_members_user ON organization_members (user_id);

-- 4. DEVICES
CREATE TABLE devices (
    id                  UUID PRIMARY KEY,
    public_device_id    CHAR(9) NOT NULL UNIQUE CHECK (public_device_id ~ '^[1-9][0-9]{8}$'),
    owner_user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    organization_id     UUID REFERENCES organizations(id) ON DELETE SET NULL,
    device_name         TEXT NOT NULL,
    os                  os_platform NOT NULL,
    os_version          TEXT NOT NULL,
    arch                cpu_arch NOT NULL,
    app_version         TEXT NOT NULL,
    last_seen_at        TIMESTAMPTZ,
    last_seen_ip_hash   BYTEA,
    is_revoked          BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_devices_owner ON devices (owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE INDEX idx_devices_org ON devices (organization_id) WHERE organization_id IS NOT NULL;

-- 5. DEVICE_CREDENTIALS (Ed25519 Public Keys Only)
CREATE TABLE device_credentials (
    id                      UUID PRIMARY KEY,
    device_id               UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    algorithm               TEXT NOT NULL CHECK (algorithm = 'Ed25519'),
    public_key_bytes        BYTEA NOT NULL CHECK (octet_length(public_key_bytes) = 32),
    key_fingerprint_sha256  BYTEA NOT NULL UNIQUE CHECK (octet_length(key_fingerprint_sha256) = 32),
    status                  credential_status NOT NULL DEFAULT 'active',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at              TIMESTAMPTZ
);
CREATE UNIQUE INDEX uq_device_active_cred ON device_credentials (device_id) WHERE status = 'active';

-- 6. DEVICE_PERMISSIONS
CREATE TABLE device_permissions (
    device_id                   UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    allow_incoming_interactive  BOOLEAN NOT NULL DEFAULT TRUE,
    allow_unattended_access     BOOLEAN NOT NULL DEFAULT FALSE,
    default_allow_control       BOOLEAN NOT NULL DEFAULT TRUE,
    default_allow_clipboard     BOOLEAN NOT NULL DEFAULT TRUE,
    default_allow_file_transfer BOOLEAN NOT NULL DEFAULT TRUE,
    require_user_mfa_unattended BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. TRUSTED_DEVICES
CREATE TABLE trusted_devices (
    id                  UUID PRIMARY KEY,
    host_device_id      UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    viewer_device_id    UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    granted_by_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    allow_unattended    BOOLEAN NOT NULL DEFAULT FALSE,
    scopes              JSONB NOT NULL DEFAULT '{"view":true,"control":true,"clipboard":true,"file_transfer":false}'::jsonb,
    expires_at          TIMESTAMPTZ,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (host_device_id, viewer_device_id)
);
CREATE INDEX idx_trusted_host ON trusted_devices (host_device_id) WHERE revoked_at IS NULL;

-- 8. CONNECTION_REQUESTS
CREATE TABLE connection_requests (
    id                      UUID PRIMARY KEY,
    requester_user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    requester_device_id     UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    target_device_id        UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    requested_capabilities  JSONB NOT NULL,
    status                  request_status NOT NULL DEFAULT 'pending',
    expires_at              TIMESTAMPTZ NOT NULL,
    responded_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (requester_device_id <> target_device_id)
);
CREATE INDEX idx_conn_req_target_pending ON connection_requests (target_device_id, created_at DESC)
    WHERE status = 'pending';

-- 9. RELAY_SERVERS
CREATE TABLE relay_servers (
    id                  UUID PRIMARY KEY,
    region              TEXT NOT NULL,
    hostname            TEXT NOT NULL UNIQUE,
    ipv4_address        INET NOT NULL,
    ipv6_address        INET,
    stun_port           INTEGER NOT NULL DEFAULT 3478,
    turn_tls_port       INTEGER NOT NULL DEFAULT 443,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    capacity_score      INTEGER NOT NULL DEFAULT 100 CHECK (capacity_score BETWEEN 0 AND 100),
    last_healthcheck_at TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. SESSIONS
CREATE TABLE sessions (
    id                      UUID PRIMARY KEY,
    connection_request_id   UUID UNIQUE REFERENCES connection_requests(id) ON DELETE SET NULL,
    host_device_id          UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
    viewer_device_id        UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
    host_user_id            UUID REFERENCES users(id) ON DELETE SET NULL,
    viewer_user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
    granted_capabilities    JSONB NOT NULL,
    status                  session_status NOT NULL DEFAULT 'negotiating',
    transport_mode          transport_mode NOT NULL DEFAULT 'unknown',
    relay_server_id         UUID REFERENCES relay_servers(id) ON DELETE SET NULL,
    started_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    connected_at            TIMESTAMPTZ,
    ended_at                TIMESTAMPTZ,
    termination_reason      TEXT
);
CREATE INDEX idx_sessions_host ON sessions (host_device_id, started_at DESC);
CREATE INDEX idx_sessions_viewer ON sessions (viewer_device_id, started_at DESC);
CREATE INDEX idx_sessions_active ON sessions (status) WHERE status IN ('negotiating', 'active');

-- 11. SESSION_EVENTS
CREATE TABLE session_events (
    id              BIGSERIAL PRIMARY KEY,
    session_id      UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    actor_device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
    event_type      TEXT NOT NULL,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_session_events_session ON session_events (session_id, created_at ASC);

-- 12. ADDRESS_BOOK
CREATE TABLE address_book (
    id                  UUID PRIMARY KEY,
    owner_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id     UUID REFERENCES organizations(id) ON DELETE CASCADE,
    target_device_id    UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    alias               TEXT NOT NULL,
    notes               TEXT,
    tags                TEXT[] NOT NULL DEFAULT '{}',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_user_id, target_device_id)
);
CREATE INDEX idx_address_book_owner ON address_book (owner_user_id);

-- 13. FILE_TRANSFERS (Metadata Only — Zero File Bytes Stored)
CREATE TABLE file_transfers (
    id                  UUID PRIMARY KEY,
    session_id          UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    sender_device_id    UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
    receiver_device_id  UUID NOT NULL REFERENCES devices(id) ON DELETE RESTRICT,
    file_name_sanitized TEXT NOT NULL,
    byte_size           BIGINT NOT NULL CHECK (byte_size >= 0),
    sha256_digest       BYTEA CHECK (sha256_digest IS NULL OR octet_length(sha256_digest) = 32),
    status              transfer_status NOT NULL DEFAULT 'initiated',
    started_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at        TIMESTAMPTZ
);
CREATE INDEX idx_file_transfers_session ON file_transfers (session_id);

-- 14. SUBSCRIPTIONS
CREATE TABLE subscriptions (
    id                      UUID PRIMARY KEY,
    user_id                 UUID REFERENCES users(id) ON DELETE CASCADE,
    organization_id         UUID REFERENCES organizations(id) ON DELETE CASCADE,
    plan_code               TEXT NOT NULL,
    status                  subscription_status NOT NULL,
    provider                TEXT NOT NULL DEFAULT 'stripe',
    provider_customer_id    TEXT,
    provider_sub_id         TEXT UNIQUE,
    seat_limit              INTEGER NOT NULL DEFAULT 1 CHECK (seat_limit >= 1),
    current_period_start    TIMESTAMPTZ,
    current_period_end      TIMESTAMPTZ,
    cancel_at_period_end    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((user_id IS NOT NULL) <> (organization_id IS NOT NULL))
);

-- 15. INVOICES
CREATE TABLE invoices (
    id                      UUID PRIMARY KEY,
    subscription_id         UUID NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
    provider_invoice_id     TEXT UNIQUE NOT NULL,
    amount_cents            INTEGER NOT NULL CHECK (amount_cents >= 0),
    currency                CHAR(3) NOT NULL DEFAULT 'USD',
    status                  TEXT NOT NULL CHECK (status IN ('draft', 'open', 'paid', 'void', 'uncollectible')),
    issued_at               TIMESTAMPTZ NOT NULL,
    paid_at                 TIMESTAMPTZ,
    hosted_invoice_url      TEXT
);
CREATE INDEX idx_invoices_sub ON invoices (subscription_id, issued_at DESC);

-- 16. AUDIT_LOGS (Append-Only Security Ledger)
CREATE TABLE audit_logs (
    id              BIGSERIAL PRIMARY KEY,
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    action          TEXT NOT NULL,
    target_type     TEXT,
    target_id       TEXT,
    ip_address_hash BYTEA,
    outcome         TEXT NOT NULL CHECK (outcome IN ('success', 'denied', 'error')),
    details         JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX idx_audit_logs_org_time ON audit_logs (organization_id, occurred_at DESC);
CREATE INDEX idx_audit_logs_user_time ON audit_logs (actor_user_id, occurred_at DESC);
CREATE INDEX idx_audit_logs_action_time ON audit_logs (action, occurred_at DESC);

-- Append-Only Enforcement Trigger on audit_logs (immutable search_path)
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted';
END;
$$;

CREATE TRIGGER trg_audit_logs_append_only
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Row-Level Security (RLS) Enablement on ALL public tables (deny anon/authenticated by default)
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE mfa_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE trusted_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE connection_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE relay_servers ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE address_book ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Tenant Isolation Policies (evaluated once per statement via scalar subqueries)
CREATE POLICY devices_tenant_isolation ON devices
    USING (
        owner_user_id = NULLIF((SELECT current_setting('app.current_user_id', true)), '')::uuid
        OR organization_id = ANY (
            COALESCE(NULLIF((SELECT current_setting('app.current_org_ids', true)), ''), '{}')::uuid[]
        )
    );

CREATE POLICY address_book_owner_isolation ON address_book
    USING (
        owner_user_id = NULLIF((SELECT current_setting('app.current_user_id', true)), '')::uuid
        OR organization_id = ANY (
            COALESCE(NULLIF((SELECT current_setting('app.current_org_ids', true)), ''), '{}')::uuid[]
        )
    );

CREATE POLICY sessions_participant_isolation ON sessions
    USING (
        host_user_id = NULLIF((SELECT current_setting('app.current_user_id', true)), '')::uuid
        OR viewer_user_id = NULLIF((SELECT current_setting('app.current_user_id', true)), '')::uuid
    );

CREATE POLICY trusted_devices_owner_isolation ON trusted_devices
    USING (
        granted_by_user_id = NULLIF((SELECT current_setting('app.current_user_id', true)), '')::uuid
    );

CREATE POLICY audit_logs_tenant_read ON audit_logs
    FOR SELECT
    USING (
        actor_user_id = NULLIF((SELECT current_setting('app.current_user_id', true)), '')::uuid
        OR organization_id = ANY (
            COALESCE(NULLIF((SELECT current_setting('app.current_org_ids', true)), ''), '{}')::uuid[]
        )
    );
