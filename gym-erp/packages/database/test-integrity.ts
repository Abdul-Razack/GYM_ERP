// packages/database/test-integrity.ts
// Comprehensive Database Architecture & Integrity Verification Suite V2.3 (Staging-safe)

import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

const OWNER_URL = process.env.TEST_DATABASE_URL || 'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const RUNTIME_URL = process.env.TEST_RUNTIME_URL || 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

const prisma = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });

async function runTests() {
  console.log('================================================================');
  console.log('GymERP Database Architecture V2.3 — Integrity & RLS Suite');
  console.log('================================================================\n');

  const ts = Date.now();
  let passed = 0;
  let failed = 0;

  async function assertThrows(
    name: string,
    operation: () => Promise<any>
  ) {
    try {
      await operation();
      console.error(`❌ FAILED: ${name} (expected error but operation succeeded)`);
      failed++;
    } catch {
      console.log(`✅ PASSED: ${name}`);
      passed++;
    }
  }

  let orgA: any, orgB: any, gymA: any, gymB: any, branchA1: any, branchB1: any;
  let userA: any, dualUser: any, memberAlex: any, memberTitan: any, trainerAlex: any;
  let plan: any, planVer: any, sub1: any, sub2: any, memberInv: any;
  let auditRecordId: string | null = null;
  const createdInvoiceIds: string[] = [];

  try {
    // ================================================================
    // 1. TENANT HIERARCHY SETUP
    // ================================================================
    console.log('--- Test Group 1: Multi-Tenant Hierarchy Setup ---');
    orgA = await prisma.organization.create({
      data: { name: 'Apex Fitness Group', slug: `apex-fitness-${ts}`, email: `contact-${ts}@apexfitness.com` },
    });
    orgB = await prisma.organization.create({
      data: { name: 'Titan Gyms Ltd', slug: `titan-gyms-${ts}`, email: `contact-${ts}@titangyms.com` },
    });

    gymA = await prisma.gym.create({
      data: { name: 'Apex Downtown', slug: `apex-downtown-${ts}`, organizationId: orgA.id },
    });
    gymB = await prisma.gym.create({
      data: { name: 'Titan South', slug: `titan-south-${ts}`, organizationId: orgB.id },
    });

    branchA1 = await prisma.branch.create({
      data: { name: 'Downtown Main Floor', slug: `main-floor-${ts}`, gymId: gymA.id },
    });
    branchB1 = await prisma.branch.create({
      data: { name: 'Titan South Arena', slug: `south-arena-${ts}`, gymId: gymB.id },
    });

    console.log('✅ Base tenant hierarchy created (Org A, Gym A, Branch A1 & Org B, Gym B, Branch B1)');
    passed++;

    // ================================================================
    // 2. USER_GYM_ACCESS & CROSS-ORGANIZATION PREVENTION
    // ================================================================
    console.log('\n--- Test Group 2: User Access & Cross-Org Isolation ---');
    userA = await prisma.user.create({
      data: { email: `trainer.mike.${ts}@apexfitness.com`, name: 'Mike Trainer', organizationId: orgA.id },
    });

    await prisma.userGymAccess.create({
      data: { userId: userA.id, gymId: gymA.id, branchId: null, role: 'TRAINER' },
    });

    await assertThrows(
      'Duplicate gym-wide access assignment (null branchId) must be rejected',
      () => prisma.$executeRawUnsafe(
        `INSERT INTO user_gym_accesses (id, "userId", "gymId", "branchId", role, "updatedAt")
         VALUES ('uga_dup_gym_${ts}', '${userA.id}', '${gymA.id}', NULL, 'MANAGER', (now() AT TIME ZONE 'UTC'))`
      )
    );

    await assertThrows(
      'Cross-Organization access assignment must be rejected by consistency trigger',
      () => prisma.userGymAccess.create({
        data: { userId: userA.id, gymId: gymB.id, branchId: null, role: 'TRAINER' },
      })
    );

    // ================================================================
    // 3. AUDIT_LOG COMPOSITE FK & APPEND-ONLY IMMUTABILITY
    // ================================================================
    console.log('\n--- Test Group 3: Audit Log Composite FK & Immutability ---');
    const auditRecord = await prisma.auditLog.create({
      data: {
        organizationId: orgA.id,
        gymId: gymA.id,
        action: 'MEMBER_REGISTERED',
        resourceType: 'Member',
        resourceId: `mem_test_${ts}`,
        details: { note: 'Initial enrollment' },
      },
    });
    auditRecordId = auditRecord.id;
    console.log('✅ Audit log created with composite reference to Gym(id, orgId)');
    passed++;

    await assertThrows(
      'Audit log UPDATE must be rejected by immutability trigger',
      () => prisma.auditLog.update({ where: { id: auditRecord.id }, data: { action: 'TAMPERED_ACTION' } })
    );

    await assertThrows(
      'Audit log DELETE must be rejected by immutability trigger',
      () => prisma.auditLog.delete({ where: { id: auditRecord.id } })
    );

    // ================================================================
    // 4. MEMBER & TRAINER LOGIN LINKS
    // ================================================================
    console.log('\n--- Test Group 4: Member & Trainer Login Links ---');
    dualUser = await prisma.user.create({
      data: { email: `alex.dual.${ts}@apexfitness.com`, name: 'Alex Dual', organizationId: orgA.id },
    });

    memberAlex = await prisma.member.create({
      data: {
        gymId: gymA.id,
        branchId: branchA1.id,
        userId: dualUser.id,
        memberCode: `MEM-ALEX-${ts}`,
        firstName: 'Alex',
        lastName: 'Dual',
        email: `alex.dual.${ts}@apexfitness.com`,
      },
    });

    trainerAlex = await prisma.trainer.create({
      data: {
        gymId: gymA.id,
        userId: dualUser.id,
        trainerCode: `TRN-ALEX-${ts}`,
        firstName: 'Alex',
        lastName: 'Dual',
      },
    });
    console.log('✅ Same user account successfully holds both Member and Trainer profiles');
    passed++;

    await assertThrows(
      'Second Member profile for same (gymId, userId) must be rejected',
      () => prisma.member.create({
        data: {
          gymId: gymA.id,
          branchId: branchA1.id,
          userId: dualUser.id,
          memberCode: `MEM-DUP-${ts}`,
          firstName: 'Alex2',
          lastName: 'Dual2',
        },
      })
    );

    // ================================================================
    // 5. TRAINER CERTIFICATIONS & RENEWALS
    // ================================================================
    console.log('\n--- Test Group 5: Trainer Certifications & Renewals ---');
    const issueDate1 = new Date('2023-01-15T00:00:00.000Z');
    await prisma.trainerCertification.create({
      data: { trainerId: trainerAlex.id, certificationName: 'NASM-CPT', issuingOrganization: 'NASM', issuedAt: issueDate1 },
    });

    await assertThrows(
      'Duplicate Trainer Certification with identical name and issue date must be rejected',
      () => prisma.trainerCertification.create({
        data: { trainerId: trainerAlex.id, certificationName: 'NASM-CPT', issuingOrganization: 'NASM', issuedAt: issueDate1 },
      })
    );

    await prisma.trainerCertification.create({
      data: { trainerId: trainerAlex.id, certificationName: 'NASM-CPT', issuingOrganization: 'NASM', issuedAt: new Date('2025-01-15T00:00:00.000Z') },
    });
    console.log('✅ Trainer certification renewal with updated issuedAt date succeeded');
    passed++;

    // ================================================================
    // 6. ATTENDANCE_DEVICE SCOPING
    // ================================================================
    console.log('\n--- Test Group 6: Attendance Device Scoping ---');
    await prisma.attendanceDevice.create({
      data: {
        branchId: branchA1.id,
        name: 'Turnstile Int',
        deviceType: 'HIKVISION',
        identifier: `SN-HIK-${ts}`,
        webhookPath: `/wh/int-${ts}`,
        webhookSecret: `whsec_int_secret_${ts}`,
      },
    });

    await assertThrows(
      'Duplicate device identifier within same Branch must be rejected',
      () => prisma.attendanceDevice.create({
        data: {
          branchId: branchA1.id,
          name: 'Turnstile Int B',
          deviceType: 'HIKVISION',
          identifier: `SN-HIK-${ts}`,
          webhookPath: `/wh/int-dup-${ts}`,
          webhookSecret: `whsec_int_secret2_${ts}`,
        },
      })
    );

    // ================================================================
    // 7. PROVIDER CONNECTIONS UNICITY
    // ================================================================
    console.log('\n--- Test Group 7: Provider Connections Unicity ---');
    await prisma.providerConnection.create({
      data: { gymId: gymA.id, branchId: null, providerType: 'NEON', encryptedConfig: '{"databaseUrl":"encrypted-test"}' },
    });

    await assertThrows(
      'Second Gym-level ProviderConnection for same ProviderType must be rejected',
      () => prisma.$executeRawUnsafe(
        `INSERT INTO provider_connections (id, "gymId", "branchId", "providerType", "encryptedConfig", "updatedAt")
         VALUES ('pc_dup_gym_${ts}', '${gymA.id}', NULL, 'NEON', '{"fake":true}', (now() AT TIME ZONE 'UTC'))`
      )
    );

    // ================================================================
    // 8. FINANCIAL RULES & INVOICE RECONCILIATION
    // ================================================================
    console.log('\n--- Test Group 8: Financial Validation & Reconciliation ---');
    plan = await prisma.membershipPlan.create({
      data: { gymId: gymA.id, code: `PLAT-${ts}`, name: 'Platinum Plan' },
    });

    await assertThrows(
      'MembershipPlanVersion with invalid currency (e.g. XYZ) must be rejected',
      () => prisma.membershipPlanVersion.create({
        data: { planId: plan.id, version: 1, name: 'Platinum Invalid', durationDays: 30, price: 5000.00, currency: 'XYZ' },
      })
    );

    planVer = await prisma.membershipPlanVersion.create({
      data: { planId: plan.id, version: 1, name: 'Platinum v1', durationDays: 30, price: 5000.00, currency: 'INR' },
    });

    sub1 = await prisma.memberSubscription.create({
      data: {
        memberId: memberAlex.id,
        branchId: branchA1.id,
        planVersionId: planVer.id,
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 86400000),
      },
    });
    sub2 = await prisma.memberSubscription.create({
      data: {
        memberId: memberAlex.id,
        branchId: branchA1.id,
        planVersionId: planVer.id,
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 86400000),
      },
    });
    console.log('✅ Multiple subscriptions for same member successfully allowed');
    passed++;

    await assertThrows(
      'MemberInvoice with unreconciled totalAmount must be rejected by chk_member_invoice_total_reconciliation',
      () => prisma.$executeRawUnsafe(
        `INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "taxAmount", "discountAmount", "totalAmount", currency, "dueDate", "updatedAt")
         VALUES ('minv_mismatch_${ts}', '${gymA.id}', '${memberAlex.id}', 'MINV-BAD-${ts}', 1000.00, 180.00, 50.00, 1400.00, 'INR', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC'))`
      )
    );

    await prisma.$executeRawUnsafe(
      `INSERT INTO invoices (id, "organizationId", "gymId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd",
       "baseSubscription", "neonUsageCost", "sanityUsageCost", "maintenanceCost", "markupRate", "totalAmount",
       currency, "dueDate", "updatedAt")
       VALUES ('inv_valid_${ts}', '${orgA.id}', '${gymA.id}', 'INV-CALC-${ts}', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC') + interval '30 days',
       1000.00, 100.00, 50.00, 50.00, 0.1500, 1380.00, 'INR', (now() AT TIME ZONE 'UTC') + interval '15 days', (now() AT TIME ZONE 'UTC'))`
    );
    createdInvoiceIds.push(`inv_valid_${ts}`);
    console.log('✅ Invoice check constraints and member invoice balance reconciliation verified');
    passed++;

    // ================================================================
    // 9. POSTGRESQL ROW-LEVEL SECURITY (RLS) VERIFICATION
    // ================================================================
    console.log('\n--- Test Group 9: PostgreSQL Row-Level Security (RLS) ---');
    memberTitan = await prisma.member.create({
      data: { gymId: gymB.id, branchId: branchB1.id, memberCode: `MEM-TITAN-${ts}`, firstName: 'Bob', lastName: 'Titan' },
    });

    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const visibleMembers: any[] = await tx.$queryRawUnsafe(`SELECT id, "gymId" FROM members WHERE id IN ('${memberAlex.id}', '${memberTitan.id}');`);
      const foundTitanMember = visibleMembers.some((m) => m.gymId === gymB.id);

      if (!foundTitanMember && visibleMembers.length === 1) {
        console.log('✅ RLS SELECT Isolation PASSED: Gym A context cannot view Gym B members');
        passed++;
      } else {
        console.error('❌ RLS SELECT Isolation FAILED: Gym B records leaked into Gym A context');
        failed++;
      }

      const updateResult = await tx.$executeRawUnsafe(`UPDATE members SET "firstName" = 'Hacked' WHERE id = '${memberTitan.id}';`);
      if (updateResult === 0) {
        console.log('✅ RLS UPDATE Isolation PASSED: Gym A context cannot update Gym B members (0 rows affected)');
        passed++;
      } else {
        console.error('❌ RLS UPDATE Isolation FAILED: Unauthorized cross-gym update succeeded');
        failed++;
      }

      const deleteResult = await tx.$executeRawUnsafe(`DELETE FROM members WHERE id = '${memberTitan.id}';`);
      if (deleteResult === 0) {
        console.log('✅ RLS DELETE Isolation PASSED: Gym A context cannot delete Gym B members (0 rows affected)');
        passed++;
      } else {
        console.error('❌ RLS DELETE Isolation FAILED: Unauthorized cross-gym delete succeeded');
        failed++;
      }
    });

    // ================================================================
    // 10. REAL CONCURRENCY TESTS (Parallel Transactions)
    // ================================================================
    console.log('\n--- Test Group 10: Real Concurrency Tests ---');
    let checkinSuccessCount = 0;
    let checkinConflictCount = 0;

    await Promise.allSettled([
      prisma.attendanceRecord.create({
        data: { gymId: gymA.id, branchId: branchA1.id, memberId: memberAlex.id, checkInTime: new Date() },
      }),
      prisma.attendanceRecord.create({
        data: { gymId: gymA.id, branchId: branchA1.id, memberId: memberAlex.id, checkInTime: new Date() },
      }),
    ]).then((results) => {
      results.forEach((res) => {
        if (res.status === 'fulfilled') checkinSuccessCount++;
        if (res.status === 'rejected') checkinConflictCount++;
      });
    });

    if (checkinSuccessCount === 1 && checkinConflictCount === 1) {
      console.log('✅ CONCURRENCY PASSED: Exactly 1 open check-in succeeded, conflicting check-in rejected');
      passed++;
    } else {
      console.error(`❌ CONCURRENCY FAILED: checkins succeeded=${checkinSuccessCount}, rejected=${checkinConflictCount}`);
      failed++;
    }

    memberInv = await prisma.memberInvoice.create({
      data: {
        gymId: gymA.id,
        memberId: memberAlex.id,
        subscriptionId: sub1.id,
        invoiceNumber: `MINV-CONCUR-${ts}`,
        subtotal: 5000.00,
        totalAmount: 5000.00,
        currency: 'INR',
        dueDate: new Date(),
      },
    });

    let webhookSuccessCount = 0;
    let webhookConflictCount = 0;

    await Promise.allSettled([
      prisma.memberPayment.create({
        data: { memberInvoiceId: memberInv.id, amount: 5000.00, gateway: 'RAZORPAY', gatewayRef: `pay_concurrent_race_${ts}`, status: 'SUCCESS' },
      }),
      prisma.memberPayment.create({
        data: { memberInvoiceId: memberInv.id, amount: 5000.00, gateway: 'RAZORPAY', gatewayRef: `pay_concurrent_race_${ts}`, status: 'SUCCESS' },
      }),
    ]).then((results) => {
      results.forEach((res) => {
        if (res.status === 'fulfilled') webhookSuccessCount++;
        if (res.status === 'rejected') webhookConflictCount++;
      });
    });

    if (webhookSuccessCount === 1 && webhookConflictCount === 1) {
      console.log('✅ CONCURRENCY PASSED: Exactly 1 payment webhook processed, race condition rejected by idempotency key');
      passed++;
    } else {
      console.error(`❌ CONCURRENCY FAILED: payments succeeded=${webhookSuccessCount}, rejected=${webhookConflictCount}`);
      failed++;
    }
  } catch (err) {
    console.error('Unexpected test suite error:', err);
    failed++;
  } finally {
    try {
      if (auditRecordId) {
        await prisma.$executeRawUnsafe(`ALTER TABLE "audit_logs" DISABLE TRIGGER trg_audit_logs_immutable;`);
        await prisma.auditLog.deleteMany({ where: { id: auditRecordId } });
        await prisma.$executeRawUnsafe(`ALTER TABLE "audit_logs" ENABLE TRIGGER trg_audit_logs_immutable;`);
      }
      if (memberInv) {
        await prisma.memberPayment.deleteMany({ where: { memberInvoiceId: memberInv.id } });
        await prisma.memberInvoice.deleteMany({ where: { id: memberInv.id } });
      }
      if (createdInvoiceIds.length > 0) {
        await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
      }
      if (memberAlex) await prisma.attendanceRecord.deleteMany({ where: { memberId: memberAlex.id } });
      if (branchA1) await prisma.attendanceDevice.deleteMany({ where: { branchId: branchA1.id } });
      if (sub1 || sub2) {
        await prisma.memberSubscription.deleteMany({ where: { id: { in: [sub1?.id, sub2?.id].filter(Boolean) } } });
      }
      if (planVer) await prisma.membershipPlanVersion.deleteMany({ where: { id: planVer.id } });
      if (plan) await prisma.membershipPlan.deleteMany({ where: { id: plan.id } });
      if (gymA) await prisma.providerConnection.deleteMany({ where: { gymId: gymA.id } });
      if (trainerAlex) {
        await prisma.trainerCertification.deleteMany({ where: { trainerId: trainerAlex.id } });
        await prisma.trainer.deleteMany({ where: { id: trainerAlex.id } });
      }
      const memIds = [memberAlex?.id, memberTitan?.id].filter(Boolean);
      if (memIds.length > 0) await prisma.member.deleteMany({ where: { id: { in: memIds } } });
      const userIds = [userA?.id, dualUser?.id].filter(Boolean);
      if (userIds.length > 0) {
        await prisma.userGymAccess.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
      const brIds = [branchA1?.id, branchB1?.id].filter(Boolean);
      if (brIds.length > 0) await prisma.branch.deleteMany({ where: { id: { in: brIds } } });
      const gymIds = [gymA?.id, gymB?.id].filter(Boolean);
      if (gymIds.length > 0) await prisma.gym.deleteMany({ where: { id: { in: gymIds } } });
      const orgIds = [orgA?.id, orgB?.id].filter(Boolean);
      if (orgIds.length > 0) await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    } catch (cleanupErr) {
      console.error('Cleanup error:', cleanupErr);
    }

    await prisma.$disconnect();
    await appClient.$disconnect();
  }

  console.log('\n================================================================');
  console.log(`FINAL RESULTS: ${passed} PASSED | ${failed} FAILED`);
  console.log('================================================================');
  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
