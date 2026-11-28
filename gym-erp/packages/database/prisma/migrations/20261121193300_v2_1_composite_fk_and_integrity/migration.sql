-- ============================================================================
-- Migration: 20261121193300_v2_1_composite_fk_and_integrity
-- Description: Complete composite foreign key enforcement, tenant isolation,
--              attendance single-open-checkin integrity, uniqueness rules,
--              and financial validation constraints.
-- ============================================================================

-- Step 1: Drop old simple foreign keys that are being upgraded to composite FKs
ALTER TABLE "attendance_devices" DROP CONSTRAINT IF EXISTS "attendance_devices_branchId_fkey";
ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "attendance_records_branchId_fkey";
ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "attendance_records_deviceId_fkey";
ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "attendance_records_gymId_fkey";
ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "attendance_records_memberId_fkey";
ALTER TABLE "invoices" DROP CONSTRAINT IF EXISTS "invoices_gymId_fkey";
ALTER TABLE "member_invoices" DROP CONSTRAINT IF EXISTS "member_invoices_memberId_fkey";
ALTER TABLE "member_invoices" DROP CONSTRAINT IF EXISTS "member_invoices_subscriptionId_fkey";
ALTER TABLE "member_subscriptions" DROP CONSTRAINT IF EXISTS "member_subscriptions_gymId_fkey";
ALTER TABLE "member_subscriptions" DROP CONSTRAINT IF EXISTS "member_subscriptions_memberId_fkey";
ALTER TABLE "member_subscriptions" DROP CONSTRAINT IF EXISTS "member_subscriptions_planId_fkey";
ALTER TABLE "members" DROP CONSTRAINT IF EXISTS "members_branchId_fkey";
ALTER TABLE "members" DROP CONSTRAINT IF EXISTS "members_gymId_fkey";
ALTER TABLE "membership_plans" DROP CONSTRAINT IF EXISTS "membership_plans_gymId_fkey";
ALTER TABLE "provider_connections" DROP CONSTRAINT IF EXISTS "provider_connections_branchId_fkey";
ALTER TABLE "trainer_assignments" DROP CONSTRAINT IF EXISTS "trainer_assignments_memberId_fkey";
ALTER TABLE "trainer_assignments" DROP CONSTRAINT IF EXISTS "trainer_assignments_trainerId_fkey";
ALTER TABLE "trainers" DROP CONSTRAINT IF EXISTS "trainers_gymId_fkey";
ALTER TABLE "user_gym_accesses" DROP CONSTRAINT IF EXISTS "user_gym_accesses_branchId_fkey";

-- Step 2: Drop old indexes being superseded
DROP INDEX IF EXISTS "user_gym_accesses_userId_gymId_key";
DROP INDEX IF EXISTS "attendance_records_open_checkin_unique";

-- Step 3: Create parent composite UNIQUE keys required by composite foreign keys
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_devices_id_branchId_key" ON "attendance_devices"("id", "branchId");
CREATE UNIQUE INDEX IF NOT EXISTS "branches_gymId_slug_key" ON "branches"("gymId", "slug");
CREATE INDEX IF NOT EXISTS "member_invoices_organizationId_idx" ON "member_invoices"("organizationId");
CREATE UNIQUE INDEX IF NOT EXISTS "member_subscriptions_id_gymId_key" ON "member_subscriptions"("id", "gymId");
CREATE UNIQUE INDEX IF NOT EXISTS "members_id_gymId_key" ON "members"("id", "gymId");
CREATE UNIQUE INDEX IF NOT EXISTS "membership_plans_id_gymId_key" ON "membership_plans"("id", "gymId");
CREATE UNIQUE INDEX IF NOT EXISTS "trainers_id_gymId_key" ON "trainers"("id", "gymId");

-- Step 4: Access control uniqueness (both scoped to branch and gym-wide)
CREATE UNIQUE INDEX IF NOT EXISTS "user_gym_accesses_userId_gymId_branchId_key" ON "user_gym_accesses"("userId", "gymId", "branchId");
CREATE UNIQUE INDEX IF NOT EXISTS "user_gym_access_gym_wide_unique" ON "user_gym_accesses" ("userId", "gymId") WHERE "branchId" IS NULL;

-- Step 5: Enforce case-insensitive uniqueness on User email
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_lower_unique" ON "users" (LOWER("email"));

-- Step 6: Add composite foreign keys to guarantee strict tenant isolation

