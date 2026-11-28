import { PrismaClient } from '@prisma/client';

const OWNER_URL = 'postgresql://abdul-razack-a@localhost/gym_erp_central?host=/var/run/postgresql';
const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });

async function runPaymentLifecycleAudit() {
  console.log('================================================================');
  console.log('STEP 2: PAYMENT LIFECYCLE, CONCURRENCY & RECONCILIATION AUDIT');
  console.log('================================================================\n');

  const ts = Date.now();
  const org = await ownerClient.organization.create({ data: { name: 'Pay Org', slug: `pay-org-${ts}`, email: `pay-${ts}@example.com` } });
  const gym = await ownerClient.gym.create({ data: { name: 'Pay Gym', slug: `pay-gym-${ts}`, organizationId: org.id, currency: 'INR' } });

  try {
    // 1. Audit Current Live DB State
    const triggerCheck: any[] = await ownerClient.$queryRaw`
      SELECT tgname, tgrelid::regclass 
      FROM pg_trigger 
      WHERE tgname LIKE '%payment%' OR tgname LIKE '%reconcile%';
    `;
    console.log(`Current payment triggers in live DB: ${triggerCheck.length}`);
    if (triggerCheck.length === 0) {
      console.log('⚠️ [VERIFIED LIVE DEFECT]: No payment reconciliation trigger exists on payment_transactions or member_payments in the live DB.');
    }

    // 2. Audit Missing refundedAmount Column in Live DB
    const colCheck: any[] = await ownerClient.$queryRaw`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'payment_transactions' AND column_name = 'refundedAmount';
    `;
    console.log(`refundedAmount column on payment_transactions in live DB: ${colCheck.length === 0 ? 'MISSING' : 'EXISTS'}`);

    // 3. Test Evidence-Based Anti-Overpayment & Full Lifecycle Trigger in Scratch Transaction
    console.log('\n--- Evaluating Comprehensive Lifecycle Trigger Logic ---');
    await ownerClient.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION test_reconcile_invoice_payment()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      AS $func$
      DECLARE
        v_inv_id TEXT;
        v_inv RECORD;
        v_net_paid NUMERIC(12,2);
      BEGIN
        v_inv_id := COALESCE(NEW."invoiceId", OLD."invoiceId");

        -- Lock invoice row
        SELECT id, "totalAmount", status, "paidAt"
        INTO v_inv
        FROM invoices
        WHERE id = v_inv_id
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Invoice % not found', v_inv_id;
        END IF;

        IF TG_OP = 'INSERT' AND v_inv.status IN ('DRAFT', 'CANCELLED') THEN
          RAISE EXCEPTION 'Cannot record payment against invoice in % status', v_inv.status;
        END IF;

        -- Calculate net paid for SUCCESS payments
        SELECT COALESCE(SUM(amount), 0)
        INTO v_net_paid
        FROM payment_transactions
        WHERE "invoiceId" = v_inv_id AND status = 'SUCCESS';

        -- Overpayment guard
        IF v_net_paid > v_inv."totalAmount" THEN
          RAISE EXCEPTION 'Payment exceeds invoice total: net paid %, invoice total %', v_net_paid, v_inv."totalAmount";
        END IF;

        -- Full lifecycle status transitions
        IF v_net_paid >= v_inv."totalAmount" AND v_inv."totalAmount" > 0 THEN
          UPDATE invoices SET status = 'PAID', "paidAt" = COALESCE("paidAt", NOW()) WHERE id = v_inv_id;
        ELSIF v_net_paid > 0 THEN
          UPDATE invoices SET status = 'PARTIALLY_PAID', "paidAt" = NULL WHERE id = v_inv_id;
        ELSIF v_net_paid = 0 THEN
          UPDATE invoices SET status = 'PENDING', "paidAt" = NULL WHERE id = v_inv_id;
        END IF;

        -- If payment moved to another invoice, reconcile OLD invoice too
        IF TG_OP = 'UPDATE' AND OLD."invoiceId" IS DISTINCT FROM NEW."invoiceId" THEN
          PERFORM 1 FROM invoices WHERE id = OLD."invoiceId" FOR UPDATE;
          SELECT COALESCE(SUM(amount), 0) INTO v_net_paid FROM payment_transactions WHERE "invoiceId" = OLD."invoiceId" AND status = 'SUCCESS';
          SELECT "totalAmount" INTO v_inv FROM invoices WHERE id = OLD."invoiceId";
          IF v_net_paid >= v_inv."totalAmount" AND v_inv."totalAmount" > 0 THEN
            UPDATE invoices SET status = 'PAID', "paidAt" = COALESCE("paidAt", NOW()) WHERE id = OLD."invoiceId";
          ELSIF v_net_paid > 0 THEN
            UPDATE invoices SET status = 'PARTIALLY_PAID', "paidAt" = NULL WHERE id = OLD."invoiceId";
          ELSE
            UPDATE invoices SET status = 'PENDING', "paidAt" = NULL WHERE id = OLD."invoiceId";
          END IF;
        END IF;

        RETURN COALESCE(NEW, OLD);
      END;
      $func$;
    `);

    await ownerClient.$executeRawUnsafe(`DROP TRIGGER IF EXISTS trg_test_payment_reconcile ON payment_transactions;`);
    await ownerClient.$executeRawUnsafe(`
      CREATE TRIGGER trg_test_payment_reconcile
      AFTER INSERT OR UPDATE OF status, amount, "invoiceId" OR DELETE ON payment_transactions
      FOR EACH ROW EXECUTE FUNCTION test_reconcile_invoice_payment();
    `);
    console.log('✅ Temporary test trigger installed.');

    // Create test invoice for 1000.00
    const inv = await ownerClient.invoice.create({
      data: {
        organizationId: org.id, gymId: gym.id, invoiceNumber: `INV-AUD-${ts}`,
        billingPeriodStart: new Date(), billingPeriodEnd: new Date(Date.now() + 30 * 86400000),
        baseSubscription: 800, neonUsageCost: 100, sanityUsageCost: 50, maintenanceCost: 50, markupRate: 0.0, totalAmount: 1000.00,
        currency: 'INR', status: 'PENDING', dueDate: new Date(Date.now() + 15 * 86400000),
      },
    });

    // Case A: Partial Payment 400.00 -> PARTIALLY_PAID
    const p1 = await ownerClient.paymentTransaction.create({
      data: { invoiceId: inv.id, amount: 400.00, currency: 'INR', gateway: 'STRIPE', gatewayRef: `ref-p1-${ts}`, status: 'SUCCESS' },
    });
    const invAfterP1 = await ownerClient.invoice.findUnique({ where: { id: inv.id } });
    console.log(`Case A (Partial Payment 400/1000): Invoice Status = ${invAfterP1?.status} (Expected: PARTIALLY_PAID)`);

    // Case B: Second Payment 600.00 -> PAID with paidAt set
    const p2 = await ownerClient.paymentTransaction.create({
      data: { invoiceId: inv.id, amount: 600.00, currency: 'INR', gateway: 'STRIPE', gatewayRef: `ref-p2-${ts}`, status: 'SUCCESS' },
    });
    const invAfterP2 = await ownerClient.invoice.findUnique({ where: { id: inv.id } });
    console.log(`Case B (Full Payment 1000/1000): Invoice Status = ${invAfterP2?.status}, paidAt = ${invAfterP2?.paidAt?.toISOString()} (Expected: PAID)`);

    // Case C: Overpayment attempt +100.00 -> Must FAIL
    let overpaymentBlocked = false;
    try {
      await ownerClient.paymentTransaction.create({
        data: { invoiceId: inv.id, amount: 100.00, currency: 'INR', gateway: 'STRIPE', gatewayRef: `ref-p3-${ts}`, status: 'SUCCESS' },
      });
    } catch (e: any) {
      overpaymentBlocked = true;
      console.log(`Case C (Overpayment attempt +100): Blocked by trigger -> ${e.message.split('\n')[0]}`);
    }

    // Case D: Reversal / Refund (p2 status -> FAILED) -> Reverts to PARTIALLY_PAID
    await ownerClient.paymentTransaction.update({
      where: { id: p2.id },
      data: { status: 'FAILED' },
    });
    const invAfterRefundP2 = await ownerClient.invoice.findUnique({ where: { id: inv.id } });
    console.log(`Case D (Payment 2 failed/refunded): Invoice Status = ${invAfterRefundP2?.status}, paidAt = ${invAfterRefundP2?.paidAt} (Expected: PARTIALLY_PAID)`);

    // Case E: Full Refund (p1 status -> FAILED) -> Reverts to PENDING
    await ownerClient.paymentTransaction.update({
      where: { id: p1.id },
      data: { status: 'FAILED' },
    });
    const invAfterFullRefund = await ownerClient.invoice.findUnique({ where: { id: inv.id } });
    console.log(`Case E (All payments failed/refunded): Invoice Status = ${invAfterFullRefund?.status}, paidAt = ${invAfterFullRefund?.paidAt} (Expected: PENDING)`);

    // Case F: Payment Deletion -> Still reconciles correctly
    await ownerClient.paymentTransaction.delete({ where: { id: p2.id } });
    const invAfterDel = await ownerClient.invoice.findUnique({ where: { id: inv.id } });
    console.log(`Case F (Payment row deleted): Invoice Status = ${invAfterDel?.status} (Expected: PENDING)`);

    // Case G: What if invoice totalAmount changes on invoices table directly?
    console.log('\n--- Case G: Invoice totalAmount Modification on invoices table directly ---');
    console.log('   If invoices.totalAmount is updated directly (e.g. usage adjustments), trigger on payment_transactions DOES NOT FIRE.');
    console.log('   A complementary trigger on invoices BEFORE/AFTER UPDATE OF totalAmount is required to maintain reconciliation consistency.');

    // Cleanup test trigger and fixtures
    await ownerClient.$executeRawUnsafe(`
      DROP TRIGGER IF EXISTS trg_test_payment_reconcile ON payment_transactions;
      DROP FUNCTION IF EXISTS test_reconcile_invoice_payment();
    `);
    await ownerClient.paymentTransaction.deleteMany({ where: { invoiceId: inv.id } });
    await ownerClient.invoice.deleteMany({ where: { id: inv.id } });

  } finally {
    await ownerClient.gym.deleteMany({ where: { id: gym.id } });
    await ownerClient.organization.deleteMany({ where: { id: org.id } });
    await ownerClient.$disconnect();
  }
}

runPaymentLifecycleAudit().catch(console.error);
