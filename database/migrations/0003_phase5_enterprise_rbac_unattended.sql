-- RemoteX Phase 5 — Enterprise RBAC, device groups and opt-in unattended access control plane.
-- STRICTLY ADDITIVE: no DROP / no destructive ALTER of existing tables or data.
-- NOT YET APPLIED to the live Supabase project. Apply only after review:
--   supabase db push   (or run in SQL editor), then verify RLS with the queries at the end.
--
-- NOTE: ALTER TYPE ... ADD VALUE cannot be used in the same transaction that consumes the
-- new values. Run section 1 on its own first if your migration runner wraps files in a transaction.

-- ---------------------------------------------------------------------------
-- 1. Extend org_role (existing values owner/admin/member/auditor are preserved)
-- ---------------------------------------------------------------------------
ALTER TYPE org_role ADD VALUE IF NOT EXISTS 'it_admin';
ALTER TYPE org_role ADD VALUE IF NOT EXISTS 'support_agent';
ALTER TYPE org_role ADD VALUE IF NOT EXISTS 'team_manager';

-- ---------------------------------------------------------------------------
-- 2. Membership helper (SECURITY DEFINER, fixed search_path, read-only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remotex_is_org_member(p_org UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members m
    WHERE m.organization_id = p_org AND m.user_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.remotex_is_org_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.remotex_is_org_member(UUID) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Invitations (only SHA-256 of the one-time token is stored)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organization_invitations (
    id                  UUID PRIMARY KEY,
    organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    email               TEXT NOT NULL CHECK (char_length(email) <= 320),
    role                org_role NOT NULL,
    token_sha256        BYTEA NOT NULL UNIQUE CHECK (octet_length(token_sha256) = 32),
    invited_by          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at          TIMESTAMPTZ NOT NULL,
    accepted_at         TIMESTAMPTZ,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_org_invites_org ON organization_invitations (organization_id)
    WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- ---------------------------------------------------------------------------
-- 4. Teams
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS teams (
    id                  UUID PRIMARY KEY,
    organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name                TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS team_members (
    team_id             UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members (user_id);

-- ---------------------------------------------------------------------------
-- 5. Device groups (flat — nesting intentionally not supported, see ADR-021)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS device_groups (
    id                  UUID PRIMARY KEY,
    organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name                TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    description         TEXT CHECK (description IS NULL OR char_length(description) <= 500),
    assigned_team_id    UUID REFERENCES teams(id) ON DELETE SET NULL,
    created_by          UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, name)
);

ALTER TABLE devices ADD COLUMN IF NOT EXISTS device_group_id UUID
    REFERENCES device_groups(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_devices_group ON devices (device_group_id)
    WHERE device_group_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Unattended access (explicit opt-in; credential stored as scrypt hash only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS unattended_access_configs (
    host_device_id      UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    enabled             BOOLEAN NOT NULL DEFAULT FALSE,
    enabled_by          UUID REFERENCES users(id) ON DELETE SET NULL,
    credential_hash     TEXT NOT NULL CHECK (credential_hash LIKE 'scrypt$%'),
    credential_version  INTEGER NOT NULL DEFAULT 1 CHECK (credential_version >= 1),
    require_mfa         BOOLEAN NOT NULL DEFAULT TRUE,
    allowed_permissions JSONB NOT NULL DEFAULT
        '{"view":true,"control":false,"clipboard":false,"fileTransfer":false,"multiMonitor":false}'::jsonb,
    time_windows        JSONB NOT NULL DEFAULT '[]'::jsonb,
    failed_attempts     INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
    locked_until        TIMESTAMPTZ,
    enabled_at          TIMESTAMPTZ,
    disabled_at         TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS unattended_access_principals (
    id                  UUID PRIMARY KEY,
    host_device_id      UUID NOT NULL REFERENCES unattended_access_configs(host_device_id) ON DELETE CASCADE,
    user_id             UUID REFERENCES users(id) ON DELETE CASCADE,
    team_id             UUID REFERENCES teams(id) ON DELETE CASCADE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((user_id IS NULL) <> (team_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_unattended_principal
    ON unattended_access_principals (host_device_id, COALESCE(user_id, team_id));

-- trusted_devices (from 0001) is reused for viewer-device trust; no change required.

-- ---------------------------------------------------------------------------
-- 7. RLS — enabled on every new table. Reads scoped by membership/ownership.
--    All writes go through the NestJS backend (service role) which enforces RBAC.
-- ---------------------------------------------------------------------------
ALTER TABLE organization_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE unattended_access_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE unattended_access_principals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS teams_member_select ON teams;
CREATE POLICY teams_member_select ON teams
    FOR SELECT TO authenticated USING (public.remotex_is_org_member(organization_id));

DROP POLICY IF EXISTS team_members_member_select ON team_members;
CREATE POLICY team_members_member_select ON team_members
    FOR SELECT TO authenticated USING (
        EXISTS (SELECT 1 FROM teams t WHERE t.id = team_id
                AND public.remotex_is_org_member(t.organization_id)));

DROP POLICY IF EXISTS device_groups_member_select ON device_groups;
CREATE POLICY device_groups_member_select ON device_groups
    FOR SELECT TO authenticated USING (public.remotex_is_org_member(organization_id));

-- Host device owner may see whether unattended access is enabled. credential_hash is
-- additionally protected by a column grant revoke below.
DROP POLICY IF EXISTS unattended_owner_select ON unattended_access_configs;
CREATE POLICY unattended_owner_select ON unattended_access_configs
    FOR SELECT TO authenticated USING (
        EXISTS (SELECT 1 FROM devices d WHERE d.id = host_device_id
                AND d.owner_user_id = auth.uid()));
REVOKE SELECT (credential_hash) ON unattended_access_configs FROM authenticated, anon;

DROP POLICY IF EXISTS unattended_principals_owner_select ON unattended_access_principals;
CREATE POLICY unattended_principals_owner_select ON unattended_access_principals
    FOR SELECT TO authenticated USING (
        EXISTS (SELECT 1 FROM devices d WHERE d.id = host_device_id
                AND d.owner_user_id = auth.uid()));

-- organization_invitations: no authenticated policy => no direct client access at all.

-- ---------------------------------------------------------------------------
-- Verification (run manually after applying):
--   SELECT relname, relrowsecurity FROM pg_class
--     WHERE relname IN ('teams','team_members','device_groups','organization_invitations',
--                       'unattended_access_configs','unattended_access_principals');
--   -- expect relrowsecurity = true for all six.
--
-- Rollback (manual, reviewed; enum values cannot be removed without type recreation):
--   DROP TABLE IF EXISTS unattended_access_principals, unattended_access_configs;
--   ALTER TABLE devices DROP COLUMN IF EXISTS device_group_id;
--   DROP TABLE IF EXISTS device_groups, team_members, teams, organization_invitations;
--   DROP FUNCTION IF EXISTS public.remotex_is_org_member(UUID);
-- ---------------------------------------------------------------------------
