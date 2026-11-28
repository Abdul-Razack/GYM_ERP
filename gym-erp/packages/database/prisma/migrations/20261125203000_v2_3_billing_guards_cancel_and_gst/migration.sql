-- Migration: 20261125203000_v2_3_billing_guards_cancel_and_gst
-- Description:
--   1. BEFORE INSERT triggers on member_invoices and invoices rejecting non-initial status or non-null paidAt
--   2. SECURITY DEFINER fn_cancel_member_invoice & fn_mark_member_invoice_overdue owned by gym_auth_definer
--   3. Dual GST & Non-GST billing columns, constraints, and column-level UPDATE grants on gyms, member_invoices, invoices

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ============================================================================
-- 1. BEFORE INSERT INITIAL STATUS & NULL paidAt TRIGGERS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fn_guard_member_invoice_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM 'PENDING'::public."MemberInvoiceStatus" THEN
    RAISE EXCEPTION 'Member invoice must be created with status PENDING (got %)', NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."paidAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Member invoice cannot be created with non-null paidAt'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_guard_member_invoice_insert() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_guard_member_invoice_insert ON public.member_invoices;
CREATE TRIGGER trg_guard_member_invoice_insert
  BEFORE INSERT ON public.member_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_member_invoice_insert();

CREATE OR REPLACE FUNCTION public.fn_guard_saas_invoice_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF NEW.status IS DISTINCT FROM 'DRAFT'::public."InvoiceStatus" THEN
    RAISE EXCEPTION 'SaaS invoice must be created with status DRAFT (got %)', NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."paidAt" IS NOT NULL THEN
    RAISE EXCEPTION 'SaaS invoice cannot be created with non-null paidAt'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_guard_saas_invoice_insert() OWNER TO gym_auth_definer;

DROP TRIGGER IF EXISTS trg_guard_saas_invoice_insert ON public.invoices;
CREATE TRIGGER trg_guard_saas_invoice_insert
  BEFORE INSERT ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_saas_invoice_insert();

-- ============================================================================
-- 2. SECURITY DEFINER MEMBER INVOICE STATUS TRANSITIONS
-- ============================================================================
GRANT SELECT, UPDATE ON public.member_invoices TO gym_auth_definer;
GRANT SELECT ON public.member_payments TO gym_auth_definer;

CREATE OR REPLACE FUNCTION public.fn_cancel_member_invoice(
  p_invoice_id text,
  p_reason text DEFAULT NULL
)
RETURNS public.member_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_caller_gym text := NULLIF(pg_catalog.current_setting('app.current_gym_id', true), '');
  v_is_privileged boolean;
  v_inv public.member_invoices%ROWTYPE;
  v_updated public.member_invoices%ROWTYPE;
BEGIN
  IF p_invoice_id IS NULL OR pg_catalog.btrim(p_invoice_id) = '' THEN
    RAISE EXCEPTION 'p_invoice_id is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT (rolsuper OR rolbypassrls) INTO v_is_privileged
    FROM pg_catalog.pg_roles WHERE rolname = session_user;

  IF NOT COALESCE(v_is_privileged, false) AND v_caller_gym IS NULL THEN
    RAISE EXCEPTION 'Tenant context app.current_gym_id is required for invoice cancellation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_inv
    FROM public.member_invoices
   WHERE id = p_invoice_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member invoice % not found', p_invoice_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT COALESCE(v_is_privileged, false) AND v_inv."gymId" <> v_caller_gym THEN
    RAISE EXCEPTION 'Tenant context mismatch for invoice cancellation: expected %, got %',
      v_inv."gymId", COALESCE(v_caller_gym, '<unset>')
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_inv.status::text NOT IN ('PENDING', 'OVERDUE') THEN
    RAISE EXCEPTION 'Only PENDING or OVERDUE invoices can be cancelled (current status: %)', v_inv.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.member_payments
     WHERE "memberInvoiceId" = v_inv.id
       AND status = 'SUCCESS'::public."MemberPaymentStatus"
  ) THEN
    RAISE EXCEPTION 'Cannot cancel invoice % because a SUCCESS payment exists', v_inv.id
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.member_invoices
     SET status = 'CANCELLED'::public."MemberInvoiceStatus",
         notes = CASE
           WHEN p_reason IS NOT NULL AND pg_catalog.btrim(p_reason) <> '' THEN
             CASE
               WHEN notes IS NULL OR notes = '' THEN '[Cancelled] ' || pg_catalog.btrim(p_reason)
               ELSE notes || E'\n[Cancelled] ' || pg_catalog.btrim(p_reason)
             END
           ELSE notes
         END,
         "updatedAt" = (pg_catalog.now() AT TIME ZONE 'UTC')
   WHERE id = v_inv.id
   RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$function$;

