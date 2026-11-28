-- Migration: 20261123133600_v2_3_migration_1_roles_and_rls
-- Concern: Roles, Table Grants, Auth Bootstrap Functions, and Comprehensive Fail-Closed Row-Level Security
-- Rollback SQL:
--   DROP POLICY IF EXISTS members_select ON public.members;
--   DROP POLICY IF EXISTS members_insert ON public.members;
--   DROP POLICY IF EXISTS members_update ON public.members;
--   DROP POLICY IF EXISTS members_delete ON public.members;
--   DROP POLICY IF EXISTS trainers_select ON public.trainers;
--   DROP POLICY IF EXISTS trainers_insert ON public.trainers;
--   DROP POLICY IF EXISTS trainers_update ON public.trainers;
--   DROP POLICY IF EXISTS trainers_delete ON public.trainers;
--   DROP POLICY IF EXISTS branches_select ON public.branches;
--   DROP POLICY IF EXISTS branches_insert ON public.branches;
--   DROP POLICY IF EXISTS branches_update ON public.branches;
--   DROP POLICY IF EXISTS branches_delete ON public.branches;
--   DROP POLICY IF EXISTS user_gym_accesses_select ON public.user_gym_accesses;
--   DROP POLICY IF EXISTS user_gym_accesses_insert ON public.user_gym_accesses;
--   DROP POLICY IF EXISTS user_gym_accesses_update ON public.user_gym_accesses;
--   DROP POLICY IF EXISTS user_gym_accesses_delete ON public.user_gym_accesses;
--   DROP POLICY IF EXISTS trainer_assignments_select ON public.trainer_assignments;
--   DROP POLICY IF EXISTS trainer_assignments_insert ON public.trainer_assignments;
--   DROP POLICY IF EXISTS trainer_assignments_update ON public.trainer_assignments;
--   DROP POLICY IF EXISTS trainer_assignments_delete ON public.trainer_assignments;
--   DROP POLICY IF EXISTS attendance_records_select ON public.attendance_records;
--   DROP POLICY IF EXISTS attendance_records_insert ON public.attendance_records;
--   DROP POLICY IF EXISTS attendance_records_update ON public.attendance_records;
--   DROP POLICY IF EXISTS attendance_records_delete ON public.attendance_records;
--   DROP POLICY IF EXISTS attendance_devices_select ON public.attendance_devices;
--   DROP POLICY IF EXISTS attendance_devices_insert ON public.attendance_devices;
--   DROP POLICY IF EXISTS attendance_devices_update ON public.attendance_devices;
--   DROP POLICY IF EXISTS attendance_devices_delete ON public.attendance_devices;
--   DROP POLICY IF EXISTS provider_connections_select ON public.provider_connections;
--   DROP POLICY IF EXISTS provider_connections_insert ON public.provider_connections;
--   DROP POLICY IF EXISTS provider_connections_update ON public.provider_connections;
--   DROP POLICY IF EXISTS provider_connections_delete ON public.provider_connections;
--   DROP POLICY IF EXISTS trainer_certifications_select ON public.trainer_certifications;
--   DROP POLICY IF EXISTS trainer_certifications_insert ON public.trainer_certifications;
--   DROP POLICY IF EXISTS trainer_certifications_update ON public.trainer_certifications;
--   DROP POLICY IF EXISTS trainer_certifications_delete ON public.trainer_certifications;
--   DROP POLICY IF EXISTS trainer_specialties_select ON public.trainer_specialties;
--   DROP POLICY IF EXISTS trainer_specialties_insert ON public.trainer_specialties;
--   DROP POLICY IF EXISTS trainer_specialties_update ON public.trainer_specialties;
--   DROP POLICY IF EXISTS trainer_specialties_delete ON public.trainer_specialties;
--   DROP POLICY IF EXISTS invoices_select ON public.invoices;
--   DROP POLICY IF EXISTS invoices_insert ON public.invoices;
--   DROP POLICY IF EXISTS invoices_update ON public.invoices;
--   DROP POLICY IF EXISTS payment_transactions_select ON public.payment_transactions;
--   DROP POLICY IF EXISTS payment_transactions_insert ON public.payment_transactions;
--   DROP POLICY IF EXISTS payment_transactions_update ON public.payment_transactions;
--   DROP POLICY IF EXISTS member_invoices_select ON public.member_invoices;
--   DROP POLICY IF EXISTS member_invoices_insert ON public.member_invoices;
--   DROP POLICY IF EXISTS member_invoices_update ON public.member_invoices;
--   DROP POLICY IF EXISTS member_payments_select ON public.member_payments;
--   DROP POLICY IF EXISTS member_payments_insert ON public.member_payments;
--   DROP POLICY IF EXISTS member_payments_update ON public.member_payments;
--   DROP POLICY IF EXISTS member_subscriptions_select ON public.member_subscriptions;
--   DROP POLICY IF EXISTS member_subscriptions_insert ON public.member_subscriptions;
--   DROP POLICY IF EXISTS member_subscriptions_update ON public.member_subscriptions;
--   DROP POLICY IF EXISTS membership_plans_select ON public.membership_plans;
--   DROP POLICY IF EXISTS membership_plans_insert ON public.membership_plans;
--   DROP POLICY IF EXISTS membership_plans_update ON public.membership_plans;
--   DROP POLICY IF EXISTS membership_plans_delete ON public.membership_plans;
--   DROP POLICY IF EXISTS gyms_select ON public.gyms;
--   DROP FUNCTION IF EXISTS public.auth_lookup_user_by_email(text);
--   DROP FUNCTION IF EXISTS public.auth_get_user_accessible_gyms(text);
--   REVOKE ALL ON ALL TABLES IN SCHEMA public FROM gym_app_user;

