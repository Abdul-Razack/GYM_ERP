import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

const OWNER_URL = process.env.TEST_DATABASE_URL || 'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const RUNTIME_URL = process.env.TEST_RUNTIME_URL || 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });

async function testConcurrency() {
  console.log('================================================================');
  console.log('GYMERP V2.3: CONCURRENCY & RACE CONDITIONS TEST');
  console.log('================================================================\n');

  let failed = 0;
  const ts = Date.now();
  const org = await ownerClient.organization.create({ data: { name: 'Race Org', slug: `race-org-${ts}`, email: `race-${ts}@example.com` } });
  const gym = await ownerClient.gym.create({ data: { name: 'Race Gym', slug: `race-gym-${ts}`, organizationId: org.id, currency: 'INR' } });
  const branch = await ownerClient.branch.create({ data: { gymId: gym.id, name: 'Race Branch', slug: `race-br-${ts}` } });
  const member = await ownerClient.member.create({
    data: { gymId: gym.id, branchId: branch.id, memberCode: `RM-${ts}`, firstName: 'Race', lastName: 'Member' },
  });

  const invoice = await ownerClient.invoice.create({
    data: {
      organizationId: org.id, gymId: gym.id, invoiceNumber: `INV-RACE-${ts}`,
      billingPeriodStart: new Date(), billingPeriodEnd: new Date(Date.now() + 30 * 86400000),
      baseSubscription: 1000, neonUsageCost: 100, sanityUsageCost: 50, maintenanceCost: 50, markupRate: 0.15, totalAmount: 1380.00,
      currency: 'INR', status: 'PENDING', dueDate: new Date(Date.now() + 15 * 86400000),
    },
  });

  try {
    // ----------------------------------------------------------------
    // 1. Concurrent Check-in Race Condition (Open check-in unicity)
    // ----------------------------------------------------------------
    console.log('--- 1. Testing Concurrent Check-ins for Same Member ---');
    const checkinPromises = Array.from({ length: 10 }).map((_, idx) => {
      return withTenant(appClient, { gymId: gym.id, orgId: org.id }, async (tx) => {
        return tx.$executeRaw`
          INSERT INTO attendance_records (id, "gymId", "branchId", "memberId", method, "checkInTime", "updatedAt")
          VALUES (${`att-race-${ts}-${idx}`}, ${gym.id}, ${branch.id}, ${member.id}, 'MANUAL', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'));
        `;
      }).catch((err) => ({ error: err.message }));
    });

    const checkinResults = await Promise.all(checkinPromises);
    const successfulCheckins = checkinResults.filter((r) => typeof r === 'number' && r > 0).length;
    const failedCheckins = checkinResults.filter((r) => typeof r === 'object' && 'error' in r).length;

    console.log(`Parallel check-in attempts: 10`);
    console.log(`Successful check-ins: ${successfulCheckins}`);
    console.log(`Blocked check-ins (by unique index): ${failedCheckins}`);

    if (successfulCheckins === 1 && failedCheckins === 9) {
      console.log('✅ [PASS] Partial index attendance_one_open_checkin_per_member prevented concurrent open check-ins.');
    } else {
      console.error(`❌ [FAIL] Expected 1 success and 9 rejections, got ${successfulCheckins}/${failedCheckins}`);
      failed++;
    }

    // ----------------------------------------------------------------
    // 2. Concurrent Payment Processing & Overpayment Guard
    // ----------------------------------------------------------------
    console.log('\n--- 2. Testing Concurrent Payment Processing (Overpayment Guard) ---');
    const paymentPromises = Array.from({ length: 5 }).map((_, idx) => {
      return withTenant(appClient, { gymId: gym.id, orgId: org.id }, async (tx) => {
        return tx.$executeRaw`
          INSERT INTO payment_transactions (id, "invoiceId", amount, currency, gateway, "gatewayRef", status, "updatedAt")
          VALUES (${`pt-race-${ts}-${idx}`}, ${invoice.id}, 1380.00, 'INR', 'STRIPE', ${`ref-race-${ts}-${idx}`}, 'SUCCESS', (now() AT TIME ZONE 'UTC'));
        `;
      }).catch((err) => ({ error: err.message }));
    });

    const paymentResults = await Promise.all(paymentPromises);
    const successfulPayments = paymentResults.filter((r) => typeof r === 'number' && r > 0).length;
    const rejectedPayments = paymentResults.filter((r) => typeof r === 'object' && 'error' in r);
    const deadlockCount = rejectedPayments.filter((r) => String(r.error).includes('40P01') || String(r.error).toLowerCase().includes('deadlock')).length;
    console.log(`Parallel full payments inserted: ${successfulPayments} of 5 (rejected=${rejectedPayments.length}, deadlocks=${deadlockCount})`);

    const totalPaidResult: any[] = await ownerClient.$queryRaw`
      SELECT COALESCE(SUM(amount), 0) AS total_paid FROM payment_transactions WHERE "invoiceId" = ${invoice.id} AND status = 'SUCCESS';
    `;
    const totalPaid = Number(totalPaidResult[0]?.total_paid || 0);
    console.log(`Invoice totalAmount: 1380.00 | Total payments recorded in DB: ${totalPaid}`);

    const refreshedInvoice = await ownerClient.invoice.findUnique({ where: { id: invoice.id } });
    console.log(`Invoice status in DB: ${refreshedInvoice?.status}`);

    if (
      successfulPayments === 1 &&
      rejectedPayments.length === 4 &&
      deadlockCount === 0 &&
      totalPaid === 1380 &&
      refreshedInvoice?.status === 'PAID' &&
      refreshedInvoice?.paidAt !== null
    ) {
      console.log('✅ [PASS] Hardened invoice lock + reconciliation trigger serialized 5 parallel payments: 1 PAID, 4 rejected without deadlocks.');
    } else {
      console.error('❌ [FAIL] Concurrent payment overpayment guard failed!');
      failed++;
    }
  } finally {
    await ownerClient.paymentTransaction.deleteMany({ where: { invoiceId: invoice.id } });
    await ownerClient.invoice.deleteMany({ where: { id: invoice.id } });
    await ownerClient.attendanceRecord.deleteMany({ where: { memberId: member.id } });
    await ownerClient.member.deleteMany({ where: { id: member.id } });
    await ownerClient.branch.deleteMany({ where: { id: branch.id } });
    await ownerClient.gym.deleteMany({ where: { id: gym.id } });
    await ownerClient.organization.deleteMany({ where: { id: org.id } });

    await ownerClient.$disconnect();
    await appClient.$disconnect();
  }

  if (failed > 0) {
    process.exit(1);
  }
}

testConcurrency().catch((e) => {
  console.error(e);
  process.exit(1);
});
