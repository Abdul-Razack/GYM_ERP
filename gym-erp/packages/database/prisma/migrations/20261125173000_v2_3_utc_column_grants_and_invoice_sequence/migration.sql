-- Migration: 20261125173000_v2_3_utc_column_grants_and_invoice_sequence
-- Description:
--   1. Standardize all 24 "timestamp without time zone" CURRENT_TIMESTAMP defaults and trigger writes to (now() AT TIME ZONE 'UTC')
--   2. Restrict gym_app_user UPDATE privileges on member_invoices and invoices (revoke status/paidAt/identity keys)
--   3. Add SECURITY DEFINER atomic invoice sequence generator fn_next_member_invoice_number(text, integer)

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ============================================================================
-- 1. UTC DEFAULTS FOR ALL "timestamp without time zone" COLUMNS
-- ============================================================================
ALTER TABLE public.attendance_devices     ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.attendance_records     ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.audit_logs             ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.branches               ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.gyms                   ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.invoices               ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.member_invoices        ALTER COLUMN "issuedAt"   SET DEFAULT (now() AT TIME ZONE 'UTC'),
                                          ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.member_payments        ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.member_subscriptions   ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.members                ALTER COLUMN "joinedAt"   SET DEFAULT (now() AT TIME ZONE 'UTC'),
                                          ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.membership_plans       ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.organizations          ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.payment_transactions   ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.provider_connections   ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.specialties            ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.trainer_assignments    ALTER COLUMN "assignedAt" SET DEFAULT (now() AT TIME ZONE 'UTC'),
                                          ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.trainer_certifications ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.trainers               ALTER COLUMN "hiredAt"    SET DEFAULT (now() AT TIME ZONE 'UTC'),
                                          ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.user_gym_accesses      ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');
ALTER TABLE public.users                  ALTER COLUMN "createdAt"  SET DEFAULT (now() AT TIME ZONE 'UTC');

-- Update trigger functions writing into "timestamp without time zone" columns to use (now() AT TIME ZONE 'UTC')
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
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = v_invoice_id AND (status <> 'PAID' OR "paidAt" IS NULL);
    ELSIF v_paid > 0 THEN
      UPDATE public.member_invoices SET status = 'PARTIALLY_PAID', "paidAt" = NULL,
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = v_invoice_id AND status <> 'PARTIALLY_PAID';
    ELSE
      UPDATE public.member_invoices SET status = 'PENDING', "paidAt" = NULL,
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = v_invoice_id AND status::text IN ('PAID','PARTIALLY_PAID');
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $function$;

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
             "paidAt" = COALESCE("paidAt", (now() AT TIME ZONE 'UTC')),
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = v_inv_id AND (status <> 'PAID' OR "paidAt" IS NULL);
    ELSIF v_net_paid > 0 THEN
      UPDATE public.invoices
         SET status = 'PARTIALLY_PAID',
             "paidAt" = NULL,
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = v_inv_id AND status <> 'PARTIALLY_PAID';
    ELSE
      UPDATE public.invoices
         SET status = 'PENDING',
             "paidAt" = NULL,
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = v_inv_id AND status::text IN ('PAID', 'PARTIALLY_PAID');
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_reconcile_member_payment() OWNER TO gym_auth_definer;
ALTER FUNCTION public.fn_reconcile_payment_transaction() OWNER TO gym_auth_definer;

-- ============================================================================
-- 2. COLUMN-LEVEL UPDATE PRIVILEGES ON INVOICE TABLES
-- ============================================================================
REVOKE UPDATE ON public.member_invoices FROM gym_app_user;
GRANT UPDATE (
  subtotal, "taxAmount", "discountAmount", "totalAmount",
  currency, "dueDate", "issuedAt", notes, "updatedAt"
) ON public.member_invoices TO gym_app_user;

REVOKE UPDATE ON public.invoices FROM gym_app_user;
GRANT UPDATE (
  "billingPeriodStart", "billingPeriodEnd", "baseSubscription",
  "neonUsageCost", "sanityUsageCost", "maintenanceCost", "markupRate",
  "totalAmount", currency, "dueDate", "issuedAt", notes, "updatedAt"
) ON public.invoices TO gym_app_user;

-- ============================================================================
-- 3. ATOMIC PER-GYM INVOICE NUMBERING (SECURITY DEFINER)
-- ============================================================================
GRANT SELECT, INSERT, UPDATE ON public.member_invoice_sequences TO gym_auth_definer;

CREATE OR REPLACE FUNCTION public.fn_next_member_invoice_number(
  p_gym_id text,
  p_year integer DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_caller_gym text := NULLIF(pg_catalog.current_setting('app.current_gym_id', true), '');
  v_is_privileged boolean;
  v_target_year integer := COALESCE(p_year, EXTRACT(YEAR FROM (pg_catalog.now() AT TIME ZONE 'UTC'))::integer);
  v_out_year integer;
  v_seq integer;
BEGIN
  IF p_gym_id IS NULL OR p_gym_id = '' THEN
    RAISE EXCEPTION 'p_gym_id is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF v_target_year < 2000 OR v_target_year > 9999 THEN
    RAISE EXCEPTION 'Invalid invoice sequence year: %', v_target_year USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT (rolsuper OR rolbypassrls) INTO v_is_privileged
    FROM pg_catalog.pg_roles WHERE rolname = session_user;

  IF NOT COALESCE(v_is_privileged, false) THEN
    IF v_caller_gym IS NULL OR v_caller_gym <> p_gym_id THEN
      RAISE EXCEPTION 'Tenant context mismatch for invoice sequence: expected %, got %',
        p_gym_id, COALESCE(v_caller_gym, '<unset>')
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  INSERT INTO public.member_invoice_sequences ("gymId", "currentYear", "lastNumber", "updatedAt")
  VALUES (p_gym_id, v_target_year, 1, pg_catalog.now())
  ON CONFLICT ("gymId") DO UPDATE
    SET "lastNumber" = CASE
          WHEN public.member_invoice_sequences."currentYear" < EXCLUDED."currentYear" THEN 1
          ELSE public.member_invoice_sequences."lastNumber" + 1
        END,
        "currentYear" = GREATEST(public.member_invoice_sequences."currentYear", EXCLUDED."currentYear"),
        "updatedAt" = EXCLUDED."updatedAt"
  RETURNING "currentYear", "lastNumber" INTO v_out_year, v_seq;

  RETURN 'INV-' || v_out_year::text || '-' || pg_catalog.lpad(v_seq::text, 6, '0');
END;
$function$;

ALTER FUNCTION public.fn_next_member_invoice_number(text, integer) OWNER TO gym_auth_definer;
REVOKE ALL ON FUNCTION public.fn_next_member_invoice_number(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_next_member_invoice_number(text, integer) TO gym_app_user;

COMMIT;