-- ============================================================================
-- 1. ASSERT ROLES & PRIVILEGE FOUNDATION
-- ============================================================================

DO $$
BEGIN
  -- Assert gym_app_user exists with NOBYPASSRLS and NOSUPERUSER
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles 
    WHERE rolname = 'gym_app_user' 
      AND rolbypassrls = false 
      AND rolsuper = false
  ) THEN
    RAISE EXCEPTION 'gym_app_user must exist with rolbypassrls=false and rolsuper=false';
  END IF;

  -- Assert gym_admin_user exists with BYPASSRLS and NOSUPERUSER
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles 
    WHERE rolname = 'gym_admin_user' 
      AND rolbypassrls = true 
      AND rolsuper = false
  ) THEN
    RAISE EXCEPTION 'gym_admin_user must exist with rolbypassrls=true and rolsuper=false';
  END IF;
END
$$;

-- Grant schema usage
GRANT USAGE ON SCHEMA public TO gym_app_user, gym_admin_user;

-- Revoke all public / default grants
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, gym_app_user, gym_admin_user;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, gym_app_user, gym_admin_user;
REVOKE ALL ON TABLE public._prisma_migrations FROM PUBLIC, gym_app_user, gym_admin_user;

-- Re-grant privileges per table to gym_app_user (strictly no TRUNCATE / TRIGGER / REFERENCES)
-- Standard CRUD operational tables
GRANT SELECT, INSERT, UPDATE, DELETE ON public.members TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trainers TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.branches TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_gym_accesses TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trainer_assignments TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.attendance_records TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.attendance_devices TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.provider_connections TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trainer_certifications TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trainer_specialties TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.membership_plans TO gym_app_user, gym_admin_user;

-- Read-only / Reference tables for normal runtime
GRANT SELECT ON public.specialties TO gym_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.specialties TO gym_admin_user;

GRANT SELECT ON public.organizations TO gym_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.organizations TO gym_admin_user;

GRANT SELECT, INSERT, UPDATE ON public.gyms TO gym_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gyms TO gym_admin_user;

GRANT SELECT, UPDATE ON public.users TO gym_app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users TO gym_admin_user;

-- Financial tables: strictly NO DELETE permitted to gym_app_user
GRANT SELECT, INSERT, UPDATE ON public.invoices TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE ON public.payment_transactions TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE ON public.member_invoices TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE ON public.member_payments TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE ON public.member_subscriptions TO gym_app_user, gym_admin_user;

-- Audit Log: strictly INSERT and SELECT only (tamper-proof)
GRANT SELECT, INSERT ON public.audit_logs TO gym_app_user, gym_admin_user;

-- Sequences
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gym_app_user, gym_admin_user;

-- ============================================================================
-- 2. AUTH BOOTSTRAP FUNCTIONS (SECURITY DEFINER)
-- ============================================================================

