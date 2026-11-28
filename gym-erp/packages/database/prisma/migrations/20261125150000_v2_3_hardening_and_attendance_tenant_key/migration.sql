-- Migration: 20261125150000_v2_3_hardening_and_attendance_tenant_key
-- Description: Consolidated V2.3 Hardening (Part A + Definer Grants + Part C + Decisions 1-3)
-- Applied atomically in one transaction.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run as superuser/BYPASSRLS';
  END IF;
END $$;

-- ============================================================================
-- PART A: PREFLIGHT
-- ============================================================================
DO $$
DECLARE n integer; msgs text := '';
BEGIN
  SELECT count(*) INTO n FROM public.members m JOIN public.branches b ON b.id = m."branchId" WHERE b."gymId" <> m."gymId";
  IF n > 0 THEN msgs := msgs || format(E'\n - %s members use a branch of another gym', n); END IF;
  SELECT count(*) INTO n FROM public.member_invoices i JOIN public.members m ON m.id = i."memberId" WHERE m."gymId" <> i."gymId";
  IF n > 0 THEN msgs := msgs || format(E'\n - %s invoices differ from their member gym', n); END IF;
  SELECT count(*) INTO n FROM public.member_invoices i JOIN public.member_subscriptions s ON s.id = i."subscriptionId" WHERE s."memberId" <> i."memberId";
  IF n > 0 THEN msgs := msgs || format(E'\n - %s invoices use another member''s subscription', n); END IF;
  SELECT count(*) INTO n FROM public.attendance_records a JOIN public.attendance_devices d ON d.id = a."deviceId" WHERE d."branchId" <> a."branchId";
  IF n > 0 THEN msgs := msgs || format(E'\n - %s attendance rows use a device of another branch', n); END IF;
  SELECT count(*) INTO n FROM public.member_subscriptions s JOIN public.members m ON m.id = s."memberId"
    JOIN public.membership_plan_versions v ON v.id = s."planVersionId" JOIN public.membership_plans p ON p.id = v."planId"
   WHERE p."gymId" <> m."gymId";
  IF n > 0 THEN msgs := msgs || format(E'\n - %s subscriptions use a plan of another gym', n); END IF;
  SELECT count(*) INTO n FROM public.member_subscriptions s JOIN public.members m ON m.id = s."memberId"
    JOIN public.branches b ON b.id = s."branchId" WHERE b."gymId" <> m."gymId";
  IF n > 0 THEN msgs := msgs || format(E'\n - %s subscriptions use a branch of another gym', n); END IF;
  SELECT count(*) INTO n FROM (SELECT 1 FROM public.attendance_devices
    WHERE "webhookPath" IS NOT NULL AND "webhookPath" <> '' GROUP BY "webhookPath" HAVING count(*) > 1) d;
  IF n > 0 THEN msgs := msgs || format(E'\n - %s duplicated webhookPath values', n); END IF;
  SELECT count(*) INTO n FROM public.members m WHERE NOT EXISTS (SELECT 1 FROM public.gyms g WHERE g.id = m."gymId");
  IF n > 0 THEN msgs := msgs || format(E'\n - %s members with non-existent gymId', n); END IF;
  SELECT count(*) INTO n FROM public.trainers t WHERE NOT EXISTS (SELECT 1 FROM public.gyms g WHERE g.id = t."gymId");
  IF n > 0 THEN msgs := msgs || format(E'\n - %s trainers with non-existent gymId', n); END IF;
  IF msgs <> '' THEN RAISE EXCEPTION 'Preflight failed:%', msgs; END IF;
END $$;

-- ============================================================================
-- PART A.1: TENANT INTEGRITY & COMPOSITE FKS
-- ============================================================================
ALTER TABLE public.members ADD CONSTRAINT "members_branchId_gymId_fkey"
  FOREIGN KEY ("branchId","gymId") REFERENCES public.branches (id,"gymId") ON DELETE RESTRICT;
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS "members_branchId_fkey";
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_branchid_fkey;
ALTER TABLE public.members ADD CONSTRAINT members_gymid_fkey FOREIGN KEY ("gymId") REFERENCES public.gyms (id) ON DELETE RESTRICT;
ALTER TABLE public.trainers ADD CONSTRAINT trainers_gymid_fkey FOREIGN KEY ("gymId") REFERENCES public.gyms (id) ON DELETE RESTRICT;

