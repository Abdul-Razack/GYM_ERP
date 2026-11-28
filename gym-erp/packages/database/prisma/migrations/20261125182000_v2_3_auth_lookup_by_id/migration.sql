-- Migration: 20261125182000_v2_3_auth_lookup_by_id
-- Description: Add SECURITY DEFINER auth_lookup_user_by_id(text) for AuthProvider user resolution under strict users RLS.

BEGIN;
SET LOCAL lock_timeout = '5s';

GRANT SELECT (status) ON public.users TO gym_auth_definer;

CREATE OR REPLACE FUNCTION public.auth_lookup_user_by_id(lookup_user_id text)
 RETURNS TABLE(
   id text,
   "organizationId" text,
   email text,
   name text,
   "avatarUrl" text,
   "platformRole" text,
   status text
 )
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT
    u.id,
    u."organizationId",
    u.email,
    u.name,
    u."avatarUrl",
    u."platformRole"::text,
    u.status::text
  FROM public.users u
  WHERE u.id = lookup_user_id
  LIMIT 1;
$function$;

ALTER FUNCTION public.auth_lookup_user_by_id(text) OWNER TO gym_auth_definer;
REVOKE ALL ON FUNCTION public.auth_lookup_user_by_id(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_lookup_user_by_id(text) TO gym_app_user;

COMMIT;

