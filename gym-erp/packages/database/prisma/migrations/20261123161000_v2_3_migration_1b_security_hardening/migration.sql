-- ==============================================================================
-- GYMERP V2.3 — MIGRATION 1b: SECURITY HARDENING
-- ==============================================================================
-- Purpose:
--   1. Enforce Column-Level GRANTs:
--      - gym_app_user may UPDATE only profile columns on users (name, avatarUrl, updatedAt).
--        Prevents updating platformRole, organizationId, email, status, disabledAt.
--      - gym_app_user may UPDATE only profile columns on gyms (name, description, logoUrl, phone, email, address, timezone, updatedAt).
--      - gym_app_user INSERT on gyms revoked (restricted to gym_admin_user only).
--   2. Dedicated Minimal Role for Auth Bootstrap & Webhook Resolution:
--      - Creates gym_auth_definer (NOLOGIN, BYPASSRLS, non-superuser).
--      - Owns auth_lookup_user_by_email, auth_get_user_accessible_gyms, and auth_resolve_device_tenant.
--      - Bounds SECURITY DEFINER execution to narrow read-only queries with search_path = pg_catalog, pg_temp.
--   3. Row-Level Security on Users Table:
--      - Enables and forces RLS on users.
--      - Direct SELECT and UPDATE filtered to "organizationId" = NULLIF(current_setting('app.current_org_id', true), '').
--   4. Mismatched Gym / Organization Hardening on Gyms Table:
--      - Strengthens gyms RLS policy to strictly enforce that when both app.current_gym_id
--        and app.current_org_id are supplied, gym.organizationId MUST match app.current_org_id.
-- ==============================================================================
-- ROLLBACK SCRIPT:
--   DROP POLICY IF EXISTS users_update ON public.users;
--   DROP POLICY IF EXISTS users_select ON public.users;
--   ALTER TABLE public.users DISABLE ROW LEVEL SECURITY;
--   DROP POLICY IF EXISTS gyms_update ON public.gyms;
--   DROP POLICY IF EXISTS gyms_select ON public.gyms;
--   CREATE POLICY gyms_select ON public.gyms FOR SELECT USING (
--     id = NULLIF(current_setting('app.current_gym_id', true), '') OR
--     "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
--   );
--   CREATE POLICY gyms_update ON public.gyms FOR UPDATE USING (
--     id = NULLIF(current_setting('app.current_gym_id', true), '') OR
--     "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
--   );
--   DROP FUNCTION IF EXISTS public.auth_resolve_device_tenant(text);
--   ALTER FUNCTION public.auth_lookup_user_by_email(text) OWNER TO "abdul-razack-a";
--   ALTER FUNCTION public.auth_get_user_accessible_gyms(text) OWNER TO "abdul-razack-a";
--   REVOKE ALL ON ALL TABLES IN SCHEMA public FROM gym_auth_definer;
--   DROP ROLE IF EXISTS gym_auth_definer;
--   REVOKE UPDATE ON public.users FROM gym_app_user;
--   GRANT UPDATE ON public.users TO gym_app_user;
--   REVOKE UPDATE ON public.gyms FROM gym_app_user;
--   GRANT UPDATE ON public.gyms TO gym_app_user;
--   GRANT INSERT ON public.gyms TO gym_app_user;
-- ==============================================================================

-- 1. Create Dedicated Minimal Role: gym_auth_definer
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gym_auth_definer') THEN
    CREATE ROLE gym_auth_definer WITH NOLOGIN BYPASSRLS;
  END IF;
END
$$;

-- Grant minimal necessary read-only privileges to gym_auth_definer
GRANT USAGE ON SCHEMA public TO gym_auth_definer;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM gym_auth_definer;
GRANT SELECT (id, "organizationId", email, name, "avatarUrl", "platformRole") ON public.users TO gym_auth_definer;
GRANT SELECT ("userId", "gymId", "branchId", role) ON public.user_gym_accesses TO gym_auth_definer;
GRANT SELECT (id, "organizationId", name, slug) ON public.gyms TO gym_auth_definer;
GRANT SELECT (id, "gymId", "branchId", "webhookPath") ON public.attendance_devices TO gym_auth_definer;