-- UserGymAccess -> Branch(id, gymId)
ALTER TABLE "user_gym_accesses" ADD CONSTRAINT "user_gym_accesses_branchId_gymId_fkey" 
FOREIGN KEY ("branchId", "gymId") REFERENCES "branches"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Member -> Gym(id, organizationId) & Branch(id, gymId)
ALTER TABLE "members" ADD CONSTRAINT "members_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "members" ADD CONSTRAINT "members_branchId_gymId_fkey" 
FOREIGN KEY ("branchId", "gymId") REFERENCES "branches"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- MembershipPlan -> Gym(id, organizationId)
ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- MemberSubscription -> Gym(id, organizationId), Branch(id, gymId), Member(id, gymId), MembershipPlan(id, gymId)
ALTER TABLE "member_subscriptions" ADD CONSTRAINT "member_subscriptions_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_subscriptions" ADD CONSTRAINT "member_subscriptions_branchId_gymId_fkey" 
FOREIGN KEY ("branchId", "gymId") REFERENCES "branches"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_subscriptions" ADD CONSTRAINT "member_subscriptions_memberId_gymId_fkey" 
FOREIGN KEY ("memberId", "gymId") REFERENCES "members"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_subscriptions" ADD CONSTRAINT "member_subscriptions_planId_gymId_fkey" 
FOREIGN KEY ("planId", "gymId") REFERENCES "membership_plans"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Trainer -> Gym(id, organizationId)
ALTER TABLE "trainers" ADD CONSTRAINT "trainers_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- TrainerAssignment -> Trainer(id, gymId) & Member(id, gymId)
ALTER TABLE "trainer_assignments" ADD CONSTRAINT "trainer_assignments_trainerId_gymId_fkey" 
FOREIGN KEY ("trainerId", "gymId") REFERENCES "trainers"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "trainer_assignments" ADD CONSTRAINT "trainer_assignments_memberId_gymId_fkey" 
FOREIGN KEY ("memberId", "gymId") REFERENCES "members"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AttendanceRecord -> Gym(id, organizationId), Branch(id, gymId), Member(id, gymId), AttendanceDevice(id, branchId)
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_branchId_gymId_fkey" 
FOREIGN KEY ("branchId", "gymId") REFERENCES "branches"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_memberId_gymId_fkey" 
FOREIGN KEY ("memberId", "gymId") REFERENCES "members"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_deviceId_branchId_fkey" 
FOREIGN KEY ("deviceId", "branchId") REFERENCES "attendance_devices"("id", "branchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AttendanceDevice -> Branch(id, gymId)
ALTER TABLE "attendance_devices" ADD CONSTRAINT "attendance_devices_branchId_gymId_fkey" 
FOREIGN KEY ("branchId", "gymId") REFERENCES "branches"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ProviderConnection -> Branch(id, gymId)
ALTER TABLE "provider_connections" ADD CONSTRAINT "provider_connections_branchId_gymId_fkey" 
FOREIGN KEY ("branchId", "gymId") REFERENCES "branches"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Invoice -> Gym(id, organizationId)
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- MemberInvoice -> Organization(id), Gym(id, organizationId), Member(id, gymId), MemberSubscription(id, gymId)
ALTER TABLE "member_invoices" ADD CONSTRAINT "member_invoices_organizationId_fkey" 
FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_invoices" ADD CONSTRAINT "member_invoices_gymId_organizationId_fkey" 
FOREIGN KEY ("gymId", "organizationId") REFERENCES "gyms"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_invoices" ADD CONSTRAINT "member_invoices_memberId_gymId_fkey" 
FOREIGN KEY ("memberId", "gymId") REFERENCES "members"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_invoices" ADD CONSTRAINT "member_invoices_subscriptionId_gymId_fkey" 
FOREIGN KEY ("subscriptionId", "gymId") REFERENCES "member_subscriptions"("id", "gymId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Step 7: Attendance Integrity
-- Enforce exactly one open check-in per member across the entire platform
DROP INDEX IF EXISTS "attendance_one_open_checkin_per_member";
CREATE UNIQUE INDEX "attendance_one_open_checkin_per_member"
ON "attendance_records" ("memberId")
WHERE "checkOutTime" IS NULL;

-- Enforce checkOutTime > checkInTime
ALTER TABLE "attendance_records"
DROP CONSTRAINT IF EXISTS "chk_checkout_after_checkin";

ALTER TABLE "attendance_records"
ADD CONSTRAINT "chk_checkout_after_checkin"
CHECK ("checkOutTime" IS NULL OR "checkOutTime" > "checkInTime");

-- Step 8: Financial Rules & Monetary Validation Constraints

ALTER TABLE "invoices"
DROP CONSTRAINT IF EXISTS "chk_invoice_amounts_non_negative",
DROP CONSTRAINT IF EXISTS "chk_invoice_markup_rate";

ALTER TABLE "invoices"
ADD CONSTRAINT "chk_invoice_amounts_non_negative"
CHECK ("totalAmount" >= 0 AND "baseSubscription" >= 0 AND "neonUsageCost" >= 0 AND "sanityUsageCost" >= 0 AND "maintenanceCost" >= 0),
ADD CONSTRAINT "chk_invoice_markup_rate"
CHECK ("markupRate" >= 0 AND "markupRate" <= 1.0000);

ALTER TABLE "payment_transactions"
DROP CONSTRAINT IF EXISTS "chk_payment_transaction_positive";

ALTER TABLE "payment_transactions"
ADD CONSTRAINT "chk_payment_transaction_positive"
CHECK ("amount" > 0);

ALTER TABLE "member_invoices"
DROP CONSTRAINT IF EXISTS "chk_member_invoice_positive";

ALTER TABLE "member_invoices"
ADD CONSTRAINT "chk_member_invoice_positive"
CHECK ("amount" >= 0);

ALTER TABLE "member_payments"
DROP CONSTRAINT IF EXISTS "chk_member_payment_positive";

ALTER TABLE "member_payments"
ADD CONSTRAINT "chk_member_payment_positive"
CHECK ("amount" > 0);

ALTER TABLE "membership_plans"
DROP CONSTRAINT IF EXISTS "chk_membership_plan_price";

ALTER TABLE "membership_plans"
ADD CONSTRAINT "chk_membership_plan_price"
CHECK ("price" >= 0);

ALTER TABLE "member_subscriptions"
DROP CONSTRAINT IF EXISTS "chk_member_subscription_price_snapshot";

ALTER TABLE "member_subscriptions"
ADD CONSTRAINT "chk_member_subscription_price_snapshot"
CHECK ("priceAtPurchase" >= 0);

