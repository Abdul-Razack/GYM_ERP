-- Migration: 20261125000000_v2_3_complete_database_normalization
-- Description: Complete 3NF/BCNF Database Normalization for GymERP V2.3
-- Scope:
--   1. Extensions (btree_gist, citext)
--   2. New Normalized Tables (subscription_freezes, membership_plan_versions, member_invoice_sequences)
--   3. Data Backfill & Safe Transition to Plan Versions, Invoices, and Sequences
--   4. Drop Redundant RLS Policies and Obsolete Foreign Keys
--   5. Drop Redundant Foreign Keys and Multi-Tenant Columns (organizationId on child entities, gymId on leaf entities, snapshots)
--   6. Generated Column for Attendance Duration (durationMinutes)
--   7. Normalized Constraints, Reconciled Totals, and Composite Unique Indexes
--   8. Hardened Security Definer Triggers (gym_auth_definer) for Cross-Org, Cross-Gym, Overpayment, and Cumulative Freeze Guards
--   9. Fail-Closed Row-Level Security (RLS) on all Tenant Tables
--  10. Least-Privilege Role Grants

BEGIN;

-- ============================================================================
-- 1. EXTENSIONS
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "btree_gist";
CREATE EXTENSION IF NOT EXISTS "citext";

-- ============================================================================
-- 2. CREATE NEW NORMALIZED TABLES
-- ============================================================================

-- Table: subscription_freezes
CREATE TABLE IF NOT EXISTS public.subscription_freezes (
    id text NOT NULL DEFAULT ('freeze_'::text || substr(md5((random())::text), 1, 16)),
    "subscriptionId" text NOT NULL,
    "startDate" date NOT NULL,
    "endDate" date NOT NULL,
    reason text,
    "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT subscription_freezes_pkey PRIMARY KEY (id),
    CONSTRAINT subscription_freezes_subscriptionId_fkey FOREIGN KEY ("subscriptionId")
        REFERENCES public.member_subscriptions(id) ON DELETE CASCADE,
    CONSTRAINT chk_subscription_freeze_dates CHECK ("endDate" > "startDate"),
    CONSTRAINT subscription_freezes_no_overlap EXCLUDE USING gist (
        "subscriptionId" WITH =,
        daterange("startDate", "endDate") WITH &&
    )
);

-- Table: membership_plan_versions
CREATE TABLE IF NOT EXISTS public.membership_plan_versions (
    id text NOT NULL DEFAULT ('ver_'::text || substr(md5((random())::text), 1, 16)),
    "planId" text NOT NULL,
    version integer NOT NULL,
    name text NOT NULL,
    "durationDays" integer NOT NULL,
    price numeric(10,2) NOT NULL,
    currency text NOT NULL,
    "maxFreezeDays" integer NOT NULL DEFAULT 0,
    "effectiveFrom" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" timestamptz,
    "isActive" boolean NOT NULL DEFAULT true,
    "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT membership_plan_versions_pkey PRIMARY KEY (id),
    CONSTRAINT membership_plan_versions_planId_version_key UNIQUE ("planId", version),
    CONSTRAINT membership_plan_versions_planId_fkey FOREIGN KEY ("planId")
        REFERENCES public.membership_plans(id) ON DELETE RESTRICT,
    CONSTRAINT chk_plan_version_duration CHECK ("durationDays" > 0),
    CONSTRAINT chk_plan_version_price CHECK (price >= 0),
    CONSTRAINT chk_plan_version_currency CHECK (currency IN ('INR','USD','EUR','GBP')),
    CONSTRAINT chk_plan_version_max_freeze CHECK ("maxFreezeDays" >= 0)
);

-- Table: member_invoice_sequences
CREATE TABLE IF NOT EXISTS public.member_invoice_sequences (
    "gymId" text NOT NULL,
    "currentYear" integer NOT NULL,
    "lastNumber" integer NOT NULL DEFAULT 0,
    "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT member_invoice_sequences_pkey PRIMARY KEY ("gymId"),
    CONSTRAINT member_invoice_sequences_gymId_fkey FOREIGN KEY ("gymId")
        REFERENCES public.gyms(id) ON DELETE RESTRICT
);

-- ============================================================================
-- 3. DATA BACKFILL & MIGRATION TO NEW STRUCTURES
-- ============================================================================

-- Backfill code on membership_plans
ALTER TABLE public.membership_plans ADD COLUMN IF NOT EXISTS code text;
UPDATE public.membership_plans SET code = UPPER(REPLACE(name, ' ', '_')) WHERE code IS NULL;
ALTER TABLE public.membership_plans ALTER COLUMN code SET NOT NULL;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'membership_plans_gymId_code_key') THEN
        ALTER TABLE public.membership_plans ADD CONSTRAINT membership_plans_gymId_code_key UNIQUE ("gymId", code);
    END IF;
END $$;