-- 2. Auth Bootstrap Functions: Schema-Qualified, Minimal Output & Minimal Owner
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
SET search_path TO 'pg_catalog', 'pg_temp'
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

CREATE OR REPLACE FUNCTION public.auth_get_user_accessible_gyms(target_user_id text)
RETURNS TABLE (
  "gymId" text,
  "organizationId" text,
  "gymName" text,
  "gymSlug" text,
  "branchId" text,
  role text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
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

-- 3. Narrow Webhook Tenant Resolution Function
CREATE OR REPLACE FUNCTION public.auth_resolve_device_tenant(p_webhook_path text)
RETURNS TABLE (
  "deviceId" text,
  "gymId" text,
  "branchId" text,
  "organizationId" text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT 
    ad.id AS "deviceId",
    ad."gymId",
    ad."branchId",
    g."organizationId"
  FROM public.attendance_devices ad
  JOIN public.gyms g ON g.id = ad."gymId"
  WHERE ad."webhookPath" = p_webhook_path
  LIMIT 1;
$$;

-- Transfer ownership of SECURITY DEFINER functions to minimal non-login role
ALTER FUNCTION public.auth_lookup_user_by_email(text) OWNER TO gym_auth_definer;
ALTER FUNCTION public.auth_get_user_accessible_gyms(text) OWNER TO gym_auth_definer;
ALTER FUNCTION public.auth_resolve_device_tenant(text) OWNER TO gym_auth_definer;

-- Grant execution to runtime application role
GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_email(text) TO gym_app_user;
GRANT EXECUTE ON FUNCTION public.auth_get_user_accessible_gyms(text) TO gym_app_user;
GRANT EXECUTE ON FUNCTION public.auth_resolve_device_tenant(text) TO gym_app_user;

-- 4. Column-Level GRANTs: Users Table
REVOKE UPDATE ON public.users FROM gym_app_user;
GRANT UPDATE (name, "avatarUrl", "updatedAt") ON public.users TO gym_app_user;

-- 5. Column-Level GRANTs & INSERT Restriction: Gyms Table
REVOKE UPDATE ON public.gyms FROM gym_app_user;
GRANT UPDATE (name, description, "logoUrl", phone, email, address, timezone, "updatedAt") ON public.gyms TO gym_app_user;

REVOKE INSERT ON public.gyms FROM gym_app_user;
GRANT INSERT ON public.gyms TO gym_admin_user;

-- 6. Row-Level Security on Users Table
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_select ON public.users;
CREATE POLICY users_select ON public.users
FOR SELECT USING (
  "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
);

DROP POLICY IF EXISTS users_update ON public.users;
CREATE POLICY users_update ON public.users
FOR UPDATE
USING (
  "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
)
WITH CHECK (
  "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
);

-- 7. Strengthen Gyms RLS Policy (Strict Mismatched Gym/Org Rejection)
DROP POLICY IF EXISTS gyms_select ON public.gyms;
CREATE POLICY gyms_select ON public.gyms
FOR SELECT USING (
  (
    NULLIF(current_setting('app.current_gym_id', true), '') IS NOT NULL
    AND id = NULLIF(current_setting('app.current_gym_id', true), '')
    AND (
      NULLIF(current_setting('app.current_org_id', true), '') IS NULL
      OR "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
    )
  )
  OR
  (
    NULLIF(current_setting('app.current_gym_id', true), '') IS NULL
    AND "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
  )
);

DROP POLICY IF EXISTS gyms_update ON public.gyms;
CREATE POLICY gyms_update ON public.gyms
FOR UPDATE
USING (
  id = NULLIF(current_setting('app.current_gym_id', true), '')
  AND (
    NULLIF(current_setting('app.current_org_id', true), '') IS NULL
    OR "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
  )
)
WITH CHECK (
  id = NULLIF(current_setting('app.current_gym_id', true), '')
  AND (
    NULLIF(current_setting('app.current_org_id', true), '') IS NULL
    OR "organizationId" = NULLIF(current_setting('app.current_org_id', true), '')
  )
);

