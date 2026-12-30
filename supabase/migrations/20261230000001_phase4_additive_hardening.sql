-- ==============================================================================
-- THERMASHIELD 360 — PHASE 4 ADDITIVE HARDENING MIGRATION
-- Filename: supabase/migrations/20261230000001_phase4_additive_hardening.sql
-- Target Platform: Supabase PostgreSQL 15+ (PostGIS)
--
-- ==============================================================================
-- ⚠️  SAFETY GATE — DO NOT APPLY TO PRODUCTION WITHOUT:
--   1. Phase 0 live schema check (confirm whether live DB uses
--      `thermashield_360_final.sql` [canonical] or frozen legacy
--      `supabase-schema.sql`; see PHASE_0_READINESS_REPORT.md Section 5).
--   2. Verified `pg_dump` backup and/or Supabase PITR snapshot.
--   3. Dry-run verification on a staging project / database branch.
--   4. Explicit written user approval before executing in production.
-- ==============================================================================
--
-- SCHEMA GOVERNANCE:
--   - `supabase-schema.sql` is FROZEN / LEGACY (do not apply to new projects).
--   - `thermashield_360_final.sql` is the CANONICAL baseline schema.
--   - `supabase-profiles-migration.sql` is the CANONICAL auth/profile migration.
--   - This file is strictly ADDITIVE, NON-DESTRUCTIVE, and IDEMPOTENT:
--     * Zero DROP TABLE, TRUNCATE, or DELETE statements.
--     * Zero automatic overwrites of `institutional_approval_configs`.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Harden trigger helper with explicit safe search_path (DB-8)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Tighten RLS on internal operational tables (DB-5)
--    Replaces public / any-authenticated SELECT (true) policies on
--    `municipal_action_queue` and `ward_risk_snapshots` with approved
--    institutional role checks against `public.profiles`.
--    The Express backend (`SUPABASE_SERVICE_ROLE_KEY`) bypasses RLS.
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL THEN
        RAISE NOTICE 'Skipping DB-5 RLS tightening: public.profiles table does not exist yet.';
        RETURN;
    END IF;

    IF to_regclass('public.municipal_action_queue') IS NOT NULL THEN
        ALTER TABLE public.municipal_action_queue ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS "Allow public read on municipal_action_queue" ON public.municipal_action_queue;
        DROP POLICY IF EXISTS "Allow staff read on municipal_action_queue" ON public.municipal_action_queue;
        DROP POLICY IF EXISTS "Allow approved institutional read on municipal_action_queue" ON public.municipal_action_queue;

        CREATE POLICY "Allow approved institutional read on municipal_action_queue"
            ON public.municipal_action_queue FOR SELECT
            TO authenticated
            USING (
                EXISTS (
                    SELECT 1
                    FROM public.profiles p
                    WHERE p.id = (select auth.uid())
                      AND p.approval_status = 'approved'
                      AND p.role IN ('municipal', 'healthcare', 'disaster_management')
                )
            );
    END IF;

    IF to_regclass('public.ward_risk_snapshots') IS NOT NULL THEN
        ALTER TABLE public.ward_risk_snapshots ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS "Allow public read on ward_risk_snapshots" ON public.ward_risk_snapshots;
        DROP POLICY IF EXISTS "Allow staff read on ward_risk_snapshots" ON public.ward_risk_snapshots;
        DROP POLICY IF EXISTS "Allow approved institutional read on ward_risk_snapshots" ON public.ward_risk_snapshots;

        CREATE POLICY "Allow approved institutional read on ward_risk_snapshots"
            ON public.ward_risk_snapshots FOR SELECT
            TO authenticated
            USING (
                EXISTS (
                    SELECT 1
                    FROM public.profiles p
                    WHERE p.id = (select auth.uid())
                      AND p.approval_status = 'approved'
                      AND p.role IN ('municipal', 'healthcare', 'disaster_management')
                )
            );
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. Case-insensitive unique pending request index (DB-8)
--    Checks for pre-existing mixed-case duplicate pending rows FIRST.
--    Never deletes or modifies rows; emits a NOTICE if manual dedupe is needed.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    dup_count INT := 0;
BEGIN
    IF to_regclass('public.institutional_access_requests') IS NULL THEN
        RAISE NOTICE 'Skipping DB-8 unique index: public.institutional_access_requests does not exist yet.';
        RETURN;
    END IF;

    SELECT COUNT(*) INTO dup_count
    FROM (
        SELECT LOWER(email), requested_role
        FROM public.institutional_access_requests
        WHERE status = 'pending'
        GROUP BY LOWER(email), requested_role
        HAVING COUNT(*) > 1
    ) d;

    IF dup_count > 0 THEN
        RAISE NOTICE 'MANUAL ACTION REQUIRED: Found % mixed-case duplicate pending group(s) in institutional_access_requests. Resolve duplicates before creating idx_single_pending_request_ci.', dup_count;
    ELSE
        CREATE UNIQUE INDEX IF NOT EXISTS idx_single_pending_request_ci
            ON public.institutional_access_requests (LOWER(email), requested_role)
            WHERE status = 'pending';
        -- Note: Old case-sensitive `idx_single_pending_request` is intentionally NOT
        -- dropped automatically here. Drop it manually only after staging verification:
        --   DROP INDEX IF EXISTS public.idx_single_pending_request;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. Patch auth.users triggers: ORDER BY reviewed_at DESC NULLS LAST (DB-8)