ALTER TABLE public.member_subscriptions ADD CONSTRAINT "member_subscriptions_id_memberId_key" UNIQUE (id, "memberId");
ALTER TABLE public.member_invoices ADD CONSTRAINT "member_invoices_memberId_gymId_fkey"
  FOREIGN KEY ("memberId","gymId") REFERENCES public.members (id,"gymId") ON DELETE RESTRICT;
ALTER TABLE public.member_invoices ADD CONSTRAINT "member_invoices_subscriptionId_memberId_fkey"
  FOREIGN KEY ("subscriptionId","memberId") REFERENCES public.member_subscriptions (id,"memberId") ON DELETE RESTRICT;
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_memberId_fkey";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS "member_invoices_subscriptionId_fkey";
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS member_invoices_memberid_fkey;
ALTER TABLE public.member_invoices DROP CONSTRAINT IF EXISTS member_invoices_subscriptionid_fkey;

ALTER TABLE public.attendance_records ADD CONSTRAINT "attendance_records_deviceId_branchId_fkey"
  FOREIGN KEY ("deviceId","branchId") REFERENCES public.attendance_devices (id,"branchId") ON DELETE SET NULL ("deviceId");
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_deviceId_fkey";
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS attendance_records_deviceid_fkey;

CREATE OR REPLACE FUNCTION public.fn_check_subscription_same_gym()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE v_member_gym text; v_plan_gym text; v_branch_gym text;
BEGIN
  SELECT "gymId" INTO v_member_gym FROM public.members WHERE id = NEW."memberId";
  SELECT p."gymId" INTO v_plan_gym FROM public.membership_plan_versions v
    JOIN public.membership_plans p ON p.id = v."planId" WHERE v.id = NEW."planVersionId";
  IF v_member_gym IS NULL OR v_plan_gym IS NULL OR v_member_gym <> v_plan_gym THEN
    RAISE EXCEPTION 'Member % (gym %) and plan version % (gym %) are not in the same gym',
      NEW."memberId", v_member_gym, NEW."planVersionId", v_plan_gym USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."branchId" IS NOT NULL THEN
    SELECT "gymId" INTO v_branch_gym FROM public.branches WHERE id = NEW."branchId";
    IF v_branch_gym IS NULL OR v_branch_gym <> v_member_gym THEN
      RAISE EXCEPTION 'Branch % (gym %) is not in the member gym %', NEW."branchId", v_branch_gym, v_member_gym
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END; $function$;
DROP TRIGGER IF EXISTS trg_check_subscription_same_gym ON public.member_subscriptions;
CREATE TRIGGER trg_check_subscription_same_gym
  BEFORE INSERT OR UPDATE OF "memberId","planVersionId","branchId" ON public.member_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.fn_check_subscription_same_gym();

CREATE OR REPLACE FUNCTION public.fn_forbid_column_change()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','pg_temp'
AS $function$
BEGIN
  IF (to_jsonb(OLD) ->> TG_ARGV[0]) IS DISTINCT FROM (to_jsonb(NEW) ->> TG_ARGV[0]) THEN
    RAISE EXCEPTION '%.% is immutable', TG_TABLE_NAME, TG_ARGV[0] USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END; $function$;
