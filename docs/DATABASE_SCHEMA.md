# RemoteX — PostgreSQL & Redis Database Schema Specification

**Document Version:** 1.0 (Phase 0)  
**Primary RDBMS:** PostgreSQL 16+ (with Row-Level Security & Append-Only Audit Triggers)  
**Ephemeral State Store:** Redis 7+

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    users ||--o{ user_sessions : "authenticates"
    users ||--o{ mfa_factors : "secures"
    users ||--o{ organization_members : "belongs_to"
    organizations ||--o{ organization_members : "has"
    organizations ||--o{ subscriptions : "billed_for"
    subscriptions ||--o{ invoices : "generates"

    users ||--o{ devices : "owns"
    organizations ||--o{ devices : "manages"
    devices ||--o{ device_credentials : "authenticates_with"
    devices ||--o| device_permissions : "configures"
    devices ||--o{ trusted_devices : "trusts"

    users ||--o{ address_book : "organizes"
    devices ||--o{ address_book : "referenced_in"

    devices ||--o{ connection_requests : "targets"
    connection_requests ||--o| sessions : "spawns"
    sessions ||--o{ session_events : "records"
    sessions ||--o{ file_transfers : "logs_metadata"
```

---

## 2. Secret-Handling Guarantees

1. **Zero Plaintext Passwords**: `users.password_hash` stores **Argon2id** PHC strings only.
2. **Zero Private Keys**: `device_credentials.public_key_spki` stores **Ed25519 public keys** and `key_fingerprint_sha256` only. Private keys remain strictly inside OS Keychain / DPAPI.
3. **Hashed Tokens & Secrets**: Refresh tokens, MFA recovery codes, and Turn/API hashes store **SHA-256** (or HMAC-SHA256) digests only.
4. **Encrypted MFA Seeds**: TOTP secrets in `mfa_factors.secret_ciphertext` are encrypted using AES-256-GCM application KMS envelope encryption before database write.

---

## 3. PostgreSQL DDL (`database/migrations/0001_initial_schema.sql`)

```sql
-- Requires PostgreSQL 16+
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
    id                  UUID PRIMARY KEY, -- Generated as UUIDv7 in application
    email               TEXT NOT NULL,
    email_verified_at   TIMESTAMPTZ,
    password_hash       TEXT NOT NULL,    -- Argon2id PHC string
    display_name        TEXT NOT NULL,
    status              account_status NOT NULL DEFAULT 'active',
    mfa_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at          TIMESTAMPTZ
);
CREATE UNIQUE INDEX uq_users_email_active ON users (LOWER(email)) WHERE deleted_at IS NULL;

-- Companion: USER_SESSIONS (Refresh token rotation tracking)
CREATE TABLE user_sessions (
    id                  UUID PRIMARY KEY,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash  BYTEA NOT NULL UNIQUE, -- SHA-256 (32 bytes)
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
    secret_ciphertext   BYTEA NOT NULL, -- AES-256-GCM encrypted TOTP seed or hashed recovery set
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
    id                  UUID PRIMARY KEY, -- UUIDv7
    public_device_id    CHAR(9) NOT NULL UNIQUE CHECK (public_device_id ~ '^[1-9][0-9]{8}$'),
    owner_user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    organization_id     UUID REFERENCES organizations(id) ON DELETE SET NULL,
    device_name         TEXT NOT NULL,
    os                  os_platform NOT NULL,
    os_version          TEXT NOT NULL,
    arch                cpu_arch NOT NULL,
    app_version         TEXT NOT NULL,
    last_seen_at        TIMESTAMPTZ,
    last_seen_ip_hash   BYTEA, -- SHA-256(salt || ip) for abuse triage without raw PII retention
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

-- 6. DEVICE_PERMISSIONS (Host Policy Defaults)
CREATE TABLE device_permissions (
    device_id                   UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    allow_incoming_interactive  BOOLEAN NOT NULL DEFAULT TRUE,
    allow_unattended_access     BOOLEAN NOT NULL DEFAULT FALSE, -- Always FALSE in MVP
    default_allow_control       BOOLEAN NOT NULL DEFAULT TRUE,
    default_allow_clipboard     BOOLEAN NOT NULL DEFAULT TRUE,
    default_allow_file_transfer BOOLEAN NOT NULL DEFAULT TRUE,
    require_user_mfa_unattended BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. TRUSTED_DEVICES (Post-MVP Unattended Allowlist + MVP Verified Peers)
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

-- 9. SESSIONS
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
    relay_server_id         UUID, -- FK added after relay_servers table
    started_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    connected_at            TIMESTAMPTZ,
    ended_at                TIMESTAMPTZ,
    termination_reason      TEXT
);
CREATE INDEX idx_sessions_host ON sessions (host_device_id, started_at DESC);
CREATE INDEX idx_sessions_viewer ON sessions (viewer_device_id, started_at DESC);
CREATE INDEX idx_sessions_active ON sessions (status) WHERE status IN ('negotiating', 'active');

-- 10. SESSION_EVENTS
CREATE TABLE session_events (
    id              BIGSERIAL PRIMARY KEY,
    session_id      UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    actor_device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
    event_type      TEXT NOT NULL, -- e.g. 'ice_connected', 'turn_fallback', 'perm_changed', 'terminated'
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_session_events_session ON session_events (session_id, created_at ASC);

-- 11. ADDRESS_BOOK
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

-- 12. FILE_TRANSFERS (Metadata Only — Zero File Bytes Stored)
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

-- 13. SUBSCRIPTIONS
CREATE TABLE subscriptions (
    id                      UUID PRIMARY KEY,
    user_id                 UUID REFERENCES users(id) ON DELETE CASCADE,
    organization_id         UUID REFERENCES organizations(id) ON DELETE CASCADE,
    plan_code               TEXT NOT NULL, -- 'free', 'pro', 'team', 'enterprise'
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

-- 14. INVOICES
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

-- 15. RELAY_SERVERS
CREATE TABLE relay_servers (
    id                  UUID PRIMARY KEY,
    region              TEXT NOT NULL, -- e.g. 'us-east', 'eu-central', 'ap-south'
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

ALTER TABLE sessions
    ADD CONSTRAINT fk_sessions_relay_server
    FOREIGN KEY (relay_server_id) REFERENCES relay_servers(id) ON DELETE SET NULL;

-- 16. AUDIT_LOGS (Append-Only Security Ledger)
CREATE TABLE audit_logs (
    id              BIGSERIAL PRIMARY KEY,
    occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    action          TEXT NOT NULL, -- e.g. 'auth.login', 'device.revoked', 'session.approved'
    target_type     TEXT,
    target_id       TEXT,
    ip_address_hash BYTEA,
    outcome         TEXT NOT NULL CHECK (outcome IN ('success', 'denied', 'error')),
    details         JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX idx_audit_logs_org_time ON audit_logs (organization_id, occurred_at DESC);
CREATE INDEX idx_audit_logs_user_time ON audit_logs (actor_user_id, occurred_at DESC);
CREATE INDEX idx_audit_logs_action_time ON audit_logs (action, occurred_at DESC);
```

---

## 4. Row-Level Security (RLS) & Append-Only Enforcement

1. **Tenant Isolation (`ADR-015`)**:
   - The NestJS DB connection pool sets transaction-local session GUCs (`SET LOCAL app.current_user_id = ...; SET LOCAL app.current_org_ids = ...;`).
   - Enable `ALTER TABLE devices ENABLE ROW LEVEL SECURITY;` (and on `address_book`, `sessions`, `trusted_devices`, `audit_logs`) with policies limiting reads/writes to matching `owner_user_id` or `organization_id` memberships.
2. **Immutable Audit Logs**:
   - Revoke `UPDATE` and `DELETE` on `audit_logs` from the `remotex_app` PostgreSQL role, plus attach a `BEFORE UPDATE OR DELETE` trigger raising an exception (`RAISE EXCEPTION 'audit_logs is append-only'`) so even privileged app bugs cannot tamper with security history.

---

## 5. Redis 7+ Keyspace Design

| Key Pattern | Type | TTL | Purpose |
| :--- | :--- | :--- | :--- |
| `presence:device:{device_uuid}` | Hash (`status`, `gateway_id`, `app_ver`) | 35 s | Online presence refreshed every 15 s by WS heartbeat. |
| `ws:route:{device_uuid}` | String (`gateway_instance_id`) | 35 s | Routes signaling messages to the right NestJS WS node via Redis Pub/Sub. |
| `auth:challenge:{nonce_id}` | String (`device_uuid:pub_fp`) | 60 s | Single-use Ed25519 challenge-response nonce (deleted on first verify). |
| `revoked:device:{device_uuid}` | String (`1`) | 24 h | Fast revocation cache checked at WS connect and session start. |
| `revoked:jti:{jwt_id}` | String (`1`) | JWT remaining TTL | Immediate JWT access-token revocation on logout/password reset. |
| `ratelimit:{scope}:{key}` | Sliding Window / Counter | 60 s – 15 m | Brute-force protection on login, ID lookup, connection requests. |

---

## Phase 5 & Phase 6 Additive Migrations (Authored, Review Pending)

- [`0003_phase5_enterprise_rbac_unattended.sql`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0003_phase5_enterprise_rbac_unattended.sql): Extends `org_role` (`it_admin`, `support_agent`, `team_manager`), adds `organization_invitations`, `teams`, `team_members`, `device_groups`, `devices.device_group_id`, `unattended_access_configs` (with column-level `REVOKE SELECT (credential_hash)`), and `unattended_access_principals` under RLS.
- [`0004_phase6_ai_diagnostics_usage.sql`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0004_phase6_ai_diagnostics_usage.sql): Adds `organizations.{ai_enabled, ai_monthly_request_limit, ai_monthly_budget_micro_usd}`, `device_health_snapshots`, and `ai_usage_events` under RLS. Neither `0003` nor `0004` has been applied to live Supabase yet.

## Phase 7 Additive Migration (Authored, Review Pending)

- [`0005_phase7_developer_platform.sql`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0005_phase7_developer_platform.sql): Adds `developer_applications` (`scrypt` secret hash + `REVOKE SELECT (client_secret_hash)`), `oauth_authorization_codes`, `oauth_tokens`, `webhook_endpoints`, `webhook_deliveries`, and `public_api_usage_monthly` under RLS. Not yet applied to live Supabase.

## Phase 8 Additive Migration (Authored, Review Pending)

- [`0006_phase8_scalability_indexes_regions.sql`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0006_phase8_scalability_indexes_regions.sql): Adds `organizations.primary_region` (`ap-south-1|ap-southeast-1|eu-central-1|us-east-1`), `relay_servers.{active_allocations,max_allocations}`, and 5 composite/partial indexes for cursor pagination and retry queues. Not yet applied to live Supabase (`0003`–`0006` remain pending operator review).

## Phase 8 Redis Signaling Keys

| Key Pattern | Type | TTL | Purpose |
| :--- | :--- | :--- | :--- |
| `ws:mailbox:{device_uuid}` | List (`max 64`) | `60 s` | Bounded cross-instance/reconnect signaling buffer (`LRANGE`+`DEL` atomic drain). |
| `ws:owner:{device_uuid}` | String (`instanceId:socketId`) | `45 s` | Lua-fenced distributed socket ownership preventing stale offline overwrites. |
| `remotex:ws:wakeup` | Pub/Sub channel | N/A | Triggers owning replica to drain `ws:mailbox:{device_uuid}`. |