--    PostgreSQL sorts NULLs FIRST under DESC, which could pick an un-timestamped
--    row over a newer reviewed row. Uses CREATE OR REPLACE (non-destructive).
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.institutional_access_requests') IS NULL THEN
        RAISE NOTICE 'Skipping DB-8 trigger function patches: required tables missing.';
        RETURN;
    END IF;

    CREATE OR REPLACE FUNCTION public.handle_new_user()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $fn$
    DECLARE
        initial_role TEXT;
        initial_status TEXT;
        extracted_name TEXT;
        approved_role TEXT;
    BEGIN
        -- Only check institutional elevation if Auth email is confirmed
        IF NEW.email_confirmed_at IS NOT NULL THEN
            SELECT requested_role INTO approved_role
            FROM public.institutional_access_requests
            WHERE LOWER(email) = LOWER(NEW.email) AND status = 'approved'
            ORDER BY reviewed_at DESC NULLS LAST
            LIMIT 1;
        END IF;

        IF approved_role IS NOT NULL THEN
            initial_role := approved_role;
            initial_status := 'approved';
        ELSE
            IF NEW.raw_user_meta_data->>'role' = 'worker' THEN
                initial_role := 'worker';
            ELSE
                initial_role := 'citizen';
            END IF;
            initial_status := 'approved';
        END IF;

        extracted_name := COALESCE(
            NEW.raw_user_meta_data->>'full_name',
            NEW.raw_user_meta_data->>'name',
            split_part(NEW.email, '@', 1)
        );

        INSERT INTO public.profiles (id, email, full_name, role, approval_status, onboarding_completed)
        VALUES (
            NEW.id,
            LOWER(NEW.email),
            extracted_name,
            initial_role,
            initial_status,
            FALSE
        )
        ON CONFLICT (id) DO UPDATE SET
            email = EXCLUDED.email,
            full_name = CASE
                WHEN public.profiles.full_name IS NULL OR public.profiles.full_name = 'User'
                THEN EXCLUDED.full_name
                ELSE public.profiles.full_name
            END,
            updated_at = NOW();

        RETURN NEW;
    END;
    $fn$;

    CREATE OR REPLACE FUNCTION public.handle_user_email_confirmed()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $fn$
    DECLARE
        approved_role TEXT;
    BEGIN
        IF OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL THEN
            SELECT requested_role INTO approved_role
            FROM public.institutional_access_requests
            WHERE LOWER(email) = LOWER(NEW.email) AND status = 'approved'
            ORDER BY reviewed_at DESC NULLS LAST
            LIMIT 1;

            IF approved_role IS NOT NULL THEN
                UPDATE public.profiles
                SET role = approved_role,
                    approval_status = 'approved',
                    updated_at = NOW()
                WHERE id = NEW.id;
            END IF;
        END IF;
        RETURN NEW;
    END;
    $fn$;