DROP TRIGGER IF EXISTS trg_members_gym_immutable ON public.members;
CREATE TRIGGER trg_members_gym_immutable BEFORE UPDATE OF "gymId" ON public.members FOR EACH ROW EXECUTE FUNCTION public.fn_forbid_column_change('gymId');
DROP TRIGGER IF EXISTS trg_trainers_gym_immutable ON public.trainers;
CREATE TRIGGER trg_trainers_gym_immutable BEFORE UPDATE OF "gymId" ON public.trainers FOR EACH ROW EXECUTE FUNCTION public.fn_forbid_column_change('gymId');
DROP TRIGGER IF EXISTS trg_plans_gym_immutable ON public.membership_plans;
CREATE TRIGGER trg_plans_gym_immutable BEFORE UPDATE OF "gymId" ON public.membership_plans FOR EACH ROW EXECUTE FUNCTION public.fn_forbid_column_change('gymId');
DROP TRIGGER IF EXISTS trg_member_invoices_gym_immutable ON public.member_invoices;
CREATE TRIGGER trg_member_invoices_gym_immutable BEFORE UPDATE OF "gymId" ON public.member_invoices FOR EACH ROW EXECUTE FUNCTION public.fn_forbid_column_change('gymId');
DROP TRIGGER IF EXISTS trg_branches_gym_immutable ON public.branches;
CREATE TRIGGER trg_branches_gym_immutable BEFORE UPDATE OF "gymId" ON public.branches FOR EACH ROW EXECUTE FUNCTION public.fn_forbid_column_change('gymId');

-- ============================================================================
-- PART A.2: MEMBER PAYMENT / INVOICE TRIGGERS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fn_lock_member_invoice_for_payment()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM 1 FROM public.member_invoices WHERE id = OLD."memberInvoiceId" FOR UPDATE;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."memberInvoiceId" IS DISTINCT FROM OLD."memberInvoiceId" THEN
    RAISE EXCEPTION 'memberInvoiceId is immutable on member_payments' USING ERRCODE = 'restrict_violation';
  END IF;
  PERFORM 1 FROM public.member_invoices WHERE id = NEW."memberInvoiceId" FOR UPDATE;
  RETURN NEW;
END; $function$;
DROP TRIGGER IF EXISTS trg_a_lock_invoice_before_payment ON public.member_payments;
CREATE TRIGGER trg_a_lock_invoice_before_payment BEFORE INSERT OR UPDATE OR DELETE ON public.member_payments
  FOR EACH ROW EXECUTE FUNCTION public.fn_lock_member_invoice_for_payment();

CREATE OR REPLACE FUNCTION public.fn_reconcile_member_payment()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE v_invoice_id text; v_total numeric(12,2); v_status text; v_paid numeric(12,2);
BEGIN
  IF TG_OP = 'DELETE' THEN v_invoice_id := OLD."memberInvoiceId"; ELSE v_invoice_id := NEW."memberInvoiceId"; END IF;
  SELECT "totalAmount", status::text INTO v_total, v_status FROM public.member_invoices WHERE id = v_invoice_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found (or not visible)', v_invoice_id USING ERRCODE = 'foreign_key_violation';
  END IF;
  SELECT COALESCE(SUM(amount - "refundedAmount"), 0.00) INTO v_paid
    FROM public.member_payments WHERE "memberInvoiceId" = v_invoice_id AND status = 'SUCCESS';
  IF v_paid > v_total THEN
    RAISE EXCEPTION 'Payment exceeds invoice total: Paid % exceeds Total % on invoice %', v_paid, v_total, v_invoice_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_status NOT IN ('CANCELLED','VOID','DRAFT','WRITTEN_OFF') THEN
    IF v_paid = v_total AND v_total > 0 THEN
      UPDATE public.member_invoices SET status = 'PAID', "paidAt" = COALESCE("paidAt", CURRENT_TIMESTAMP),
             "updatedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
       WHERE id = v_invoice_id AND (status <> 'PAID' OR "paidAt" IS NULL);
    ELSIF v_paid > 0 THEN
      UPDATE public.member_invoices SET status = 'PARTIALLY_PAID', "paidAt" = NULL,
             "updatedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
       WHERE id = v_invoice_id AND status <> 'PARTIALLY_PAID';
    ELSE
      UPDATE public.member_invoices SET status = 'PENDING', "paidAt" = NULL,
             "updatedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
       WHERE id = v_invoice_id AND status::text IN ('PAID','PARTIALLY_PAID');
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.fn_guard_member_invoice_total()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $function$
DECLARE v_paid numeric(12,2);
BEGIN
  SELECT COALESCE(SUM(amount - "refundedAmount"), 0.00) INTO v_paid
    FROM public.member_payments WHERE "memberInvoiceId" = NEW.id AND status = 'SUCCESS';
  IF v_paid > NEW."totalAmount" THEN
    RAISE EXCEPTION 'Invoice % new total % is below amount already paid %', NEW.id, NEW."totalAmount", v_paid
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $function$;
DROP TRIGGER IF EXISTS trg_guard_member_invoice_total ON public.member_invoices;
CREATE TRIGGER trg_guard_member_invoice_total
  BEFORE UPDATE OF subtotal,"taxAmount","discountAmount","totalAmount" ON public.member_invoices
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_member_invoice_total();