ALTER FUNCTION public.fn_cancel_member_invoice(text, text) OWNER TO gym_auth_definer;
REVOKE ALL ON FUNCTION public.fn_cancel_member_invoice(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_cancel_member_invoice(text, text) TO gym_app_user;

CREATE OR REPLACE FUNCTION public.fn_mark_member_invoice_overdue(
  p_invoice_id text
)
RETURNS public.member_invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_caller_gym text := NULLIF(pg_catalog.current_setting('app.current_gym_id', true), '');
  v_is_privileged boolean;
  v_inv public.member_invoices%ROWTYPE;
  v_updated public.member_invoices%ROWTYPE;
BEGIN
  IF p_invoice_id IS NULL OR pg_catalog.btrim(p_invoice_id) = '' THEN
    RAISE EXCEPTION 'p_invoice_id is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT (rolsuper OR rolbypassrls) INTO v_is_privileged
    FROM pg_catalog.pg_roles WHERE rolname = session_user;

  IF NOT COALESCE(v_is_privileged, false) AND v_caller_gym IS NULL THEN
    RAISE EXCEPTION 'Tenant context app.current_gym_id is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_inv
    FROM public.member_invoices
   WHERE id = p_invoice_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member invoice % not found', p_invoice_id
      USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT COALESCE(v_is_privileged, false) AND v_inv."gymId" <> v_caller_gym THEN
    RAISE EXCEPTION 'Tenant context mismatch for overdue transition'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_inv.status::text <> 'PENDING' THEN
    RAISE EXCEPTION 'Only PENDING invoices can be marked OVERDUE (current status: %)', v_inv.status
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.member_invoices
     SET status = 'OVERDUE'::public."MemberInvoiceStatus",
         "updatedAt" = (pg_catalog.now() AT TIME ZONE 'UTC')
   WHERE id = v_inv.id
   RETURNING * INTO v_updated;

  RETURN v_updated;
END;
$function$;

ALTER FUNCTION public.fn_mark_member_invoice_overdue(text) OWNER TO gym_auth_definer;
REVOKE ALL ON FUNCTION public.fn_mark_member_invoice_overdue(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_mark_member_invoice_overdue(text) TO gym_app_user;

-- ============================================================================
-- 3. DUAL GST & NON-GST BILLING SUPPORT (GYMS, MEMBER_INVOICES, INVOICES)
-- ============================================================================
ALTER TABLE public.gyms
  ADD COLUMN IF NOT EXISTS "gstEnabled" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gstin" text,
  ADD COLUMN IF NOT EXISTS "gstStateCode" text,
  ADD COLUMN IF NOT EXISTS "defaultGstRate" numeric(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "defaultSacCode" text;

ALTER TABLE public.gyms
  DROP CONSTRAINT IF EXISTS chk_gym_gstin_format,
  DROP CONSTRAINT IF EXISTS chk_gym_gst_state_format,
  DROP CONSTRAINT IF EXISTS chk_gym_default_gst_rate,
  DROP CONSTRAINT IF EXISTS chk_gym_gst_config;

ALTER TABLE public.gyms
  ADD CONSTRAINT chk_gym_gstin_format CHECK (
    "gstin" IS NULL OR "gstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  ADD CONSTRAINT chk_gym_gst_state_format CHECK (
    "gstStateCode" IS NULL OR "gstStateCode" ~ '^[0-9]{2}$'
  ),
  ADD CONSTRAINT chk_gym_default_gst_rate CHECK (
    "defaultGstRate" >= 0 AND "defaultGstRate" <= 100
  ),
  ADD CONSTRAINT chk_gym_gst_config CHECK (
    NOT "gstEnabled" OR ("gstin" IS NOT NULL AND "gstStateCode" IS NOT NULL)
  );

GRANT UPDATE ("gstEnabled", gstin, "gstStateCode", "defaultGstRate", "defaultSacCode")
  ON public.gyms TO gym_app_user;

ALTER TABLE public.member_invoices
  ADD COLUMN IF NOT EXISTS "isGst" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gstRate" numeric(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "cgstAmount" numeric(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "sgstAmount" numeric(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "igstAmount" numeric(10,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "sacCode" text,
  ADD COLUMN IF NOT EXISTS "supplierGstin" text,
  ADD COLUMN IF NOT EXISTS "customerGstin" text,
  ADD COLUMN IF NOT EXISTS "placeOfSupply" text;

ALTER TABLE public.member_invoices
  DROP CONSTRAINT IF EXISTS chk_member_invoice_gst_non_negative,
  DROP CONSTRAINT IF EXISTS chk_member_invoice_gst_equal_split,
  DROP CONSTRAINT IF EXISTS chk_member_invoice_gst_supply_xor,
  DROP CONSTRAINT IF EXISTS chk_member_invoice_gst_reconciliation,
  DROP CONSTRAINT IF EXISTS chk_member_invoice_supplier_gstin_format,
  DROP CONSTRAINT IF EXISTS chk_member_invoice_customer_gstin_format,
  DROP CONSTRAINT IF EXISTS chk_member_invoice_place_of_supply_format;

ALTER TABLE public.member_invoices
  ADD CONSTRAINT chk_member_invoice_gst_non_negative CHECK (
    "gstRate" >= 0 AND "gstRate" <= 100
    AND "cgstAmount" >= 0 AND "sgstAmount" >= 0 AND "igstAmount" >= 0
  ),
  ADD CONSTRAINT chk_member_invoice_gst_equal_split CHECK (
    "cgstAmount" = "sgstAmount"
  ),
  ADD CONSTRAINT chk_member_invoice_gst_supply_xor CHECK (
    NOT ("igstAmount" > 0 AND ("cgstAmount" > 0 OR "sgstAmount" > 0))
  ),
  ADD CONSTRAINT chk_member_invoice_gst_reconciliation CHECK (
    (NOT "isGst" AND "gstRate" = 0 AND "cgstAmount" = 0 AND "sgstAmount" = 0 AND "igstAmount" = 0)
    OR ("isGst" AND "taxAmount" = ("cgstAmount" + "sgstAmount" + "igstAmount"))
  ),
  ADD CONSTRAINT chk_member_invoice_supplier_gstin_format CHECK (
    "supplierGstin" IS NULL OR "supplierGstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  ADD CONSTRAINT chk_member_invoice_customer_gstin_format CHECK (
    "customerGstin" IS NULL OR "customerGstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  ADD CONSTRAINT chk_member_invoice_place_of_supply_format CHECK (
    "placeOfSupply" IS NULL OR "placeOfSupply" ~ '^[0-9]{2}$'
  );

GRANT UPDATE (
  "isGst", "gstRate", "cgstAmount", "sgstAmount", "igstAmount",
  "sacCode", "supplierGstin", "customerGstin", "placeOfSupply"
) ON public.member_invoices TO gym_app_user;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS "isGst" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gstRate" numeric(5,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "taxAmount" numeric(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "cgstAmount" numeric(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "sgstAmount" numeric(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "igstAmount" numeric(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "sacCode" text,
  ADD COLUMN IF NOT EXISTS "supplierGstin" text,
  ADD COLUMN IF NOT EXISTS "customerGstin" text,
  ADD COLUMN IF NOT EXISTS "placeOfSupply" text;

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS chk_invoice_gst_non_negative,
  DROP CONSTRAINT IF EXISTS chk_invoice_gst_equal_split,
  DROP CONSTRAINT IF EXISTS chk_invoice_gst_supply_xor,
  DROP CONSTRAINT IF EXISTS chk_invoice_gst_reconciliation,
  DROP CONSTRAINT IF EXISTS chk_invoice_supplier_gstin_format,
  DROP CONSTRAINT IF EXISTS chk_invoice_customer_gstin_format,
  DROP CONSTRAINT IF EXISTS chk_invoice_place_of_supply_format;

ALTER TABLE public.invoices
  ADD CONSTRAINT chk_invoice_gst_non_negative CHECK (
    "gstRate" >= 0 AND "gstRate" <= 100
    AND "taxAmount" >= 0 AND "cgstAmount" >= 0 AND "sgstAmount" >= 0 AND "igstAmount" >= 0
  ),
  ADD CONSTRAINT chk_invoice_gst_equal_split CHECK (
    "cgstAmount" = "sgstAmount"
  ),
  ADD CONSTRAINT chk_invoice_gst_supply_xor CHECK (
    NOT ("igstAmount" > 0 AND ("cgstAmount" > 0 OR "sgstAmount" > 0))
  ),
  ADD CONSTRAINT chk_invoice_gst_reconciliation CHECK (
    (NOT "isGst" AND "gstRate" = 0 AND "taxAmount" = 0 AND "cgstAmount" = 0 AND "sgstAmount" = 0 AND "igstAmount" = 0)
    OR ("isGst" AND "taxAmount" = ("cgstAmount" + "sgstAmount" + "igstAmount"))
  ),
  ADD CONSTRAINT chk_invoice_supplier_gstin_format CHECK (
    "supplierGstin" IS NULL OR "supplierGstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  ADD CONSTRAINT chk_invoice_customer_gstin_format CHECK (
    "customerGstin" IS NULL OR "customerGstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  ADD CONSTRAINT chk_invoice_place_of_supply_format CHECK (
    "placeOfSupply" IS NULL OR "placeOfSupply" ~ '^[0-9]{2}$'
  );

GRANT UPDATE (
  "isGst", "gstRate", "taxAmount", "cgstAmount", "sgstAmount", "igstAmount",
  "sacCode", "supplierGstin", "customerGstin", "placeOfSupply"
) ON public.invoices TO gym_app_user;

COMMIT;
