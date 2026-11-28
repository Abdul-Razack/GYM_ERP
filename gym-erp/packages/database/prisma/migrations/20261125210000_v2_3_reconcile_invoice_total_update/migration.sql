-- Migration: 20261125210000_v2_3_reconcile_invoice_total_update
-- Description:
--   Ensure lowering a PARTIALLY_PAID member_invoices total to exact paid amount
--   atomically reconciles status to PAID and sets paidAt without leaving partial state behind.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.fn_guard_member_invoice_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_paid numeric(12,2);
BEGIN
  SELECT COALESCE(SUM(amount - "refundedAmount"), 0.00)
    INTO v_paid
    FROM public.member_payments
   WHERE "memberInvoiceId" = NEW.id
     AND status = 'SUCCESS'::public."MemberPaymentStatus";

  IF v_paid > NEW."totalAmount" THEN
    RAISE EXCEPTION 'Invoice % new total % is below amount already paid %',
      NEW.id, NEW."totalAmount", v_paid
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status::text NOT IN ('CANCELLED', 'VOID', 'DRAFT', 'WRITTEN_OFF') THEN
    IF v_paid = NEW."totalAmount" AND NEW."totalAmount" > 0 THEN
      NEW.status := 'PAID'::public."MemberInvoiceStatus";
      NEW."paidAt" := COALESCE(OLD."paidAt", pg_catalog.now());
    ELSIF v_paid > 0 AND v_paid < NEW."totalAmount" AND OLD.status::text = 'PAID' THEN
      NEW.status := 'PARTIALLY_PAID'::public."MemberInvoiceStatus";
      NEW."paidAt" := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.fn_guard_member_invoice_total() OWNER TO gym_auth_definer;

COMMIT;

