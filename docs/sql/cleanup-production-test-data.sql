-- Dry-run cleanup script for test data created by database integrity verification scripts.
-- Safety:
--   1. Always take a pg_dump backup before running against any shared/production database.
--   2. Runs inside a single transaction ending in ROLLBACK by default.
--   3. Run first as-is to inspect the affected counts, verify zero unintended rows match,
--      and ONLY THEN replace the final ROLLBACK; with COMMIT;.

BEGIN;

-- Preview matching organizations before deletion.
SELECT id, name, slug, email, "createdAt"
FROM public.organizations
WHERE slug LIKE 'org-rls-a-%'
   OR slug LIKE 'org-rls-b-%'
   OR slug LIKE 'ev-org-a-%'
   OR slug LIKE 'ev-org-b-%'
   OR slug LIKE 'audit-org-a-%'
   OR slug LIKE 'audit-org-b-%'
   OR slug LIKE 'norm-org-a-%'
   OR slug LIKE 'norm-org-b-%'
   OR slug LIKE 'ba-org-%'
   OR slug LIKE 'bb-org-%'
   OR slug LIKE 'bc-org-%'
   OR slug LIKE 'pay-org-%'
   OR slug LIKE 'race-org-%'
   OR slug LIKE 'apex-fitness-%'
   OR slug LIKE 'titan-gyms-%'
ORDER BY "createdAt";

CREATE TEMP TABLE _cleanup_org_ids ON COMMIT DROP AS
SELECT id
FROM public.organizations
WHERE slug LIKE 'org-rls-a-%'
   OR slug LIKE 'org-rls-b-%'
   OR slug LIKE 'ev-org-a-%'
   OR slug LIKE 'ev-org-b-%'
   OR slug LIKE 'audit-org-a-%'
   OR slug LIKE 'audit-org-b-%'
   OR slug LIKE 'norm-org-a-%'
   OR slug LIKE 'norm-org-b-%'
   OR slug LIKE 'ba-org-%'
   OR slug LIKE 'bb-org-%'
   OR slug LIKE 'bc-org-%'
   OR slug LIKE 'pay-org-%'
   OR slug LIKE 'race-org-%'
   OR slug LIKE 'apex-fitness-%'
   OR slug LIKE 'titan-gyms-%';

CREATE TEMP TABLE _cleanup_gym_ids ON COMMIT DROP AS
SELECT id
FROM public.gyms
WHERE "organizationId" IN (SELECT id FROM _cleanup_org_ids);

CREATE TEMP TABLE _cleanup_user_ids ON COMMIT DROP AS
SELECT id
FROM public.users
WHERE "organizationId" IN (SELECT id FROM _cleanup_org_ids)
   OR email LIKE 'ev-super-%@example.com';

-- Temporarily disable the immutable audit-log trigger so test audit rows can be removed cleanly.
ALTER TABLE public.audit_logs DISABLE TRIGGER trg_audit_logs_immutable;

DELETE FROM public.audit_logs
WHERE "organizationId" IN (SELECT id FROM _cleanup_org_ids)
   OR "gymId" IN (SELECT id FROM _cleanup_gym_ids)
   OR "userId" IN (SELECT id FROM _cleanup_user_ids);

DELETE FROM public.payment_transactions
WHERE "invoiceId" IN (
  SELECT id FROM public.invoices
  WHERE "organizationId" IN (SELECT id FROM _cleanup_org_ids)
     OR "gymId" IN (SELECT id FROM _cleanup_gym_ids)
);

DELETE FROM public.invoices
WHERE "organizationId" IN (SELECT id FROM _cleanup_org_ids)
   OR "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.member_payments
WHERE "memberInvoiceId" IN (
  SELECT id FROM public.member_invoices
  WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
);

DELETE FROM public.member_invoices
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.member_invoice_sequences
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.attendance_records
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
   OR "memberId" IN (
     SELECT id FROM public.members WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
   );

DELETE FROM public.attendance_devices
WHERE "branchId" IN (
  SELECT id FROM public.branches WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
);

DELETE FROM public.trainer_assignments
WHERE "memberId" IN (
    SELECT id FROM public.members WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
  )
   OR "trainerId" IN (
    SELECT id FROM public.trainers WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
  );

DELETE FROM public.subscription_freezes
WHERE "subscriptionId" IN (
  SELECT ms.id
  FROM public.member_subscriptions ms
  WHERE ms."memberId" IN (
      SELECT id FROM public.members WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
    )
     OR ms."branchId" IN (
      SELECT id FROM public.branches WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
    )
);

DELETE FROM public.member_subscriptions
WHERE "memberId" IN (
    SELECT id FROM public.members WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
  )
   OR "branchId" IN (
    SELECT id FROM public.branches WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
  );

DELETE FROM public.membership_plan_versions
WHERE "planId" IN (
  SELECT id FROM public.membership_plans WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
);

DELETE FROM public.membership_plans
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.members
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.trainer_certifications
WHERE "trainerId" IN (
  SELECT id FROM public.trainers WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
);

DELETE FROM public.trainer_specialties
WHERE "trainerId" IN (
  SELECT id FROM public.trainers WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
);

DELETE FROM public.trainers
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.provider_connections
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.user_gym_accesses
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids)
   OR "userId" IN (SELECT id FROM _cleanup_user_ids);

DELETE FROM public.branches
WHERE "gymId" IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.gyms
WHERE id IN (SELECT id FROM _cleanup_gym_ids);

DELETE FROM public.users
WHERE id IN (SELECT id FROM _cleanup_user_ids);

DELETE FROM public.organizations
WHERE id IN (SELECT id FROM _cleanup_org_ids);

ALTER TABLE public.audit_logs ENABLE TRIGGER trg_audit_logs_immutable;

-- Remove obsolete test trigger/function if any older DB still has it.
DROP TRIGGER IF EXISTS trg_test_payment_reconcile ON public.payment_transactions;
DROP FUNCTION IF EXISTS public.test_reconcile_invoice_payment();

SELECT
  (SELECT count(*) FROM _cleanup_org_ids) AS matched_organizations,
  (SELECT count(*) FROM _cleanup_gym_ids) AS matched_gyms,
  (SELECT count(*) FROM _cleanup_user_ids) AS matched_users;

-- Dry-run default: rolls back all changes until verified and replaced with COMMIT;.
ROLLBACK;