-- Populate membership_plan_versions (version 1) from existing plans
INSERT INTO public.membership_plan_versions (id, "planId", version, name, "durationDays", price, currency, "maxFreezeDays", "effectiveFrom", "effectiveTo", "isActive", "createdAt")
SELECT ('ver_' || substr(md5(id || '_v1'), 1, 16)), id, 1, name, "durationDays", price, currency, "maxFreezeDays", "createdAt", NULL, "isActive", "createdAt"
FROM public.membership_plans
ON CONFLICT ("planId", version) DO NOTHING;

-- Backfill member_subscriptions.planVersionId
ALTER TABLE public.member_subscriptions ADD COLUMN IF NOT EXISTS "planVersionId" text;
UPDATE public.member_subscriptions ms
SET "planVersionId" = mpv.id
FROM public.membership_plan_versions mpv
WHERE mpv."planId" = ms."planId" AND mpv.version = 1 AND ms."planVersionId" IS NULL;
ALTER TABLE public.member_subscriptions ALTER COLUMN "planVersionId" SET NOT NULL;

-- Backfill member_invoices financial breakdown and paidAt
ALTER TABLE public.member_invoices
    ADD COLUMN IF NOT EXISTS "subtotal" numeric(10,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "taxAmount" numeric(10,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "discountAmount" numeric(10,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "totalAmount" numeric(10,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS "paidAt" timestamptz;

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='member_invoices' AND column_name='amount') THEN
        UPDATE public.member_invoices
        SET subtotal = amount, "totalAmount" = amount, "taxAmount" = 0.00, "discountAmount" = 0.00
        WHERE "totalAmount" = 0.00 AND amount > 0;
    END IF;
END $$;

-- Backfill member_payments refundedAmount
ALTER TABLE public.member_payments
    ADD COLUMN IF NOT EXISTS "refundedAmount" numeric(10,2) NOT NULL DEFAULT 0.00;

-- Backfill member_invoice_sequences
INSERT INTO public.member_invoice_sequences ("gymId", "currentYear", "lastNumber", "updatedAt")
SELECT id, EXTRACT(YEAR FROM CURRENT_TIMESTAMP)::integer, 0, CURRENT_TIMESTAMP
FROM public.gyms
ON CONFLICT ("gymId") DO NOTHING;

-- ============================================================================
-- 4. DROP DEPENDENT RLS POLICIES ON MODIFIED TABLES
-- ============================================================================

DROP POLICY IF EXISTS member_subscriptions_select ON public.member_subscriptions;
DROP POLICY IF EXISTS member_subscriptions_insert ON public.member_subscriptions;
DROP POLICY IF EXISTS member_subscriptions_update ON public.member_subscriptions;
DROP POLICY IF EXISTS member_subscriptions_delete ON public.member_subscriptions;

DROP POLICY IF EXISTS attendance_records_select ON public.attendance_records;
DROP POLICY IF EXISTS attendance_records_insert ON public.attendance_records;
DROP POLICY IF EXISTS attendance_records_update ON public.attendance_records;
DROP POLICY IF EXISTS attendance_records_delete ON public.attendance_records;

DROP POLICY IF EXISTS attendance_devices_select ON public.attendance_devices;
DROP POLICY IF EXISTS attendance_devices_insert ON public.attendance_devices;
DROP POLICY IF EXISTS attendance_devices_update ON public.attendance_devices;
DROP POLICY IF EXISTS attendance_devices_delete ON public.attendance_devices;

DROP POLICY IF EXISTS member_invoices_select ON public.member_invoices;
DROP POLICY IF EXISTS member_invoices_insert ON public.member_invoices;
DROP POLICY IF EXISTS member_invoices_update ON public.member_invoices;
DROP POLICY IF EXISTS member_invoices_delete ON public.member_invoices;

DROP POLICY IF EXISTS member_payments_select ON public.member_payments;
DROP POLICY IF EXISTS member_payments_insert ON public.member_payments;
DROP POLICY IF EXISTS member_payments_update ON public.member_payments;
DROP POLICY IF EXISTS member_payments_delete ON public.member_payments;

DROP POLICY IF EXISTS trainer_assignments_select ON public.trainer_assignments;
DROP POLICY IF EXISTS trainer_assignments_insert ON public.trainer_assignments;
DROP POLICY IF EXISTS trainer_assignments_update ON public.trainer_assignments;
DROP POLICY IF EXISTS trainer_assignments_delete ON public.trainer_assignments;

-- ============================================================================
-- 5. DROP OLD FOREIGN KEY CONSTRAINTS (ALL REDUNDANT DEPENDENCIES)
-- ============================================================================

-- member_invoices
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_subscriptionId_gymId_fkey";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_subscriptionId_memberId_gymId_fkey";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_memberId_gymId_fkey";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_gymId_organizationId_fkey";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_organizationId_fkey";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_id_gymId_currency_key";
DROP INDEX IF EXISTS public.member_invoices_organizationId_idx;

-- attendance_records
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_branchId_gymId_fkey";
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_memberId_gymId_fkey";
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_gymId_organizationId_fkey";
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_deviceId_branchId_fkey";
DROP INDEX IF EXISTS public.attendance_records_gymId_idx;

-- attendance_devices
ALTER TABLE public.attendance_devices DROP CONSTRAINT IF EXISTS "attendance_devices_branchId_gymId_fkey";
ALTER TABLE public.attendance_devices DROP CONSTRAINT IF EXISTS "attendance_devices_gymId_fkey";
ALTER TABLE public.attendance_devices DROP CONSTRAINT IF EXISTS "attendance_devices_gymId_identifier_key";
ALTER TABLE public.attendance_devices DROP CONSTRAINT IF EXISTS "attendance_devices_id_branchId_key";
ALTER TABLE public.attendance_devices DROP CONSTRAINT IF EXISTS "attendance_devices_id_branchId_gymId_key";
DROP INDEX IF EXISTS public.attendance_devices_gymId_idx;

-- trainer_assignments
ALTER TABLE public.trainer_assignments DROP CONSTRAINT IF EXISTS "trainer_assignments_trainerId_gymId_fkey";
ALTER TABLE public.trainer_assignments DROP CONSTRAINT IF EXISTS "trainer_assignments_memberId_gymId_fkey";
ALTER TABLE public.trainer_assignments DROP CONSTRAINT IF EXISTS "trainer_assignments_gymId_fkey";
DROP INDEX IF EXISTS public.trainer_assignments_gymId_idx;

-- member_payments
ALTER TABLE public.member_payments DROP CONSTRAINT IF EXISTS "member_payments_gymId_fkey";
DROP INDEX IF EXISTS public.member_payments_gymId_idx;

-- member_subscriptions
ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_gymId_organizationId_fkey";
ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_memberId_gymId_fkey";
ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_planId_gymId_fkey";
ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_branchId_gymId_fkey";
ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_id_gymId_key";
ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_id_gymId_currency_key";
DROP INDEX IF EXISTS public.member_subscriptions_gymId_idx;
DROP INDEX IF EXISTS public.member_subscriptions_organizationId_idx;

-- membership_plans
ALTER TABLE public.membership_plans DROP CONSTRAINT IF EXISTS "membership_plans_gymId_organizationId_fkey";
ALTER TABLE public.membership_plans DROP CONSTRAINT IF EXISTS "membership_plans_id_gymId_key";
DROP INDEX IF EXISTS public.membership_plans_organizationId_idx;

-- members
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS "members_branchId_gymId_fkey";
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS "members_gymId_organizationId_fkey";
DROP INDEX IF EXISTS public.members_organizationId_idx;

-- trainers
ALTER TABLE public.trainers DROP CONSTRAINT IF EXISTS "trainers_gymId_organizationId_fkey";
DROP INDEX IF EXISTS public.trainers_organizationId_idx;

-- provider_connections duplicate index
DROP INDEX IF EXISTS public.provider_connections_branch_level_unique;

-- ============================================================================
-- 6. DROP REDUNDANT COLUMNS
-- ============================================================================

-- member_subscriptions
ALTER TABLE public.member_subscriptions 
    DROP COLUMN IF EXISTS "planNameSnapshot",
    DROP COLUMN IF EXISTS "priceAtPurchase",
    DROP COLUMN IF EXISTS "durationDaysSnapshot",
    DROP COLUMN IF EXISTS "currency",
    DROP COLUMN IF EXISTS "organizationId",
    DROP COLUMN IF EXISTS "gymId",
    DROP COLUMN IF EXISTS "planId";

-- membership_plans
ALTER TABLE public.membership_plans
    DROP COLUMN IF EXISTS "organizationId",
    DROP COLUMN IF EXISTS "durationDays",
    DROP COLUMN IF EXISTS "price",
    DROP COLUMN IF EXISTS "currency",
    DROP COLUMN IF EXISTS "maxFreezeDays";

-- attendance_records
ALTER TABLE public.attendance_records DROP COLUMN IF EXISTS "durationMinutes";
ALTER TABLE public.attendance_records ADD COLUMN "durationMinutes" integer GENERATED ALWAYS AS (
    CASE 
      WHEN "checkOutTime" IS NOT NULL 
      THEN (EXTRACT(EPOCH FROM ("checkOutTime" - "checkInTime")) / 60)::integer 
      ELSE NULL 
    END
) STORED;

ALTER TABLE public.attendance_records 
    DROP COLUMN IF EXISTS "organizationId",
    DROP COLUMN IF EXISTS "gymId";

-- attendance_devices
ALTER TABLE public.attendance_devices ADD COLUMN IF NOT EXISTS "webhookSecret" text NOT NULL DEFAULT 'whsec_placeholder';
ALTER TABLE public.attendance_devices DROP COLUMN IF EXISTS "gymId";

-- member_invoices
ALTER TABLE public.member_invoices DROP COLUMN IF EXISTS amount;
ALTER TABLE public.member_invoices DROP COLUMN IF EXISTS "organizationId";

-- member_payments
ALTER TABLE public.member_payments DROP COLUMN IF EXISTS currency;
ALTER TABLE public.member_payments DROP COLUMN IF EXISTS "gymId";

-- members & trainers
ALTER TABLE public.members DROP COLUMN IF EXISTS "organizationId";
ALTER TABLE public.trainers DROP COLUMN IF EXISTS "organizationId";

-- trainer_assignments
ALTER TABLE public.trainer_assignments DROP COLUMN IF EXISTS "gymId";

-- ============================================================================
-- 7. ADD NEW CLEAN FOREIGN KEYS & CHECK CONSTRAINTS
-- ============================================================================

-- membership_plans
ALTER TABLE public.membership_plans DROP CONSTRAINT IF EXISTS "membership_plans_gymId_fkey";
ALTER TABLE public.membership_plans ADD CONSTRAINT membership_plans_gymId_fkey
    FOREIGN KEY ("gymId") REFERENCES public.gyms(id) ON DELETE RESTRICT;

-- member_subscriptions
ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_planVersionId_fkey";
ALTER TABLE public.member_subscriptions ADD CONSTRAINT member_subscriptions_planVersionId_fkey
    FOREIGN KEY ("planVersionId") REFERENCES public.membership_plan_versions(id) ON DELETE RESTRICT;

ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_memberId_fkey";
ALTER TABLE public.member_subscriptions ADD CONSTRAINT member_subscriptions_memberId_fkey
    FOREIGN KEY ("memberId") REFERENCES public.members(id) ON DELETE RESTRICT;

ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_branchId_fkey";
ALTER TABLE public.member_subscriptions ADD CONSTRAINT member_subscriptions_branchId_fkey
    FOREIGN KEY ("branchId") REFERENCES public.branches(id) ON DELETE RESTRICT;

ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "chk_member_subscription_dates";
ALTER TABLE public.member_subscriptions ADD CONSTRAINT chk_member_subscription_dates
    CHECK ("endDate" > "startDate");

-- members & trainers branch links
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS "members_branchId_fkey";
ALTER TABLE public.members ADD CONSTRAINT members_branchId_fkey
    FOREIGN KEY ("branchId") REFERENCES public.branches(id) ON DELETE RESTRICT;

-- attendance_devices
ALTER TABLE public.attendance_devices DROP CONSTRAINT IF EXISTS "attendance_devices_branchId_fkey";
ALTER TABLE public.attendance_devices ADD CONSTRAINT attendance_devices_branchId_fkey
    FOREIGN KEY ("branchId") REFERENCES public.branches(id) ON DELETE RESTRICT;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_devices_branchId_identifier_key') THEN
        ALTER TABLE public.attendance_devices ADD CONSTRAINT attendance_devices_branchId_identifier_key UNIQUE ("branchId", identifier);
    END IF;
END $$;

-- attendance_records
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_branchId_fkey";
ALTER TABLE public.attendance_records ADD CONSTRAINT attendance_records_branchId_fkey
    FOREIGN KEY ("branchId") REFERENCES public.branches(id) ON DELETE RESTRICT;

ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_memberId_fkey";
ALTER TABLE public.attendance_records ADD CONSTRAINT attendance_records_memberId_fkey
    FOREIGN KEY ("memberId") REFERENCES public.members(id) ON DELETE RESTRICT;

ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_deviceId_fkey";
ALTER TABLE public.attendance_records ADD CONSTRAINT attendance_records_deviceId_fkey
    FOREIGN KEY ("deviceId") REFERENCES public.attendance_devices(id) ON DELETE SET NULL;

-- member_invoices
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_gymId_fkey";
ALTER TABLE public.member_invoices ADD CONSTRAINT member_invoices_gymId_fkey
    FOREIGN KEY ("gymId") REFERENCES public.gyms(id) ON DELETE RESTRICT;

ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_memberId_fkey";
ALTER TABLE public.member_invoices ADD CONSTRAINT member_invoices_memberId_fkey
    FOREIGN KEY ("memberId") REFERENCES public.members(id) ON DELETE RESTRICT;

ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_subscriptionId_fkey";
ALTER TABLE public.member_invoices ADD CONSTRAINT member_invoices_subscriptionId_fkey
    FOREIGN KEY ("subscriptionId") REFERENCES public.member_subscriptions(id) ON DELETE RESTRICT;

ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "chk_member_invoice_positive";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "chk_member_invoice_total_reconciliation";
ALTER TABLE public.member_invoices
    ADD CONSTRAINT chk_member_invoice_subtotal_positive CHECK (subtotal >= 0),
    ADD CONSTRAINT chk_member_invoice_tax_positive CHECK ("taxAmount" >= 0),
    ADD CONSTRAINT chk_member_invoice_discount_positive CHECK ("discountAmount" >= 0),
    ADD CONSTRAINT chk_member_invoice_total_positive CHECK ("totalAmount" >= 0),
    ADD CONSTRAINT chk_member_invoice_total_reconciliation CHECK ("totalAmount" = subtotal + "taxAmount" - "discountAmount");

-- member_payments
ALTER TABLE public.member_payments DROP CONSTRAINT IF EXISTS "member_payments_memberInvoiceId_fkey";
ALTER TABLE public.member_payments ADD CONSTRAINT member_payments_memberInvoiceId_fkey
    FOREIGN KEY ("memberInvoiceId") REFERENCES public.member_invoices(id) ON DELETE RESTRICT;

ALTER TABLE public.member_payments DROP CONSTRAINT IF EXISTS "chk_member_payment_currency_valid";
ALTER TABLE public.member_payments DROP CONSTRAINT IF EXISTS "chk_member_payment_refund";
ALTER TABLE public.member_payments
    ADD CONSTRAINT chk_member_payment_refund CHECK (("refundedAmount" >= 0) AND ("refundedAmount" <= amount));

-- trainer_assignments
ALTER TABLE public.trainer_assignments DROP CONSTRAINT IF EXISTS "trainer_assignments_trainerId_fkey";
ALTER TABLE public.trainer_assignments ADD CONSTRAINT trainer_assignments_trainerId_fkey
    FOREIGN KEY ("trainerId") REFERENCES public.trainers(id) ON DELETE RESTRICT;

ALTER TABLE public.trainer_assignments DROP CONSTRAINT IF EXISTS "trainer_assignments_memberId_fkey";
ALTER TABLE public.trainer_assignments ADD CONSTRAINT trainer_assignments_memberId_fkey
    FOREIGN KEY ("memberId") REFERENCES public.members(id) ON DELETE RESTRICT;

-- ============================================================================
-- 8. INDEXES & SUPPORTING LOOKUPS
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_members_userId ON public.members ("userId") WHERE "userId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_trainers_userId ON public.trainers ("userId") WHERE "userId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_organizationId ON public.users ("organizationId") WHERE "organizationId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_trainer_specialties_specialtyId ON public.trainer_specialties ("specialtyId");
CREATE INDEX IF NOT EXISTS idx_attendance_records_deviceId ON public.attendance_records ("deviceId") WHERE "deviceId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_membership_plan_versions_planId ON public.membership_plan_versions ("planId");
CREATE INDEX IF NOT EXISTS idx_member_subscriptions_planVersionId ON public.member_subscriptions ("planVersionId");
CREATE INDEX IF NOT EXISTS idx_subscription_freezes_subscriptionId ON public.subscription_freezes ("subscriptionId");

-- ============================================================================
-- 9. TRIGGERS AND FUNCTIONS (SECURITY DEFINER, gym_auth_definer)
-- ============================================================================

-- Trigger 1: User Gym Access Organization Consistency
CREATE OR REPLACE FUNCTION public.fn_enforce_user_gym_access_organization()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_user_org text;
    v_gym_org text;
    v_platform_role text;
BEGIN
    SELECT "organizationId", "platformRole" INTO v_user_org, v_platform_role
    FROM public.users WHERE id = NEW."userId";
    IF v_platform_role = 'SUPER_ADMIN' THEN
        RETURN NEW;
    END IF;
    SELECT "organizationId" INTO v_gym_org
    FROM public.gyms WHERE id = NEW."gymId";
    IF v_user_org IS NOT NULL AND v_gym_org IS NOT NULL AND v_user_org <> v_gym_org THEN
        RAISE EXCEPTION 'Cross-organization access rejected: user % (org %) cannot access gym % (org %)',
            NEW."userId", v_user_org, NEW."gymId", v_gym_org USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END; $$;
ALTER FUNCTION public.fn_enforce_user_gym_access_organization() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_enforce_user_gym_access_org ON public.user_gym_accesses;
CREATE TRIGGER trg_enforce_user_gym_access_org
    BEFORE INSERT OR UPDATE OF "userId", "gymId" ON public.user_gym_accesses
    FOR EACH ROW EXECUTE FUNCTION public.fn_enforce_user_gym_access_organization();

-- Trigger 2: Member User Organization Validation
CREATE OR REPLACE FUNCTION public.fn_validate_member_user_organization()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_user_org text;
    v_gym_org text;
BEGIN
    IF NEW."userId" IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT "organizationId" INTO v_user_org FROM public.users WHERE id = NEW."userId";
    SELECT "organizationId" INTO v_gym_org FROM public.gyms WHERE id = NEW."gymId";
    IF v_user_org IS NOT NULL AND v_gym_org IS NOT NULL AND v_user_org <> v_gym_org THEN
        RAISE EXCEPTION 'Member user % (org %) does not belong to Gym % (org %)',
            NEW."userId", v_user_org, NEW."gymId", v_gym_org USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END; $$;
ALTER FUNCTION public.fn_validate_member_user_organization() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_validate_member_user_organization ON public.members;
CREATE TRIGGER trg_validate_member_user_organization
    BEFORE INSERT OR UPDATE OF "userId", "gymId" ON public.members
    FOR EACH ROW EXECUTE FUNCTION public.fn_validate_member_user_organization();

-- Trigger 3: Trainer User Organization Validation
CREATE OR REPLACE FUNCTION public.fn_validate_trainer_user_organization()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_user_org text;
    v_gym_org text;
BEGIN
    IF NEW."userId" IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT "organizationId" INTO v_user_org FROM public.users WHERE id = NEW."userId";
    SELECT "organizationId" INTO v_gym_org FROM public.gyms WHERE id = NEW."gymId";
    IF v_user_org IS NOT NULL AND v_gym_org IS NOT NULL AND v_user_org <> v_gym_org THEN
        RAISE EXCEPTION 'Trainer user % (org %) does not belong to Gym % (org %)',
            NEW."userId", v_user_org, NEW."gymId", v_gym_org USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END; $$;
ALTER FUNCTION public.fn_validate_trainer_user_organization() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_validate_trainer_user_organization ON public.trainers;
CREATE TRIGGER trg_validate_trainer_user_organization
    BEFORE INSERT OR UPDATE OF "userId", "gymId" ON public.trainers
    FOR EACH ROW EXECUTE FUNCTION public.fn_validate_trainer_user_organization();

-- Trigger 4: Trainer Assignments Same-Gym Validation
CREATE OR REPLACE FUNCTION public.fn_check_trainer_assignment_same_gym()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_trainer_gym text;
    v_member_gym text;
BEGIN
    SELECT "gymId" INTO v_trainer_gym FROM public.trainers WHERE id = NEW."trainerId";
    SELECT "gymId" INTO v_member_gym FROM public.members WHERE id = NEW."memberId";
    IF v_trainer_gym IS DISTINCT FROM v_member_gym THEN
        RAISE EXCEPTION 'Trainer % (gym %) and Member % (gym %) belong to different gyms',
            NEW."trainerId", v_trainer_gym, NEW."memberId", v_member_gym USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END; $$;
ALTER FUNCTION public.fn_check_trainer_assignment_same_gym() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_check_trainer_assignment_same_gym ON public.trainer_assignments;
CREATE TRIGGER trg_check_trainer_assignment_same_gym
    BEFORE INSERT OR UPDATE OF "trainerId", "memberId" ON public.trainer_assignments
    FOR EACH ROW EXECUTE FUNCTION public.fn_check_trainer_assignment_same_gym();

-- Trigger 5: Member Payment Reconciliation & Anti-Overpayment
CREATE OR REPLACE FUNCTION public.fn_reconcile_member_payment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_invoice_id text;
    v_total numeric(10,2);
    v_paid numeric(10,2);
BEGIN
    v_invoice_id := COALESCE(NEW."memberInvoiceId", OLD."memberInvoiceId");
    SELECT "totalAmount" INTO v_total FROM public.member_invoices WHERE id = v_invoice_id FOR UPDATE;
    SELECT COALESCE(SUM(amount - "refundedAmount"), 0.00) INTO v_paid
    FROM public.member_payments WHERE "memberInvoiceId" = v_invoice_id AND status = 'SUCCESS';
    IF v_paid > v_total THEN
        RAISE EXCEPTION 'Payment exceeds invoice total: Paid % exceeds Total % on invoice %',
            v_paid, v_total, v_invoice_id USING ERRCODE = 'check_violation';
    END IF;
    IF v_paid = v_total AND v_total > 0 THEN
        UPDATE public.member_invoices SET status = 'PAID', "paidAt" = CURRENT_TIMESTAMP WHERE id = v_invoice_id;
    ELSIF v_paid > 0 THEN
        UPDATE public.member_invoices SET status = 'PARTIALLY_PAID', "paidAt" = NULL WHERE id = v_invoice_id;
    ELSE
        UPDATE public.member_invoices SET status = 'PENDING', "paidAt" = NULL WHERE id = v_invoice_id;
    END IF;
    RETURN NEW;
END; $$;
ALTER FUNCTION public.fn_reconcile_member_payment() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_reconcile_member_payment ON public.member_payments;
CREATE TRIGGER trg_reconcile_member_payment
    AFTER INSERT OR UPDATE OF amount, "refundedAmount", status OR DELETE ON public.member_payments
    FOR EACH ROW EXECUTE FUNCTION public.fn_reconcile_member_payment();

-- Trigger 6: Subscription Freeze Immutability
CREATE OR REPLACE FUNCTION public.fn_check_subscription_freeze_immutability()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NEW."subscriptionId" IS DISTINCT FROM OLD."subscriptionId" THEN
        RAISE EXCEPTION 'subscriptionId is immutable on subscription_freezes' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END; $$;
ALTER FUNCTION public.fn_check_subscription_freeze_immutability() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_subscription_freeze_immutability ON public.subscription_freezes;
CREATE TRIGGER trg_subscription_freeze_immutability
    BEFORE UPDATE ON public.subscription_freezes
    FOR EACH ROW EXECUTE FUNCTION public.fn_check_subscription_freeze_immutability();

-- Trigger 7: Cumulative Freeze Days & Concurrency Locking Trigger
CREATE OR REPLACE FUNCTION public.fn_check_subscription_freeze_cumulative()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_sub RECORD;
  v_total_frozen_days integer;
  v_new_freeze_days integer;
  v_max_freeze_days integer;
BEGIN
  -- Immutability guard: Reject reassigning a freeze to a different subscription
  IF TG_OP = 'UPDATE' AND NEW."subscriptionId" <> OLD."subscriptionId" THEN
    RAISE EXCEPTION 'Subscription freeze cannot be reassigned to a different subscription (subscriptionId is immutable)';
  END IF;

  -- Concurrency control: Lock the parent subscription row to serialize concurrent freeze requests
  SELECT s.id, m."gymId", s."startDate", s."endDate", mpv."maxFreezeDays"
  INTO v_sub
  FROM public.member_subscriptions s
  JOIN public.members m ON s."memberId" = m.id
  JOIN public.membership_plan_versions mpv ON s."planVersionId" = mpv.id
  WHERE s.id = NEW."subscriptionId"
  FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced subscription, member, or plan version does not exist: %', NEW."subscriptionId";
  END IF;

  -- Validate freeze window is strictly within subscription validity period
  IF NEW."startDate" < v_sub."startDate"::date THEN
    RAISE EXCEPTION 'Freeze startDate (%) cannot precede subscription startDate (%)', NEW."startDate", v_sub."startDate"::date;
  END IF;

  IF NEW."endDate" > v_sub."endDate"::date THEN
    RAISE EXCEPTION 'Freeze endDate (%) cannot exceed subscription endDate (%)', NEW."endDate", v_sub."endDate"::date;
  END IF;

  -- Calculate new freeze duration in days (inclusive-start, exclusive-end convention)
  v_new_freeze_days := NEW."endDate" - NEW."startDate";

  -- Calculate existing cumulative freeze days for this subscription (excluding current row on UPDATE)
  SELECT COALESCE(SUM("endDate" - "startDate"), 0)
  INTO v_total_frozen_days
  FROM public.subscription_freezes
  WHERE "subscriptionId" = NEW."subscriptionId"
    AND id <> COALESCE(NEW.id, '');

  -- Safe cumulative limit check (prevent NULL bypass)
  v_max_freeze_days := COALESCE(v_sub."maxFreezeDays", 0);

  IF (v_total_frozen_days + v_new_freeze_days) > v_max_freeze_days THEN
    RAISE EXCEPTION 'Cumulative freeze days (% days) exceeds the plan maximum allowed (% days)',
      (v_total_frozen_days + v_new_freeze_days), v_max_freeze_days;
  END IF;

  RETURN NEW;
END;
$$;
ALTER FUNCTION public.fn_check_subscription_freeze_cumulative() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_check_subscription_freeze_cumulative ON public.subscription_freezes;
CREATE TRIGGER trg_check_subscription_freeze_cumulative
BEFORE INSERT OR UPDATE ON public.subscription_freezes
FOR EACH ROW EXECUTE FUNCTION public.fn_check_subscription_freeze_cumulative();

-- Trigger 8: Subscription Date Mutation Validation Trigger
CREATE OR REPLACE FUNCTION public.fn_validate_subscription_date_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.subscription_freezes f
    WHERE f."subscriptionId" = NEW.id
      AND (f."startDate" < NEW."startDate"::date OR f."endDate" > NEW."endDate"::date)
  ) THEN
    RAISE EXCEPTION 'Cannot modify subscription dates: existing freeze intervals fall outside the new subscription window';
  END IF;

  RETURN NEW;
END;
$$;
ALTER FUNCTION public.fn_validate_subscription_date_change() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_validate_subscription_date_change ON public.member_subscriptions;
CREATE TRIGGER trg_validate_subscription_date_change
BEFORE UPDATE OF "startDate", "endDate" ON public.member_subscriptions
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_subscription_date_change();

-- ============================================================================
-- 10. LEAST PRIVILEGE GRANTS FOR gym_auth_definer ROLE
-- ============================================================================

GRANT SELECT (id, "organizationId") ON public.gyms TO gym_auth_definer;
GRANT SELECT (id, "organizationId", "platformRole") ON public.users TO gym_auth_definer;
GRANT SELECT (id, "gymId") ON public.members TO gym_auth_definer;
GRANT SELECT (id, "gymId") ON public.trainers TO gym_auth_definer;
GRANT SELECT (id, "memberId", "planVersionId", "startDate", "endDate"), UPDATE (id) ON public.member_subscriptions TO gym_auth_definer;
GRANT SELECT (id, "maxFreezeDays") ON public.membership_plan_versions TO gym_auth_definer;
GRANT SELECT (id, "subscriptionId", "startDate", "endDate") ON public.subscription_freezes TO gym_auth_definer;
GRANT SELECT, UPDATE ON public.member_invoices TO gym_auth_definer;
GRANT SELECT ON public.member_payments TO gym_auth_definer;

-- Table and Function execution permissions for application roles
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_freezes TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.membership_plan_versions TO gym_app_user, gym_admin_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_invoice_sequences TO gym_app_user, gym_admin_user;

REVOKE EXECUTE ON FUNCTION public.fn_check_subscription_freeze_cumulative() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.fn_validate_subscription_date_change() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_check_subscription_freeze_cumulative() TO gym_app_user, gym_admin_user;
GRANT EXECUTE ON FUNCTION public.fn_validate_subscription_date_change() TO gym_app_user, gym_admin_user;

-- ============================================================================
-- 11. REVISED ROW-LEVEL SECURITY POLICIES (FAIL-CLOSED)
-- ============================================================================

-- Membership Plan Versions
ALTER TABLE public.membership_plan_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS membership_plan_versions_tenant_isolation ON public.membership_plan_versions;
CREATE POLICY membership_plan_versions_tenant_isolation ON public.membership_plan_versions
FOR ALL TO public
USING (EXISTS (
    SELECT 1 FROM public.membership_plans mp
    WHERE mp.id = membership_plan_versions."planId"
      AND mp."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.membership_plans mp
    WHERE mp.id = membership_plan_versions."planId"
      AND mp."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
));

-- Member Subscriptions
ALTER TABLE public.member_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_subscriptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS member_subscriptions_tenant_isolation ON public.member_subscriptions;
CREATE POLICY member_subscriptions_tenant_isolation ON public.member_subscriptions
FOR ALL TO public
USING (EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.id = member_subscriptions."memberId"
      AND m."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.id = member_subscriptions."memberId"
      AND m."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
));

-- Subscription Freezes
ALTER TABLE public.subscription_freezes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_freezes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscription_freezes_tenant_isolation ON public.subscription_freezes;
CREATE POLICY subscription_freezes_tenant_isolation ON public.subscription_freezes
FOR ALL TO public
USING (EXISTS (
    SELECT 1 FROM public.member_subscriptions ms
    JOIN public.members m ON m.id = ms."memberId"
    WHERE ms.id = subscription_freezes."subscriptionId"
      AND m."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.member_subscriptions ms
    JOIN public.members m ON m.id = ms."memberId"
    WHERE ms.id = subscription_freezes."subscriptionId"
      AND m."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
));

-- Attendance Records
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS attendance_records_tenant_isolation ON public.attendance_records;
CREATE POLICY attendance_records_tenant_isolation ON public.attendance_records
FOR ALL TO public
USING (EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.id = attendance_records."memberId"
      AND m."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.members m
    WHERE m.id = attendance_records."memberId"
      AND m."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
));