ALTER FUNCTION public.fn_check_subscription_same_gym()     OWNER TO gym_auth_definer;
ALTER FUNCTION public.fn_lock_member_invoice_for_payment() OWNER TO gym_auth_definer;
ALTER FUNCTION public.fn_guard_member_invoice_total()      OWNER TO gym_auth_definer;

-- ============================================================================
-- PART A.3: WEBHOOKS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.auth_resolve_device_tenant(p_webhook_path text)
 RETURNS TABLE("deviceId" text, "gymId" text, "branchId" text, "organizationId" text)
 LANGUAGE sql SECURITY DEFINER SET search_path TO 'pg_catalog','pg_temp'
AS $function$
  SELECT d.id, b."gymId", b.id, g."organizationId"
    FROM public.attendance_devices d
    JOIN public.branches b ON b.id = d."branchId"
    JOIN public.gyms g ON g.id = b."gymId"
   WHERE d."webhookPath" = p_webhook_path AND d."isActive" = true
   LIMIT 1
$function$;
UPDATE public.attendance_devices SET "webhookPath" = NULL WHERE "webhookPath" = '';
CREATE UNIQUE INDEX "attendance_devices_webhookPath_key" ON public.attendance_devices ("webhookPath");
ALTER TABLE public.attendance_devices ALTER COLUMN "webhookSecret" DROP DEFAULT;

