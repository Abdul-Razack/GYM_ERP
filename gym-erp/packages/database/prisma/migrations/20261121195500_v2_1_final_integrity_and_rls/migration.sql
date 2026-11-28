-- ============================================================================
-- Migration: 20261121195500_v2_1_final_integrity_and_rls
-- Description: AuditLog composite FK to Gym, AttendanceDevice gym uniqueness,
--              TrainerCertification renewal uniqueness, ProviderConnection uniqueness,
--              Cross-org access prevention trigger, Immutable audit logs trigger,
--              Currency check constraints, Invoice formula reconciliation,
--              and PostgreSQL Row-Level Security (RLS) enforcement.
-- ============================================================================

-- Step 1: AttendanceDevice & TrainerCertification Schema Unique Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_devices_gymId_identifier_key" 
ON "attendance_devices"("gymId", "identifier");

CREATE UNIQUE INDEX IF NOT EXISTS "trainer_certifications_trainerId_certificationName_issuedAt_key" 
ON "trainer_certifications"("trainerId", "certificationName", "issuedAt");

-- Step 2: AuditLog -> Gym(id, organizationId) Composite Foreign Key
ALTER TABLE "audit_logs" 
DROP CONSTRAINT IF EXISTS "audit_logs_gymId_organizationId_fkey";

ALTER TABLE "audit_logs" 
ADD CONSTRAINT "audit_logs_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") 
ON DELETE SET NULL ON UPDATE CASCADE;

-- Step 3: Provider Connection Uniqueness (Gym-level vs Branch-level)
DROP INDEX IF EXISTS "provider_connections_gym_level_unique";
CREATE UNIQUE INDEX "provider_connections_gym_level_unique"
ON "provider_connections" ("gymId", "providerType")
WHERE "branchId" IS NULL;

DROP INDEX IF EXISTS "provider_connections_branch_level_unique";
CREATE UNIQUE INDEX "provider_connections_branch_level_unique"
ON "provider_connections" ("gymId", "branchId", "providerType")
WHERE "branchId" IS NOT NULL;

-- Step 4: Cross-Organization Access Prevention Trigger on UserGymAccess
CREATE OR REPLACE FUNCTION check_user_gym_access_org_consistency()
RETURNS TRIGGER AS $$
DECLARE
  v_user_org_id TEXT;
  v_gym_org_id TEXT;
BEGIN
  SELECT "organizationId" INTO v_user_org_id FROM "users" WHERE id = NEW."userId";
  SELECT "organizationId" INTO v_gym_org_id FROM "gyms" WHERE id = NEW."gymId";
  
  -- If user belongs to an organization (normal staff/member), gym must belong to the exact same organization
  IF v_user_org_id IS NOT NULL AND v_user_org_id != v_gym_org_id THEN
    RAISE EXCEPTION 'Cross-organization access violation: User % (org %) cannot be granted access to Gym % (org %)',
      NEW."userId", v_user_org_id, NEW."gymId", v_gym_org_id;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_user_gym_access_org_consistency ON "user_gym_accesses";
CREATE TRIGGER trg_user_gym_access_org_consistency
BEFORE INSERT OR UPDATE ON "user_gym_accesses"
FOR EACH ROW
EXECUTE FUNCTION check_user_gym_access_org_consistency();

-- Step 5: Append-Only Immutable Audit Log Trigger
CREATE OR REPLACE FUNCTION prevent_audit_log_modification()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable: UPDATE and DELETE operations are forbidden.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON "audit_logs";
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_modification();

-- Step 6: Currency Validation CHECK Constraints across all financial entities
ALTER TABLE "invoices"
DROP CONSTRAINT IF EXISTS "chk_invoice_currency_valid";
ALTER TABLE "invoices"
ADD CONSTRAINT "chk_invoice_currency_valid"
CHECK ("currency" IN ('INR', 'USD', 'EUR', 'GBP'));

ALTER TABLE "payment_transactions"
DROP CONSTRAINT IF EXISTS "chk_payment_transaction_currency_valid";
ALTER TABLE "payment_transactions"
ADD CONSTRAINT "chk_payment_transaction_currency_valid"
CHECK ("currency" IN ('INR', 'USD', 'EUR', 'GBP'));

ALTER TABLE "member_invoices"
DROP CONSTRAINT IF EXISTS "chk_member_invoice_currency_valid";
ALTER TABLE "member_invoices"
ADD CONSTRAINT "chk_member_invoice_currency_valid"
CHECK ("currency" IN ('INR', 'USD', 'EUR', 'GBP'));

ALTER TABLE "member_payments"
DROP CONSTRAINT IF EXISTS "chk_member_payment_currency_valid";
ALTER TABLE "member_payments"
ADD CONSTRAINT "chk_member_payment_currency_valid"
CHECK ("currency" IN ('INR', 'USD', 'EUR', 'GBP'));

ALTER TABLE "membership_plans"
DROP CONSTRAINT IF EXISTS "chk_membership_plan_currency_valid";
ALTER TABLE "membership_plans"
ADD CONSTRAINT "chk_membership_plan_currency_valid"
CHECK ("currency" IN ('INR', 'USD', 'EUR', 'GBP'));

ALTER TABLE "member_subscriptions"
DROP CONSTRAINT IF EXISTS "chk_member_subscription_currency_valid";
ALTER TABLE "member_subscriptions"
ADD CONSTRAINT "chk_member_subscription_currency_valid"
CHECK ("currency" IN ('INR', 'USD', 'EUR', 'GBP'));

-- Step 7: Invoice Calculation Reconciliation CHECK Constraint
-- totalAmount = ROUND((baseSubscription + neonUsageCost + sanityUsageCost + maintenanceCost) * (1 + markupRate), 2)
ALTER TABLE "invoices"
DROP CONSTRAINT IF EXISTS "chk_invoice_total_reconciliation";
ALTER TABLE "invoices"
ADD CONSTRAINT "chk_invoice_total_reconciliation"
CHECK ("totalAmount" = ROUND(("baseSubscription" + "neonUsageCost" + "sanityUsageCost" + "maintenanceCost") * (1 + "markupRate"), 2));

-- Step 8: Row-Level Security (RLS) on Tenant Tables
ALTER TABLE "members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "trainers" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "members" FORCE ROW LEVEL SECURITY;
ALTER TABLE "member_subscriptions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "attendance_records" FORCE ROW LEVEL SECURITY;
ALTER TABLE "member_invoices" FORCE ROW LEVEL SECURITY;
ALTER TABLE "trainers" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS member_tenant_isolation_policy ON "members";
CREATE POLICY member_tenant_isolation_policy ON "members"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  );

DROP POLICY IF EXISTS subscription_tenant_isolation_policy ON "member_subscriptions";
CREATE POLICY subscription_tenant_isolation_policy ON "member_subscriptions"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  );

DROP POLICY IF EXISTS attendance_tenant_isolation_policy ON "attendance_records";
CREATE POLICY attendance_tenant_isolation_policy ON "attendance_records"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  );

DROP POLICY IF EXISTS invoice_tenant_isolation_policy ON "member_invoices";
CREATE POLICY invoice_tenant_isolation_policy ON "member_invoices"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  );

DROP POLICY IF EXISTS trainer_tenant_isolation_policy ON "trainers";
CREATE POLICY trainer_tenant_isolation_policy ON "trainers"
  FOR ALL
  USING (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  )
  WITH CHECK (
    current_setting('app.bypass_rls', true) = 'on'
    OR "gymId" = current_setting('app.current_gym_id', true)
  );

