-- Migration: 20261123213000_v2_3_batch_b_user_tenant_integrity
-- Concern: Batch B — User Status & DisabledAt, Gym-Scoped Member/Trainer User Uniqueness, and MemberStatus Enum Hardening
-- Affected Rows:
--   users: 9 rows (0 date/status conflicts; defaulted to 'ACTIVE', disabledAt NULL)
--   members: 10 rows (0 duplicates, 0 rows with status 'EXPIRED')
--   trainers: 5 rows (0 duplicates)
-- Safe Rollback SQL:
--   DO $$
--   BEGIN
--     IF EXISTS (
--       SELECT "userId" FROM public.members WHERE "userId" IS NOT NULL GROUP BY "userId" HAVING count(*) > 1
--     ) THEN
--       RAISE EXCEPTION 'Cannot rollback: duplicate userId found in public.members across gyms';
--     END IF;
--     IF EXISTS (
--       SELECT "userId" FROM public.trainers WHERE "userId" IS NOT NULL GROUP BY "userId" HAVING count(*) > 1
--     ) THEN
--       RAISE EXCEPTION 'Cannot rollback: duplicate userId found in public.trainers across gyms';
--     END IF;
--   END $$;
--   CREATE TYPE "MemberStatus_rollback" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'EXPIRED');
--   ALTER TABLE public.members ALTER COLUMN status DROP DEFAULT;
--   ALTER TABLE public.members ALTER COLUMN status TYPE "MemberStatus_rollback" USING (status::text::"MemberStatus_rollback");
--   ALTER TABLE public.members ALTER COLUMN status SET DEFAULT 'ACTIVE'::"MemberStatus_rollback";
--   DROP TYPE "MemberStatus";
--   ALTER TYPE "MemberStatus_rollback" RENAME TO "MemberStatus";
--   DROP INDEX IF EXISTS public."trainers_gymId_userId_key";
--   DROP INDEX IF EXISTS public."uq_trainers_gymId_userId";
--   CREATE UNIQUE INDEX "trainers_userId_key" ON public.trainers ("userId");
--   DROP INDEX IF EXISTS public."members_gymId_userId_key";
--   DROP INDEX IF EXISTS public."uq_members_gymId_userId";
--   CREATE UNIQUE INDEX "members_userId_key" ON public.members ("userId");
--   ALTER TABLE public.users DROP CONSTRAINT IF EXISTS "chk_user_disabled_state";
--   ALTER TABLE public.users DROP COLUMN IF EXISTS "disabledAt";
--   ALTER TABLE public.users DROP COLUMN IF EXISTS status;
--   DROP TYPE IF EXISTS "UserStatus";

-- ============================================================================
-- 1. USERS STATUS & DISABLEDAT BIJECTION
-- ============================================================================
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'INACTIVE');

ALTER TABLE public.users 
  ADD COLUMN status "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "disabledAt" timestamp(3) with time zone;

ALTER TABLE public.users 
  ADD CONSTRAINT "chk_user_disabled_state" 
  CHECK ((status = 'INACTIVE') = ("disabledAt" IS NOT NULL)) NOT VALID;

ALTER TABLE public.users VALIDATE CONSTRAINT "chk_user_disabled_state";

-- ============================================================================
-- 2. GYM-SCOPED MEMBER USER UNIQUENESS (REPLACES GLOBAL members_userId_key)
-- ============================================================================
-- Regular composite unique index: permits multiple NULLs (unlinked members)
-- while ensuring a single user account is only linked once per gym.
DROP INDEX IF EXISTS public."members_userId_key";

CREATE UNIQUE INDEX "members_gymId_userId_key" 
ON public.members ("gymId", "userId");

-- ============================================================================
-- 3. GYM-SCOPED TRAINER USER UNIQUENESS (REPLACES GLOBAL trainers_userId_key)
-- ============================================================================
-- Regular composite unique index: permits multiple NULLs (unlinked trainers)
-- while ensuring a single user account is only linked once per gym.
DROP INDEX IF EXISTS public."trainers_userId_key";

CREATE UNIQUE INDEX "trainers_gymId_userId_key" 
ON public.trainers ("gymId", "userId");

-- ============================================================================
-- 4. CLEANUP MEMBERSTATUS ENUM: REMOVE EXPIRED
-- ============================================================================
-- Expiration is derived dynamically from subscription dates; MemberStatus reflects administrative state.
UPDATE public.members SET status = 'INACTIVE' WHERE status::text = 'EXPIRED';

CREATE TYPE "MemberStatus_new" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

ALTER TABLE public.members ALTER COLUMN status DROP DEFAULT;

ALTER TABLE public.members 
  ALTER COLUMN status TYPE "MemberStatus_new" 
  USING (status::text::"MemberStatus_new");

ALTER TABLE public.members ALTER COLUMN status SET DEFAULT 'ACTIVE'::"MemberStatus_new";

DROP TYPE "MemberStatus";
ALTER TYPE "MemberStatus_new" RENAME TO "MemberStatus";
