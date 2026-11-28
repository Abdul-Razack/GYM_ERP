-- Migration: 20261123211500_v2_3_batch_a_structural_integrity
-- Concern: Batch A — Safe Structural Integrity, Target Candidate Keys, Check Constraints & Security Hardening
-- Affected Rows:
--   branches: 14 rows (0 null slugs)
--   invoices: 1 row remediated (synthetic test record 'inv_valid_calc')
--   users: 9 rows (0 duplicates)
--   member_subscriptions: 2 rows (0 duplicates)
--   trainer_certifications: 6 rows (0 date violations)
--   trainer_assignments: 0 rows (0 date violations)
--   audit_logs: 11 rows (0 hierarchy violations)
-- Rollback SQL:
--   ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS "chk_invoice_due_date";
--   ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS "chk_invoice_billing_period";
--   ALTER TABLE public.audit_logs DROP CONSTRAINT IF EXISTS "chk_audit_log_hierarchy";
--   ALTER TABLE public.trainer_assignments DROP CONSTRAINT IF EXISTS "chk_trainer_assignment_dates";
--   ALTER TABLE public.trainer_certifications DROP CONSTRAINT IF EXISTS "chk_cert_dates";
--   DROP INDEX IF EXISTS public."uq_trainer_assignment_active";
--   ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_id_gymId_currency_key";
--   ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS "invoices_id_currency_key";
--   ALTER TABLE public.member_subscriptions DROP CONSTRAINT IF EXISTS "member_subscriptions_id_memberId_gymId_key";
--   ALTER TABLE public.users DROP CONSTRAINT IF EXISTS "users_id_organizationId_key";
--   ALTER TABLE public.branches ALTER COLUMN slug DROP NOT NULL;

-- ============================================================================
-- 1. DATA REMEDIATION: Synthetic Test Fixture 'inv_valid_calc'
-- ============================================================================
-- Verified provenance: created by test-integrity.ts (line 421) with identical start/end timestamps.
-- Remediates billing period end to represent a standard 1-month billing interval.
UPDATE public.invoices 
SET "billingPeriodEnd" = "billingPeriodStart" + INTERVAL '1 month' 
WHERE id = 'inv_valid_calc' AND "billingPeriodEnd" <= "billingPeriodStart";

-- ============================================================================
-- 2. BRANCH SLUG INTEGRITY
-- ============================================================================
ALTER TABLE public.branches ALTER COLUMN slug SET NOT NULL;

-- ============================================================================
-- 3. TARGET CANDIDATE KEYS FOR COMPOSITE FOREIGN KEYS
-- ============================================================================
ALTER TABLE public.users ADD CONSTRAINT "users_id_organizationId_key" UNIQUE (id, "organizationId");
ALTER TABLE public.member_subscriptions ADD CONSTRAINT "member_subscriptions_id_memberId_gymId_key" UNIQUE (id, "memberId", "gymId");
ALTER TABLE public.invoices ADD CONSTRAINT "invoices_id_currency_key" UNIQUE (id, currency);
ALTER TABLE public.member_invoices ADD CONSTRAINT "member_invoices_id_gymId_currency_key" UNIQUE (id, "gymId", currency);

-- ============================================================================
-- 4. TRAINER ASSIGNMENT PARTIAL UNIQUE INDEX (OPTION B: MULTI-COACH PERMITTED)
-- ============================================================================
-- Prevents duplicate active assignments of the same coach to the same member.
CREATE UNIQUE INDEX "uq_trainer_assignment_active" 
ON public.trainer_assignments ("trainerId", "memberId") 
WHERE status = 'ACTIVE';

-- ============================================================================
-- 5. RELATIONAL INTEGRITY CHECK CONSTRAINTS (NOT VALID -> VALIDATE)
-- ============================================================================
ALTER TABLE public.trainer_certifications 
ADD CONSTRAINT "chk_cert_dates" 
CHECK ("expiresAt" IS NULL OR "expiresAt" > "issuedAt") NOT VALID;
ALTER TABLE public.trainer_certifications VALIDATE CONSTRAINT "chk_cert_dates";

ALTER TABLE public.trainer_assignments 
ADD CONSTRAINT "chk_trainer_assignment_dates" 
CHECK ("endDate" IS NULL OR "endDate" >= "startDate") NOT VALID;
ALTER TABLE public.trainer_assignments VALIDATE CONSTRAINT "chk_trainer_assignment_dates";

ALTER TABLE public.audit_logs 
ADD CONSTRAINT "chk_audit_log_hierarchy" 
CHECK ("gymId" IS NULL OR "organizationId" IS NOT NULL) NOT VALID;
ALTER TABLE public.audit_logs VALIDATE CONSTRAINT "chk_audit_log_hierarchy";

ALTER TABLE public.invoices 
ADD CONSTRAINT "chk_invoice_billing_period" 
CHECK ("billingPeriodEnd" > "billingPeriodStart") NOT VALID;
ALTER TABLE public.invoices VALIDATE CONSTRAINT "chk_invoice_billing_period";

ALTER TABLE public.invoices 
ADD CONSTRAINT "chk_invoice_due_date" 
CHECK ("dueDate" >= "billingPeriodStart") NOT VALID;
ALTER TABLE public.invoices VALIDATE CONSTRAINT "chk_invoice_due_date";

-- ============================================================================
-- 6. SECURITY HARDENING: Revoke Public Access on Auth Function
-- ============================================================================
REVOKE EXECUTE ON FUNCTION public.auth_resolve_device_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_resolve_device_tenant(text) TO gym_app_user, gym_admin_user;
