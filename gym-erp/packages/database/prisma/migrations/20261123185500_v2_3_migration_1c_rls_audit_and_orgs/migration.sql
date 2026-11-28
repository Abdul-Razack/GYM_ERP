-- Migration: 20261123185500_v2_3_migration_1c_rls_audit_and_orgs
-- Concern: Row-Level Security enablement and tenant isolation policies for audit_logs and organizations (SEC-01 & SEC-02)
-- Affected Rows:
--   audit_logs: 9 rows
--   organizations: 14 rows
-- Rollback SQL:
--   DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;
--   DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
--   ALTER TABLE public.audit_logs NO FORCE ROW LEVEL SECURITY;
--   ALTER TABLE public.audit_logs DISABLE ROW LEVEL SECURITY;
--   DROP POLICY IF EXISTS organizations_select ON public.organizations;
--   ALTER TABLE public.organizations NO FORCE ROW LEVEL SECURITY;
--   ALTER TABLE public.organizations DISABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 1. ROW-LEVEL SECURITY: organizations (SEC-02)
-- ============================================================================

-- Enable and force RLS on organizations
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;

-- Drop existing policies if any
DROP POLICY IF EXISTS organizations_select ON public.organizations;

-- Fail-closed SELECT policy: scoped strictly to authenticated tenant org
CREATE POLICY organizations_select ON public.organizations
FOR SELECT USING (
  id = NULLIF(current_setting('app.current_org_id', true), '')
);

-- Note: gym_app_user already has only SELECT on organizations.
-- gym_admin_user possesses rolbypassrls = true for platform maintenance.

-- ============================================================================
-- 2. ROW-LEVEL SECURITY: audit_logs (SEC-01)
-- ============================================================================

-- Enable and force RLS on audit_logs
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

-- Drop existing policies if any
DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_insert ON public.audit_logs;

-- Dual-tenant fail-closed SELECT policy:
-- 1. Gym-scoped session: reads logs for active gym that match tenant org
-- 2. Org-scoped session (app.current_gym_id is null/empty): reads all logs for active org
CREATE POLICY audit_logs_select ON public.audit_logs
FOR SELECT USING (
  (
    NULLIF(current_setting('app.current_gym_id', true), '') IS NOT NULL
    AND "gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
    AND (
      NULLIF(current_setting('app.current_org_id', true), '') IS NULL
      OR "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
    )
  )
  OR
  (
    NULLIF(current_setting('app.current_gym_id', true), '') IS NULL
    AND NULLIF(current_setting('app.current_org_id', true), '') IS NOT NULL
    AND "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
  )
);

-- Append-only INSERT policy with tenant check:
-- Enforces that gym_app_user can only insert audit logs bound to their active tenant context,
-- or system logs with both gymId and organizationId as NULL.
CREATE POLICY audit_logs_insert ON public.audit_logs
FOR INSERT WITH CHECK (
  (
    NULLIF(current_setting('app.current_gym_id', true), '') IS NOT NULL
    AND "gymId" = NULLIF(current_setting('app.current_gym_id', true), '')
    AND (
      NULLIF(current_setting('app.current_org_id', true), '') IS NULL
      OR "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
    )
  )
  OR
  (
    NULLIF(current_setting('app.current_gym_id', true), '') IS NULL
    AND NULLIF(current_setting('app.current_org_id', true), '') IS NOT NULL
    AND "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
  )
  OR
  (
    "gymId" IS NULL AND "organizationId" IS NULL
  )
);