END $$;

-- ------------------------------------------------------------------------------
-- 4b. Revoke public RPC EXECUTE on SECURITY DEFINER trigger functions
--     Confirmed via live Supabase security advisor (pdrcrtlihvscwzzmrbqn,
--     lint 0028/0029): handle_new_user, handle_user_email_confirmed,
--     prevent_profile_role_escalation, and rls_auto_enable are currently
--     executable by anon/authenticated via /rest/v1/rpc/*.
--     Trigger invocations run regardless of caller EXECUTE privilege.
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regprocedure('public.handle_new_user()') IS NOT NULL THEN
        REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
    END IF;
    IF to_regprocedure('public.handle_user_email_confirmed()') IS NOT NULL THEN
        REVOKE EXECUTE ON FUNCTION public.handle_user_email_confirmed() FROM PUBLIC, anon, authenticated;
    END IF;
    IF to_regprocedure('public.prevent_profile_role_escalation()') IS NOT NULL THEN
        REVOKE EXECUTE ON FUNCTION public.prevent_profile_role_escalation() FROM PUBLIC, anon, authenticated;
    END IF;
    IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
        REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4c. Wrap auth.uid()/auth.jwt() in (select ...) on existing RLS policies
--     Confirmed via live Supabase performance advisor (lint 0003: auth_rls_initplan).
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
        CREATE POLICY "Users can read own profile"
            ON public.profiles FOR SELECT
            TO authenticated
            USING ((select auth.uid()) = id);

        DROP POLICY IF EXISTS "Users can update own basic profile" ON public.profiles;
        CREATE POLICY "Users can update own basic profile"
            ON public.profiles FOR UPDATE
            TO authenticated
            USING ((select auth.uid()) = id)
            WITH CHECK (
                (select auth.uid()) = id
                AND NOT (role IS DISTINCT FROM (SELECT p.role FROM public.profiles p WHERE p.id = (select auth.uid())))
                AND NOT (approval_status IS DISTINCT FROM (SELECT p.approval_status FROM public.profiles p WHERE p.id = (select auth.uid())))
                AND NOT (onboarding_completed IS DISTINCT FROM (SELECT p.onboarding_completed FROM public.profiles p WHERE p.id = (select auth.uid())))
                AND NOT (email IS DISTINCT FROM (SELECT p.email FROM public.profiles p WHERE p.id = (select auth.uid())))
            );
    END IF;

    IF to_regclass('public.user_onboarding') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can read own onboarding" ON public.user_onboarding;
        CREATE POLICY "Users can read own onboarding"
            ON public.user_onboarding FOR SELECT
            TO authenticated
            USING ((select auth.uid()) = user_id);

        DROP POLICY IF EXISTS "Users can insert own onboarding" ON public.user_onboarding;
        CREATE POLICY "Users can insert own onboarding"
            ON public.user_onboarding FOR INSERT
            TO authenticated
            WITH CHECK ((select auth.uid()) = user_id);

        DROP POLICY IF EXISTS "Users can update own onboarding" ON public.user_onboarding;
        CREATE POLICY "Users can update own onboarding"
            ON public.user_onboarding FOR UPDATE
            TO authenticated
            USING ((select auth.uid()) = user_id)
            WITH CHECK ((select auth.uid()) = user_id);
    END IF;

    IF to_regclass('public.institutional_access_requests') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can view own request" ON public.institutional_access_requests;
        CREATE POLICY "Users can view own request"
            ON public.institutional_access_requests FOR SELECT
            TO authenticated
            USING (LOWER(email) = LOWER(((select auth.jwt()) ->> 'email'::text)));
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 5. Governance Note — institutional_approval_configs seed (DB-8)
--    Do NOT re-run `ON CONFLICT (role) DO UPDATE` from legacy migration scripts,
--    as it overwrites live authorized_approver_emails. For fresh installs, prefer:
--
--    INSERT INTO public.institutional_approval_configs (role, role_label, authorized_approver_emails, allowed_email_domains, auto_approve_domains, notification_email)
--    VALUES ('municipal', 'Municipal Corporation', ARRAY['<approved-official-email>'], ARRAY[]::TEXT[], FALSE, NULL)
--    ON CONFLICT (role) DO NOTHING;
-- ------------------------------------------------------------------------------

-- ------------------------------------------------------------------------------
-- 6. OPTIONAL (COMMENTED OUT) — Provenance Columns for DB-10
--    Enable in a future approved migration once station ingestion is wired.
-- ------------------------------------------------------------------------------
-- ALTER TABLE public.weather_observations
--     ADD COLUMN IF NOT EXISTS station_id VARCHAR(64) DEFAULT NULL,
--     ADD COLUMN IF NOT EXISTS model_run_at TIMESTAMPTZ DEFAULT NULL;
--
-- ALTER TABLE public.ward_risk_snapshots
--     ADD COLUMN IF NOT EXISTS is_modelled BOOLEAN NOT NULL DEFAULT TRUE,
--     ADD COLUMN IF NOT EXISTS basis_source VARCHAR(100) DEFAULT NULL;

-- ------------------------------------------------------------------------------
-- 7. OPTIONAL MANUAL RUNBOOK (COMMENTED OUT — NEVER AUTO-EXECUTED)
--    Safe Archive-Then-Delete for Legacy `DEMO_IMPORT` Seed Rows
--    Pre-conditions:
--      1. Full `pg_dump` / PITR backup completed.
--      2. Confirm zero real operational records reference demo ward/action IDs.
--      3. Run SELECT counts first inside a transaction and inspect before COMMIT.
-- ------------------------------------------------------------------------------
-- BEGIN;
--
-- -- Step A: Read-only counts (verify before archiving/deleting)
-- SELECT 'municipal_alerts' AS tbl, COUNT(*) FROM public.municipal_alerts WHERE id IN ('al-1','al-2','al-3')
-- UNION ALL SELECT 'municipal_action_queue', COUNT(*) FROM public.municipal_action_queue WHERE id IN ('act-1','act-2','act-3','act-4')
-- UNION ALL SELECT 'civic_protection_assets', COUNT(*) FROM public.civic_protection_assets WHERE legacy_id ~ '^cw-0[1-8]$' AND verified_status = FALSE
-- UNION ALL SELECT 'ward_demographics', COUNT(*) FROM public.ward_demographics WHERE provenance_type = 'DEMO_IMPORT' AND verified_status = FALSE;
--
-- -- Step B: Optional JSONL/table archive before removal
-- -- CREATE TABLE IF NOT EXISTS _archive_demo_alerts AS SELECT * FROM public.municipal_alerts WHERE id IN ('al-1','al-2','al-3');
-- -- CREATE TABLE IF NOT EXISTS _archive_demo_actions AS SELECT * FROM public.municipal_action_queue WHERE id IN ('act-1','act-2','act-3','act-4');
-- -- CREATE TABLE IF NOT EXISTS _archive_demo_assets AS SELECT * FROM public.civic_protection_assets WHERE legacy_id ~ '^cw-0[1-8]$' AND verified_status = FALSE;
-- -- CREATE TABLE IF NOT EXISTS _archive_demo_demographics AS SELECT * FROM public.ward_demographics WHERE provenance_type = 'DEMO_IMPORT' AND verified_status = FALSE;
--
-- -- Step C: Delete ONLY after verifying Step A/B counts and FK references
-- -- DELETE FROM public.municipal_alerts WHERE id IN ('al-1','al-2','al-3');
-- -- DELETE FROM public.municipal_action_queue WHERE id IN ('act-1','act-2','act-3','act-4');
-- -- DELETE FROM public.civic_protection_assets WHERE legacy_id ~ '^cw-0[1-8]$' AND verified_status = FALSE;
-- -- DELETE FROM public.ward_demographics WHERE provenance_type = 'DEMO_IMPORT' AND verified_status = FALSE;
--
-- -- Inspect affected rows; use ROLLBACK if anything looks unexpected.
-- ROLLBACK;
-- -- Replace ROLLBACK with COMMIT only after explicit user approval.