-- Function 1: Lookup user account by email (runs without pre-existing tenant context)
CREATE OR REPLACE FUNCTION public.auth_lookup_user_by_email(lookup_email text)
RETURNS TABLE (
  id text,
  "organizationId" text,
  email text,
  name text,
  "avatarUrl" text,
  "platformRole" text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT 
    u.id,
    u."organizationId",
    u.email,
    u.name,
    u."avatarUrl",
    u."platformRole"::text
  FROM public.users u
  WHERE LOWER(u.email) = LOWER(lookup_email)
  LIMIT 1;
$$;

-- Function 2: List accessible gyms for a user (runs during auth token issuance)
CREATE OR REPLACE FUNCTION public.auth_get_user_accessible_gyms(target_user_id text)
RETURNS TABLE (
  "gymId" text,
  "organizationId" text,
  "gymName" text,
  "gymSlug" text,
  "branchId" text,
  "role" text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT 
    g.id AS "gymId",
    g."organizationId",
    g.name AS "gymName",
    g.slug AS "gymSlug",
    uga."branchId",
    uga.role::text AS "role"
  FROM public.user_gym_accesses uga
  JOIN public.gyms g ON g.id = uga."gymId"
  WHERE uga."userId" = target_user_id;
$$;

-- Restrict function execution
REVOKE ALL ON FUNCTION public.auth_lookup_user_by_email(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.auth_get_user_accessible_gyms(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(text) TO gym_app_user, gym_admin_user;
GRANT EXECUTE ON FUNCTION public.auth_get_user_accessible_gyms(text) TO gym_app_user, gym_admin_user;

-- ============================================================================
-- 3. REMOVE LEGACY BYPASS POLICIES
-- ============================================================================

DROP POLICY IF EXISTS member_tenant_isolation_policy ON public.members;
DROP POLICY IF EXISTS trainer_tenant_isolation_policy ON public.trainers;
DROP POLICY IF EXISTS attendance_tenant_isolation_policy ON public.attendance_records;
DROP POLICY IF EXISTS subscription_tenant_isolation_policy ON public.member_subscriptions;
DROP POLICY IF EXISTS invoice_tenant_isolation_policy ON public.member_invoices;

-- ============================================================================
-- 4. ENABLE & FORCE RLS ON ALL TENANT-BEARING TABLES
-- ============================================================================

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members FORCE ROW LEVEL SECURITY;

ALTER TABLE public.trainers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainers FORCE ROW LEVEL SECURITY;

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches FORCE ROW LEVEL SECURITY;

ALTER TABLE public.user_gym_accesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_gym_accesses FORCE ROW LEVEL SECURITY;

ALTER TABLE public.trainer_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainer_assignments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records FORCE ROW LEVEL SECURITY;

ALTER TABLE public.attendance_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_devices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.provider_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_connections FORCE ROW LEVEL SECURITY;

ALTER TABLE public.trainer_certifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainer_certifications FORCE ROW LEVEL SECURITY;

ALTER TABLE public.trainer_specialties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainer_specialties FORCE ROW LEVEL SECURITY;

ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plans FORCE ROW LEVEL SECURITY;

ALTER TABLE public.member_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.member_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.member_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_payments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.gyms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gyms FORCE ROW LEVEL SECURITY;

-- ============================================================================
-- 5. PER-COMMAND FAIL-CLOSED ROW-LEVEL SECURITY POLICIES
-- ============================================================================

-- MEMBERS
CREATE POLICY members_select ON public.members
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY members_insert ON public.members
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY members_update ON public.members
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY members_delete ON public.members
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- TRAINERS
CREATE POLICY trainers_select ON public.trainers
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY trainers_insert ON public.trainers
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY trainers_update ON public.trainers
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY trainers_delete ON public.trainers
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- BRANCHES
CREATE POLICY branches_select ON public.branches
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY branches_insert ON public.branches
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY branches_update ON public.branches
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY branches_delete ON public.branches
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- USER_GYM_ACCESSES
CREATE POLICY user_gym_accesses_select ON public.user_gym_accesses
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY user_gym_accesses_insert ON public.user_gym_accesses
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY user_gym_accesses_update ON public.user_gym_accesses
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY user_gym_accesses_delete ON public.user_gym_accesses
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- TRAINER_ASSIGNMENTS
CREATE POLICY trainer_assignments_select ON public.trainer_assignments
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY trainer_assignments_insert ON public.trainer_assignments
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY trainer_assignments_update ON public.trainer_assignments
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY trainer_assignments_delete ON public.trainer_assignments
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- ATTENDANCE_RECORDS
CREATE POLICY attendance_records_select ON public.attendance_records
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY attendance_records_insert ON public.attendance_records
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY attendance_records_update ON public.attendance_records
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY attendance_records_delete ON public.attendance_records
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- ATTENDANCE_DEVICES
CREATE POLICY attendance_devices_select ON public.attendance_devices
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY attendance_devices_insert ON public.attendance_devices
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY attendance_devices_update ON public.attendance_devices
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY attendance_devices_delete ON public.attendance_devices
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- PROVIDER_CONNECTIONS
CREATE POLICY provider_connections_select ON public.provider_connections
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY provider_connections_insert ON public.provider_connections
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY provider_connections_update ON public.provider_connections
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY provider_connections_delete ON public.provider_connections
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- MEMBERSHIP_PLANS
CREATE POLICY membership_plans_select ON public.membership_plans
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY membership_plans_insert ON public.membership_plans
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY membership_plans_update ON public.membership_plans
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY membership_plans_delete ON public.membership_plans
  FOR DELETE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- MEMBER_SUBSCRIPTIONS
CREATE POLICY member_subscriptions_select ON public.member_subscriptions
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY member_subscriptions_insert ON public.member_subscriptions
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY member_subscriptions_update ON public.member_subscriptions
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- MEMBER_INVOICES
CREATE POLICY member_invoices_select ON public.member_invoices
  FOR SELECT USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY member_invoices_insert ON public.member_invoices
  FOR INSERT WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));
CREATE POLICY member_invoices_update ON public.member_invoices
  FOR UPDATE USING ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''))
  WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id', true), ''));

