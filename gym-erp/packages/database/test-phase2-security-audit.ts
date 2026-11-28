import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

const OWNER_URL = process.env.TEST_DATABASE_URL || 'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const RUNTIME_URL = process.env.TEST_RUNTIME_URL || 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });

interface TestResult {
  test: string;
  category: string;
  passed: boolean;
  actualResult: string;
  riskSeverity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
}

const results: TestResult[] = [];

function record(test: string, category: string, passed: boolean, actualResult: string, riskSeverity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW') {
  results.push({ test, category, passed, actualResult, riskSeverity });
  const icon = passed ? '✅ [PASS]' : `❌ [FAIL - ${riskSeverity}]`;
  console.log(`${icon} ${test} -> ${actualResult}`);
}

async function runSecurityAudit() {
  console.log('================================================================');
  console.log('GYMERP V2.3: EXHAUSTIVE MULTI-TENANT SECURITY AUDIT');
  console.log('Connecting as: gym_app_user (strictly restricted non-owner)');
  console.log('================================================================\n');

  const ts = Date.now();
  const orgA = await ownerClient.organization.create({ data: { name: 'Audit Org A', slug: `audit-org-a-${ts}`, email: `a-${ts}@example.com` } });
  const orgB = await ownerClient.organization.create({ data: { name: 'Audit Org B', slug: `audit-org-b-${ts}`, email: `b-${ts}@example.com` } });

  const gymA = await ownerClient.gym.create({ data: { name: 'Audit Gym A', slug: `gym-a-${ts}`, organizationId: orgA.id, currency: 'INR' } });
  const gymB = await ownerClient.gym.create({ data: { name: 'Audit Gym B', slug: `gym-b-${ts}`, organizationId: orgB.id, currency: 'INR' } });

  const branchA = await ownerClient.branch.create({ data: { gymId: gymA.id, name: 'Branch A', slug: `br-a-${ts}` } });
  const branchB = await ownerClient.branch.create({ data: { gymId: gymB.id, name: 'Branch B', slug: `br-b-${ts}` } });

  const memberA = await ownerClient.member.create({
    data: { gymId: gymA.id, branchId: branchA.id, memberCode: `MA-${ts}`, firstName: 'Alice', lastName: 'A' },
  });
  const memberB = await ownerClient.member.create({
    data: { gymId: gymB.id, branchId: branchB.id, memberCode: `MB-${ts}`, firstName: 'Bob', lastName: 'B' },
  });

  const trainerA = await ownerClient.trainer.create({
    data: { gymId: gymA.id, trainerCode: `TA-${ts}`, firstName: 'Trainer', lastName: 'A' },
  });
  const trainerB = await ownerClient.trainer.create({
    data: { gymId: gymB.id, trainerCode: `TB-${ts}`, firstName: 'Trainer', lastName: 'B' },
  });

  const planA = await ownerClient.membershipPlan.create({
    data: { gymId: gymA.id, code: `PA-${ts}`, name: 'Plan A' },
  });
  const planB = await ownerClient.membershipPlan.create({
    data: { gymId: gymB.id, code: `PB-${ts}`, name: 'Plan B' },
  });

  const planVerA = await ownerClient.membershipPlanVersion.create({
    data: { planId: planA.id, version: 1, name: 'Plan A v1', durationDays: 30, price: 100, currency: 'INR', maxFreezeDays: 5 },
  });
  const planVerB = await ownerClient.membershipPlanVersion.create({
    data: { planId: planB.id, version: 1, name: 'Plan B v1', durationDays: 30, price: 100, currency: 'INR', maxFreezeDays: 5 },
  });

  const subA = await ownerClient.memberSubscription.create({
    data: {
      memberId: memberA.id, branchId: branchA.id, planVersionId: planVerA.id,
      startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'ACTIVE',
    },
  });
  const subB = await ownerClient.memberSubscription.create({
    data: {
      memberId: memberB.id, branchId: branchB.id, planVersionId: planVerB.id,
      startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'ACTIVE',
    },
  });

  const devA = await ownerClient.attendanceDevice.create({
    data: { branchId: branchA.id, name: 'Dev A', identifier: `D-A-${ts}`, deviceType: 'BIOMETRIC', webhookPath: `wh-a-${ts}`, webhookSecret: `whsec_a_${ts}` },
  });
  const devB = await ownerClient.attendanceDevice.create({
    data: { branchId: branchB.id, name: 'Dev B', identifier: `D-B-${ts}`, deviceType: 'BIOMETRIC', webhookPath: `wh-b-${ts}`, webhookSecret: `whsec_b_${ts}` },
  });

  const attA = await ownerClient.attendanceRecord.create({
    data: { gymId: gymA.id, branchId: branchA.id, memberId: memberA.id, deviceId: devA.id, method: 'BIOMETRIC', checkInTime: new Date() },
  });
  const attB = await ownerClient.attendanceRecord.create({
    data: { gymId: gymB.id, branchId: branchB.id, memberId: memberB.id, deviceId: devB.id, method: 'BIOMETRIC', checkInTime: new Date() },
  });

  const connA = await ownerClient.providerConnection.create({
    data: { gymId: gymA.id, branchId: branchA.id, providerType: 'NEON', status: 'CONNECTED', encryptedConfig: 'enc_a' },
  });
  const connB = await ownerClient.providerConnection.create({
    data: { gymId: gymB.id, branchId: branchB.id, providerType: 'NEON', status: 'CONNECTED', encryptedConfig: 'enc_b' },
  });

  const invA = await ownerClient.invoice.create({
    data: {
      organizationId: orgA.id, gymId: gymA.id, invoiceNumber: `INV-A-${ts}`,
      billingPeriodStart: new Date(), billingPeriodEnd: new Date(Date.now() + 30 * 86400000),
      baseSubscription: 1000, neonUsageCost: 100, sanityUsageCost: 50, maintenanceCost: 50, markupRate: 0.15, totalAmount: 1380.00,
      currency: 'INR', status: 'PENDING', dueDate: new Date(Date.now() + 15 * 86400000),
    },
  });
  const invB = await ownerClient.invoice.create({
    data: {
      organizationId: orgB.id, gymId: gymB.id, invoiceNumber: `INV-B-${ts}`,
      billingPeriodStart: new Date(), billingPeriodEnd: new Date(Date.now() + 30 * 86400000),
      baseSubscription: 1000, neonUsageCost: 100, sanityUsageCost: 50, maintenanceCost: 50, markupRate: 0.15, totalAmount: 1380.00,
      currency: 'INR', status: 'PENDING', dueDate: new Date(Date.now() + 15 * 86400000),
    },
  });

  const payA = await ownerClient.paymentTransaction.create({
    data: { invoiceId: invA.id, amount: 1380.00, currency: 'INR', gateway: 'STRIPE', gatewayRef: `ref-a-${ts}`, status: 'SUCCESS' },
  });
  const payB = await ownerClient.paymentTransaction.create({
    data: { invoiceId: invB.id, amount: 1380.00, currency: 'INR', gateway: 'STRIPE', gatewayRef: `ref-b-${ts}`, status: 'SUCCESS' },
  });

  const audA = await ownerClient.auditLog.create({
    data: { organizationId: orgA.id, gymId: gymA.id, action: 'AUDIT_A', resourceType: 'Member', resourceId: memberA.id },
  });
  const audB = await ownerClient.auditLog.create({
    data: { organizationId: orgB.id, gymId: gymB.id, action: 'AUDIT_B', resourceType: 'Member', resourceId: memberB.id },
  });

  try {
    // 1. Members Isolation
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const readB: any[] = await tx.$queryRaw`SELECT id FROM members WHERE id = ${memberB.id};`;
      record('Gym A cannot read Gym B members', 'RLS_SELECT', readB.length === 0, `Returned ${readB.length} rows`, 'CRITICAL');

      const modB = await tx.$executeRaw`UPDATE members SET "firstName" = 'HACK' WHERE id = ${memberB.id};`;
      record('Gym A cannot modify Gym B members', 'RLS_UPDATE', modB === 0, `Updated ${modB} rows`, 'CRITICAL');

      const delB = await tx.$executeRaw`DELETE FROM members WHERE id = ${memberB.id};`;
      record('Gym A cannot delete Gym B members', 'RLS_DELETE', delB === 0, `Deleted ${delB} rows`, 'CRITICAL');
    });

    // 2. Invoices & Payments Isolation
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const readInvB: any[] = await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${invB.id};`;
      record('Gym A cannot access Gym B invoices', 'RLS_SELECT', readInvB.length === 0, `Returned ${readInvB.length} rows`, 'CRITICAL');

      const readPayB: any[] = await tx.$queryRaw`SELECT id FROM payment_transactions WHERE id = ${payB.id};`;
      record('Gym A cannot access Gym B payments', 'RLS_SELECT', readPayB.length === 0, `Returned ${readPayB.length} rows`, 'CRITICAL');
    });

    // 3. Attendance, Trainers, Subscriptions, Devices, Integrations
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const readAttB: any[] = await tx.$queryRaw`SELECT id FROM attendance_records WHERE id = ${attB.id};`;
      record('Gym A cannot access Gym B attendance', 'RLS_SELECT', readAttB.length === 0, `Returned ${readAttB.length} rows`, 'HIGH');

      const readTrnB: any[] = await tx.$queryRaw`SELECT id FROM trainers WHERE id = ${trainerB.id};`;
      record('Gym A cannot access Gym B trainers', 'RLS_SELECT', readTrnB.length === 0, `Returned ${readTrnB.length} rows`, 'HIGH');

      const readSubB: any[] = await tx.$queryRaw`SELECT id FROM member_subscriptions WHERE id = ${subB.id};`;
      record('Gym A cannot access Gym B subscriptions', 'RLS_SELECT', readSubB.length === 0, `Returned ${readSubB.length} rows`, 'HIGH');

      const readDevB: any[] = await tx.$queryRaw`SELECT id FROM attendance_devices WHERE id = ${devB.id};`;
      record('Gym A cannot access Gym B devices', 'RLS_SELECT', readDevB.length === 0, `Returned ${readDevB.length} rows`, 'HIGH');

      const readConnB: any[] = await tx.$queryRaw`SELECT id FROM provider_connections WHERE id = ${connB.id};`;
      record('Gym A cannot access Gym B provider integrations', 'RLS_SELECT', readConnB.length === 0, `Returned ${readConnB.length} rows`, 'HIGH');
    });

    // 4. Audit Logs Isolation
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const readAudB: any[] = await tx.$queryRaw`SELECT id FROM audit_logs WHERE id = ${audB.id};`;
      record('Gym A cannot access Gym B audit logs', 'RLS_SELECT', readAudB.length === 0, `Returned ${readAudB.length} rows`, 'CRITICAL');
    });

    // 5. Organization Level Isolation
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const readOrgB: any[] = await tx.$queryRaw`SELECT id, name, slug FROM organizations WHERE id = ${orgB.id};`;
      record("Gym A cannot access another organization's records", 'RLS_SELECT', readOrgB.length === 0, `Returned ${readOrgB.length} rows`, 'CRITICAL');
    });

    // 6. Fail-Safe Context Handling
    const noContextMembers: any[] = await appClient.$queryRaw`SELECT id FROM members;`;
    record('Missing tenant context fails safely', 'FAIL_CLOSED', noContextMembers.length === 0, `Returned ${noContextMembers.length} rows`, 'CRITICAL');

    await withTenant(appClient, { gymId: gymA.id, orgId: orgB.id }, async (tx) => {
      const mismatchGyms: any[] = await tx.$queryRaw`SELECT id FROM gyms WHERE id = ${gymA.id};`;
      record('Unauthorized gym context cannot be established', 'MISMATCH_CHECK', mismatchGyms.length === 0, `Returned ${mismatchGyms.length} rows`, 'CRITICAL');
    });

    // 7. Context Leakage & Connection Pooling
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$queryRaw`SELECT 1;`;
    });
    const directQueryAfter: any[] = await appClient.$queryRaw`SELECT current_setting('app.current_gym_id', true) as gym;`;
    const leakedGym = directQueryAfter[0]?.gym || '';
    record('Pooled database connections cannot retain another request tenant context', 'POOL_LEAK', leakedGym === '', `Retained setting: '${leakedGym}'`, 'CRITICAL');

    // 8. UPDATE / INSERT Cross-Tenant Boundary Movement
    let moveFailed = false;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      try {
        await tx.$executeRaw`UPDATE members SET "gymId" = ${gymB.id} WHERE id = ${memberA.id};`;
      } catch {
        moveFailed = true;
      }
    });
    const checkA = await ownerClient.member.findUnique({ where: { id: memberA.id } });
    record('UPDATE cannot move a record into another tenant', 'RLS_UPDATE', moveFailed && checkA?.gymId === gymA.id, moveFailed ? 'Rejected by immutability trigger' : `gymId is ${checkA?.gymId}`, 'CRITICAL');

    let insertCrossFailed = false;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      try {
        await tx.$executeRaw`
          INSERT INTO members (id, "gymId", "branchId", "memberCode", "firstName", "lastName", status, "updatedAt")
          VALUES ('mem-fake-leak', ${gymB.id}, ${branchB.id}, 'FL-1', 'Fake', 'Leak', 'ACTIVE'::"MemberStatus", (now() AT TIME ZONE 'UTC'));
        `;
      } catch {
        insertCrossFailed = true;
      }
    });
    record('INSERT cannot create records belonging to another tenant', 'RLS_INSERT', insertCrossFailed, insertCrossFailed ? 'Rejected by WITH CHECK policy' : 'INSERT SUCCEEDED (LEAK)', 'CRITICAL');
  } finally {
    try {
      await ownerClient.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;');
      await ownerClient.auditLog.deleteMany({ where: { id: { in: [audA.id, audB.id] } } });
      await ownerClient.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;');

      await ownerClient.paymentTransaction.deleteMany({ where: { id: { in: [payA.id, payB.id] } } });
      await ownerClient.invoice.deleteMany({ where: { id: { in: [invA.id, invB.id] } } });
      await ownerClient.attendanceRecord.deleteMany({ where: { id: { in: [attA.id, attB.id] } } });
      await ownerClient.attendanceDevice.deleteMany({ where: { id: { in: [devA.id, devB.id] } } });
      await ownerClient.providerConnection.deleteMany({ where: { id: { in: [connA.id, connB.id] } } });
      await ownerClient.memberSubscription.deleteMany({ where: { id: { in: [subA.id, subB.id] } } });
      await ownerClient.membershipPlanVersion.deleteMany({ where: { id: { in: [planVerA.id, planVerB.id] } } });
      await ownerClient.membershipPlan.deleteMany({ where: { id: { in: [planA.id, planB.id] } } });
      await ownerClient.member.deleteMany({ where: { id: { in: [memberA.id, memberB.id] } } });
      await ownerClient.trainer.deleteMany({ where: { id: { in: [trainerA.id, trainerB.id] } } });
      await ownerClient.branch.deleteMany({ where: { id: { in: [branchA.id, branchB.id] } } });
      await ownerClient.gym.deleteMany({ where: { id: { in: [gymA.id, gymB.id] } } });
      await ownerClient.organization.deleteMany({ where: { id: { in: [orgA.id, orgB.id] } } });
    } catch (cleanupErr) {
      console.error('Cleanup error:', cleanupErr);
    }

    await ownerClient.$disconnect();
    await appClient.$disconnect();
  }

  console.log('\n================================================================');
  console.log('PHASE 2 SECURITY AUDIT TEST SUMMARY:');
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
  console.log('================================================================');
  if (failedCount > 0) {
    process.exit(1);
  }
}

runSecurityAudit().catch((e) => {
  console.error(e);
  process.exit(1);
});