-- ============================================================================
-- PART A.4: RLS PERFORMANCE POLICIES
-- ============================================================================
ALTER POLICY member_invoices_tenant_isolation ON public.member_invoices
  USING ("gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), '')))
  WITH CHECK ("gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), '')));
ALTER POLICY member_payments_tenant_isolation ON public.member_payments
  USING (EXISTS (SELECT 1 FROM public.member_invoices mi WHERE mi.id = member_payments."memberInvoiceId"
     AND mi."gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), ''))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.member_invoices mi WHERE mi.id = member_payments."memberInvoiceId"
     AND mi."gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), ''))));
ALTER POLICY attendance_records_tenant_isolation ON public.attendance_records
  USING (EXISTS (SELECT 1 FROM public.members m WHERE m.id = attendance_records."memberId"
     AND m."gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), ''))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.members m WHERE m.id = attendance_records."memberId"
     AND m."gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), ''))));

-- ============================================================================
-- PART A.5: INDEX CLEANUP & ADDITIONS
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_devices_branchid_identifier_key') THEN
    ALTER TABLE public.attendance_devices DROP CONSTRAINT attendance_devices_branchid_identifier_key;
  ELSE
    DROP INDEX IF EXISTS public.attendance_devices_branchid_identifier_key;
  END IF;
END $$;
CREATE INDEX member_invoices_subscriptionid_idx ON public.member_invoices ("subscriptionId") WHERE "subscriptionId" IS NOT NULL;
CREATE INDEX member_subscriptions_branchid_idx ON public.member_subscriptions ("branchId") WHERE "branchId" IS NOT NULL;
CREATE INDEX attendance_records_branch_checkin_idx ON public.attendance_records ("branchId","checkInTime");
CREATE INDEX attendance_records_member_checkin_idx ON public.attendance_records ("memberId","checkInTime");
CREATE INDEX audit_logs_gym_created_idx ON public.audit_logs ("gymId","createdAt");
CREATE INDEX member_invoices_open_due_idx ON public.member_invoices ("gymId","dueDate") WHERE status IN ('PENDING','PARTIALLY_PAID');
DROP INDEX IF EXISTS public."attendance_records_branchId_idx";
DROP INDEX IF EXISTS public."attendance_records_memberId_idx";
DROP INDEX IF EXISTS public."audit_logs_gymId_idx";
DROP INDEX IF EXISTS public."members_gymId_idx";
DROP INDEX IF EXISTS public."trainers_gymId_idx";
DROP INDEX IF EXISTS public."membership_plans_gymId_idx";
DROP INDEX IF EXISTS public."member_invoices_gymId_idx";
DROP INDEX IF EXISTS public."trainer_certifications_trainerId_idx";
DROP INDEX IF EXISTS public.idx_membership_plan_versions_planid;

-- ============================================================================
-- PART A.6: AUDIT LOG TRUNCATE GUARD
-- ============================================================================
DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_no_truncate BEFORE TRUNCATE ON public.audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION public.prevent_audit_log_modification();
REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM gym_app_user;

-- ============================================================================
-- ADDITIONAL GYM_AUTH_DEFINER GRANTS REQUIRED BY PART A FUNCTIONS
-- ============================================================================
GRANT SELECT (id, "gymId") ON public.branches TO gym_auth_definer;
GRANT SELECT (id, "gymId") ON public.membership_plans TO gym_auth_definer;
GRANT SELECT ("planId") ON public.membership_plan_versions TO gym_auth_definer;
GRANT SELECT ("isActive") ON public.attendance_devices TO gym_auth_definer;

-- ============================================================================
-- PART C: B2B PAYMENT_TRANSACTIONS HARDENING
-- ============================================================================
GRANT SELECT, UPDATE ON public.invoices TO gym_auth_definer;
GRANT SELECT ON public.payment_transactions TO gym_auth_definer;

CREATE OR REPLACE FUNCTION public.fn_lock_invoice_for_payment_transaction()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM 1 FROM public.invoices WHERE id = OLD."invoiceId" FOR UPDATE;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."invoiceId" IS DISTINCT FROM OLD."invoiceId" THEN
    RAISE EXCEPTION 'invoiceId is immutable on payment_transactions' USING ERRCODE = 'restrict_violation';
  END IF;
  PERFORM 1 FROM public.invoices WHERE id = NEW."invoiceId" FOR UPDATE;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_lock_invoice_for_payment_transaction() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_a_lock_invoice_before_payment_transaction ON public.payment_transactions;
CREATE TRIGGER trg_a_lock_invoice_before_payment_transaction
  BEFORE INSERT OR UPDATE OR DELETE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.fn_lock_invoice_for_payment_transaction();

CREATE OR REPLACE FUNCTION public.fn_reconcile_payment_transaction()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_inv_id text;
  v_inv record;
  v_net_paid numeric(12,2);
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_inv_id := OLD."invoiceId";
  ELSE
    v_inv_id := NEW."invoiceId";
  END IF;

  SELECT id, "totalAmount", status::text AS status, "paidAt"
    INTO v_inv
    FROM public.invoices
   WHERE id = v_inv_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice % not found', v_inv_id USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF TG_OP = 'INSERT' AND v_inv.status IN ('DRAFT', 'CANCELLED') THEN
    RAISE EXCEPTION 'Cannot record payment against invoice in % status', v_inv.status USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(SUM(amount), 0.00)
    INTO v_net_paid
    FROM public.payment_transactions
   WHERE "invoiceId" = v_inv_id AND status = 'SUCCESS';

  IF v_net_paid > v_inv."totalAmount" THEN
    RAISE EXCEPTION 'Payment exceeds invoice total: net paid %, invoice total %', v_net_paid, v_inv."totalAmount"
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.status NOT IN ('CANCELLED', 'DRAFT', 'VOID', 'WRITTEN_OFF') THEN
    IF v_net_paid >= v_inv."totalAmount" AND v_inv."totalAmount" > 0 THEN
      UPDATE public.invoices
         SET status = 'PAID',
             "paidAt" = COALESCE("paidAt", CURRENT_TIMESTAMP),
             "updatedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
       WHERE id = v_inv_id AND (status <> 'PAID' OR "paidAt" IS NULL);
    ELSIF v_net_paid > 0 THEN
      UPDATE public.invoices
         SET status = 'PARTIALLY_PAID',
             "paidAt" = NULL,
             "updatedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
       WHERE id = v_inv_id AND status <> 'PARTIALLY_PAID';
    ELSE
      UPDATE public.invoices
         SET status = 'PENDING',
             "paidAt" = NULL,
             "updatedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
       WHERE id = v_inv_id AND status::text IN ('PAID', 'PARTIALLY_PAID');
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_reconcile_payment_transaction() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_test_payment_reconcile ON public.payment_transactions;
DROP TRIGGER IF EXISTS trg_reconcile_payment_transaction ON public.payment_transactions;
CREATE TRIGGER trg_reconcile_payment_transaction
  AFTER INSERT OR DELETE OR UPDATE OF status, amount, "invoiceId" ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.fn_reconcile_payment_transaction();

DROP FUNCTION IF EXISTS public.test_reconcile_invoice_payment();

-- ============================================================================
-- DECISION 1: DROP DUPLICATE USER_GYM_ACCESS TRIGGER & FUNCTION
-- ============================================================================
DROP TRIGGER IF EXISTS trg_user_gym_access_org_consistency ON public.user_gym_accesses;
DROP FUNCTION IF EXISTS public.check_user_gym_access_org_consistency();

-- ============================================================================
-- DECISION 3: USERS NON-SUPER-ADMIN ORGANIZATION CHECK
-- ============================================================================
ALTER TABLE public.users ADD CONSTRAINT chk_users_org_required_non_super_admin
  CHECK ("platformRole"::text = 'SUPER_ADMIN' OR "organizationId" IS NOT NULL);

-- ============================================================================
-- DECISION 2: ATTENDANCE RECORDS TENANT KEY ("gymId")
-- ============================================================================
ALTER TABLE public.attendance_records ADD COLUMN "gymId" text;
UPDATE public.attendance_records a SET "gymId" = m."gymId" FROM public.members m WHERE m.id = a."memberId";
DO $$ DECLARE n integer; BEGIN
  SELECT count(*) INTO n FROM public.attendance_records WHERE "gymId" IS NULL;
  IF n > 0 THEN RAISE EXCEPTION '% rows without gym', n; END IF;
  SELECT count(*) INTO n FROM public.attendance_records a JOIN public.branches b ON b.id = a."branchId"
   WHERE b."gymId" <> a."gymId";
  IF n > 0 THEN RAISE EXCEPTION '% rows have member/branch gym mismatch', n; END IF;
END $$;
ALTER TABLE public.attendance_records ALTER COLUMN "gymId" SET NOT NULL;
ALTER TABLE public.attendance_records ADD CONSTRAINT "attendance_records_memberId_gymId_fkey"
  FOREIGN KEY ("memberId","gymId") REFERENCES public.members (id,"gymId") ON DELETE RESTRICT;
ALTER TABLE public.attendance_records ADD CONSTRAINT "attendance_records_branchId_gymId_fkey"
  FOREIGN KEY ("branchId","gymId") REFERENCES public.branches (id,"gymId") ON DELETE RESTRICT;
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_memberId_fkey";
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS attendance_records_memberid_fkey;
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS "attendance_records_branchId_fkey";
ALTER TABLE public.attendance_records DROP CONSTRAINT IF EXISTS attendance_records_branchid_fkey;
ALTER POLICY attendance_records_tenant_isolation ON public.attendance_records
  USING ("gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), '')))
  WITH CHECK ("gymId" = (SELECT NULLIF(current_setting('app.current_gym_id', true), '')));
CREATE INDEX attendance_records_gym_checkin_idx ON public.attendance_records ("gymId","checkInTime");
DROP TRIGGER IF EXISTS trg_attendance_gym_immutable ON public.attendance_records;
CREATE TRIGGER trg_attendance_gym_immutable BEFORE UPDATE OF "gymId" ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.fn_forbid_column_change('gymId');

ANALYZE;
COMMIT;