-- Attendance Devices
ALTER TABLE public.attendance_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_devices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS attendance_devices_tenant_isolation ON public.attendance_devices;
CREATE POLICY attendance_devices_tenant_isolation ON public.attendance_devices
FOR ALL TO public
USING (EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.id = attendance_devices."branchId"
      AND b."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.branches b
    WHERE b.id = attendance_devices."branchId"
      AND b."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
));

-- Trainer Assignments
ALTER TABLE public.trainer_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainer_assignments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS trainer_assignments_tenant_isolation ON public.trainer_assignments;
CREATE POLICY trainer_assignments_tenant_isolation ON public.trainer_assignments
FOR ALL TO public
USING (EXISTS (
    SELECT 1 FROM public.trainers t
    WHERE t.id = trainer_assignments."trainerId"
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.trainers t
    WHERE t.id = trainer_assignments."trainerId"
      AND t."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
));

-- Member Invoices
ALTER TABLE public.member_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_invoices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS member_invoices_tenant_isolation ON public.member_invoices;
CREATE POLICY member_invoices_tenant_isolation ON public.member_invoices
FOR ALL TO public
USING ("gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text))
WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text));

-- Member Payments
ALTER TABLE public.member_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS member_payments_tenant_isolation ON public.member_payments;
CREATE POLICY member_payments_tenant_isolation ON public.member_payments
FOR ALL TO public
USING (EXISTS (
    SELECT 1 FROM public.member_invoices mi
    WHERE mi.id = member_payments."memberInvoiceId"
      AND mi."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.member_invoices mi
    WHERE mi.id = member_payments."memberInvoiceId"
      AND mi."gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text)
));

-- Member Invoice Sequences
ALTER TABLE public.member_invoice_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_invoice_sequences FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS member_invoice_sequences_tenant_isolation ON public.member_invoice_sequences;
CREATE POLICY member_invoice_sequences_tenant_isolation ON public.member_invoice_sequences
FOR ALL TO public
USING ("gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text))
WITH CHECK ("gymId" = NULLIF(current_setting('app.current_gym_id'::text, true), ''::text));

COMMIT;

