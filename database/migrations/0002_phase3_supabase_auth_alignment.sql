-- RemoteX Phase 3 Additive Migration: Supabase Auth & RLS Alignment
-- Preserves all existing 18 tables from 0001_initial_schema.sql without resetting data.
-- Never disables Row-Level Security. Never uses user_metadata for authorization.

-- 1. Allow Supabase Auth (`auth.users`) to own password credentials exclusively without storing
--    plaintext or dummy password hashes in public.users.
ALTER TABLE public.users
    ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE public.users
    ALTER COLUMN password_hash SET DEFAULT 'managed_by_supabase_auth';

-- 2. Track Ed25519 device key version metadata cleanly on device_credentials.
ALTER TABLE public.device_credentials
    ADD COLUMN IF NOT EXISTS key_version INTEGER NOT NULL DEFAULT 1;

-- 3. Add `TO authenticated` RLS policies (paired cleanly alongside existing `app.current_user_id` GUC policies)
--    so authenticated Supabase Auth JWT callers can access strictly their own records without SECURITY DEFINER.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' AND policyname = 'users_self_select_auth'
    ) THEN
        CREATE POLICY users_self_select_auth ON public.users
            FOR SELECT TO authenticated
            USING ((SELECT auth.uid()) = id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' AND policyname = 'users_self_update_auth'
    ) THEN
        CREATE POLICY users_self_update_auth ON public.users
            FOR UPDATE TO authenticated
            USING ((SELECT auth.uid()) = id)
            WITH CHECK ((SELECT auth.uid()) = id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'connection_requests' AND policyname = 'conn_req_participant_select_auth'
    ) THEN
        CREATE POLICY conn_req_participant_select_auth ON public.connection_requests
            FOR SELECT TO authenticated
            USING (
                requester_user_id = (SELECT auth.uid())
                OR EXISTS (
                    SELECT 1 FROM public.devices d
                    WHERE d.id = connection_requests.target_device_id
                      AND d.owner_user_id = (SELECT auth.uid())
                )
            );
    END IF;
END
$$;

-- Helpful lookup indexes for Phase 3 pagination & replay/lookup efficiency
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_occurred ON public.audit_logs (actor_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_host_viewer_started ON public.sessions (host_user_id, viewer_user_id, started_at DESC);

/*
-- ROLLBACK STRATEGY (run manually if reverting 0002 cleanly):
DROP INDEX IF EXISTS public.idx_sessions_host_viewer_started;
DROP INDEX IF EXISTS public.idx_audit_logs_actor_occurred;
DROP POLICY IF EXISTS conn_req_participant_select_auth ON public.connection_requests;
DROP POLICY IF EXISTS users_self_update_auth ON public.users;
DROP POLICY IF EXISTS users_self_select_auth ON public.users;
ALTER TABLE public.device_credentials DROP COLUMN IF EXISTS key_version;
ALTER TABLE public.users ALTER COLUMN password_hash DROP DEFAULT;
*/