-- JOIN-BASED: TRAINER_CERTIFICATIONS (via trainers.gymId)
CREATE POLICY trainer_certifications_select ON public.trainer_certifications
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY trainer_certifications_insert ON public.trainer_certifications
  FOR INSERT WITH CHECK (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY trainer_certifications_update ON public.trainer_certifications
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY trainer_certifications_delete ON public.trainer_certifications
  FOR DELETE USING (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));

-- JOIN-BASED: TRAINER_SPECIALTIES (via trainers.gymId)
CREATE POLICY trainer_specialties_select ON public.trainer_specialties
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY trainer_specialties_insert ON public.trainer_specialties
  FOR INSERT WITH CHECK (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY trainer_specialties_update ON public.trainer_specialties
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY trainer_specialties_delete ON public.trainer_specialties
  FOR DELETE USING (EXISTS (
    SELECT 1 FROM public.trainers t 
    WHERE t.id = "trainerId" 
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));

-- JOIN-BASED: MEMBER_PAYMENTS (via member_invoices.gymId)
CREATE POLICY member_payments_select ON public.member_payments
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.member_invoices mi 
    WHERE mi.id = "memberInvoiceId" 
      AND mi."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY member_payments_insert ON public.member_payments
  FOR INSERT WITH CHECK (EXISTS (
    SELECT 1 FROM public.member_invoices mi 
    WHERE mi.id = "memberInvoiceId" 
      AND mi."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));
CREATE POLICY member_payments_update ON public.member_payments
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM public.member_invoices mi 
    WHERE mi.id = "memberInvoiceId" 
      AND mi."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.member_invoices mi 
    WHERE mi.id = "memberInvoiceId" 
      AND mi."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
  ));

-- INVOICES (Gym-scoped or Org-level platform invoice)
CREATE POLICY invoices_select ON public.invoices
  FOR SELECT USING (
    ("gymId" IS NOT NULL AND "gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
    ("gymId" IS NULL AND "organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
  );
CREATE POLICY invoices_insert ON public.invoices
  FOR INSERT WITH CHECK (
    ("gymId" IS NOT NULL AND "gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
    ("gymId" IS NULL AND "organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
  );
CREATE POLICY invoices_update ON public.invoices
  FOR UPDATE USING (
    ("gymId" IS NOT NULL AND "gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
    ("gymId" IS NULL AND "organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
  )
  WITH CHECK (
    ("gymId" IS NOT NULL AND "gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
    ("gymId" IS NULL AND "organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
  );

-- JOIN-BASED: PAYMENT_TRANSACTIONS (via invoices.gymId or invoices.organizationId)
CREATE POLICY payment_transactions_select ON public.payment_transactions
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.invoices i 
    WHERE i.id = "invoiceId" 
      AND (
        (i."gymId" IS NOT NULL AND i."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
        (i."gymId" IS NULL AND i."organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
      )
  ));
CREATE POLICY payment_transactions_insert ON public.payment_transactions
  FOR INSERT WITH CHECK (EXISTS (
    SELECT 1 FROM public.invoices i 
    WHERE i.id = "invoiceId" 
      AND (
        (i."gymId" IS NOT NULL AND i."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
        (i."gymId" IS NULL AND i."organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
      )
  ));
CREATE POLICY payment_transactions_update ON public.payment_transactions
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM public.invoices i 
    WHERE i.id = "invoiceId" 
      AND (
        (i."gymId" IS NOT NULL AND i."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
        (i."gymId" IS NULL AND i."organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
      )
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.invoices i 
    WHERE i.id = "invoiceId" 
      AND (
        (i."gymId" IS NOT NULL AND i."gymId" = NULLIF(current_setting('app.current_gym_id', true), '')) OR
        (i."gymId" IS NULL AND i."organizationId" = NULLIF(current_setting('app.current_org_id', true), ''))
      )
  ));

-- GYMS (Visible to current gym context or parent organization context)
CREATE POLICY gyms_select ON public.gyms
  FOR SELECT USING (
    id = NULLIF(current_setting('app.current_gym_id', true), '') OR
    "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
  );

