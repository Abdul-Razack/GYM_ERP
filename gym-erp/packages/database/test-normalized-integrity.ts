import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

const OWNER_URL = process.env.TEST_DATABASE_URL || 'postgresql://abdul-razack-a@localhost/gym_erp_central?host=/var/run/postgresql';
const RUNTIME_URL = process.env.TEST_RUNTIME_URL || 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central';

const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });

async function runNormalizedIntegrityTests() {
  console.log('================================================================');
  console.log('GYMERP V2.3 COMPLETE DATABASE NORMALIZATION VERIFICATION SUITE');
  console.log('================================================================\n');

  const ts = Date.now();
  let passed = 0;
  let failed = 0;

  function assertTest(condition: boolean, name: string, detail?: string) {
    if (condition) {
      console.log(`✅ [PASS] ${name}`);
      passed++;
    } else {
      console.error(`❌ [FAIL] ${name} ${detail ? `(${detail})` : ''}`);
      failed++;
    }
  }

  let orgA: any, orgB: any, gymA: any, gymB: any, branchA: any, branchB: any;
  let userA: any, userB: any, memberA: any, trainerA: any, trainerB: any;
  let plan: any, planVer1: any, planVer2: any, subscription: any, attRecord: any;
  let validAssignment: any, freeze1: any;

  try {
    // -------------------------------------------------------------------------
    // 1. Verify Trigger Function Ownership & Hardening (gym_auth_definer)
    // -------------------------------------------------------------------------
    console.log('--- 1. Verify Trigger Function Ownership & Hardening ---');
    const procOwners: any[] = await ownerClient.$queryRawUnsafe(`
      SELECT p.proname, r.rolname 
      FROM pg_proc p 
      JOIN pg_roles r ON p.proowner = r.oid 
      WHERE p.proname IN (
        'fn_enforce_user_gym_access_organization',
        'fn_validate_member_user_organization',
        'fn_validate_trainer_user_organization',
        'fn_check_trainer_assignment_same_gym',
        'fn_reconcile_member_payment',
        'fn_check_subscription_freeze_cumulative',
        'fn_validate_subscription_date_change',
        'fn_check_subscription_freeze_immutability',
        'fn_check_subscription_same_gym',
        'fn_lock_member_invoice_for_payment',
        'fn_guard_member_invoice_total',
        'fn_lock_invoice_for_payment_transaction',
        'fn_reconcile_payment_transaction'
      );
    `);

    const expectedFunctions = [
      'fn_enforce_user_gym_access_organization',
      'fn_validate_member_user_organization',
      'fn_validate_trainer_user_organization',
      'fn_check_trainer_assignment_same_gym',
      'fn_reconcile_member_payment',
      'fn_check_subscription_freeze_cumulative',
      'fn_validate_subscription_date_change',
      'fn_check_subscription_freeze_immutability',
      'fn_check_subscription_same_gym',
      'fn_lock_member_invoice_for_payment',
      'fn_guard_member_invoice_total',
      'fn_lock_invoice_for_payment_transaction',
      'fn_reconcile_payment_transaction',
    ];

    for (const fn of expectedFunctions) {
      const row = procOwners.find((p) => p.proname === fn);
      assertTest(row && row.rolname === 'gym_auth_definer', `${fn} is owned by gym_auth_definer`, `owner: ${row?.rolname}`);
    }

    // -------------------------------------------------------------------------
    // 2. Setup Isolated Multi-Tenant Test Data
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Setting Up Test Fixtures ---');
    orgA = await ownerClient.organization.create({
      data: { name: 'Norm Org A', slug: `norm-org-a-${ts}`, email: `norm-org-a-${ts}@test.com` },
    });
    orgB = await ownerClient.organization.create({
      data: { name: 'Norm Org B', slug: `norm-org-b-${ts}`, email: `norm-org-b-${ts}@test.com` },
    });

    gymA = await ownerClient.gym.create({
      data: { name: 'Norm Gym A1', slug: `norm-gym-a1-${ts}`, organizationId: orgA.id, currency: 'INR' },
    });
    gymB = await ownerClient.gym.create({
      data: { name: 'Norm Gym B1', slug: `norm-gym-b1-${ts}`, organizationId: orgB.id, currency: 'INR' },
    });

    branchA = await ownerClient.branch.create({
      data: { gymId: gymA.id, name: 'Norm Branch A1', slug: `norm-br-a1-${ts}` },
    });
    branchB = await ownerClient.branch.create({
      data: { gymId: gymB.id, name: 'Norm Branch B1', slug: `norm-br-b1-${ts}` },
    });

    userA = await ownerClient.user.create({
      data: { organizationId: orgA.id, email: `usera-${ts}@test.com`, name: 'User A' },
    });
    userB = await ownerClient.user.create({
      data: { organizationId: orgB.id, email: `userb-${ts}@test.com`, name: 'User B' },
    });

    memberA = await ownerClient.member.create({
      data: {
        gymId: gymA.id,
        branchId: branchA.id,
        userId: userA.id,
        memberCode: `MA-${ts}`,
        firstName: 'Alice',
        lastName: 'Member',
      },
    });

    trainerA = await ownerClient.trainer.create({
      data: {
        gymId: gymA.id,
        userId: userA.id,
        trainerCode: `TA-${ts}`,
        firstName: 'Bob',
        lastName: 'Trainer',
      },
    });

    trainerB = await ownerClient.trainer.create({
      data: {
        gymId: gymB.id,
        userId: userB.id,
        trainerCode: `TB-${ts}`,
        firstName: 'Charlie',
        lastName: 'Trainer',
      },
    });

    assertTest(true, 'Test fixtures created cleanly');

    // -------------------------------------------------------------------------
    // 3. Plan Versioning & Subscription Immutability
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Plan Versioning & Subscription Immutability ---');
    plan = await ownerClient.membershipPlan.create({
      data: {
        gymId: gymA.id,
        code: `PLAN_VIP_${ts}`,
        name: 'VIP Annual',
        description: 'VIP Membership Plan',
      },
    });

    planVer1 = await ownerClient.membershipPlanVersion.create({
      data: {
        planId: plan.id,
        version: 1,
        name: 'VIP Annual 2026',
        durationDays: 365,
        price: 12000.00,
        currency: 'INR',
        maxFreezeDays: 30,
      },
    });

    const subStartDate = new Date('2026-01-01T00:00:00Z');
    const subEndDate = new Date('2026-12-31T00:00:00Z');

    subscription = await ownerClient.memberSubscription.create({
      data: {
        memberId: memberA.id,
        planVersionId: planVer1.id,
        branchId: branchA.id,
        startDate: subStartDate,
        endDate: subEndDate,
        status: 'ACTIVE',
      },
    });

    assertTest(subscription.planVersionId === planVer1.id, 'Subscription references planVersionId');

    // Create plan version 2 (price change)
    planVer2 = await ownerClient.membershipPlanVersion.create({
      data: {
        planId: plan.id,
        version: 2,
        name: 'VIP Annual 2027',
        durationDays: 365,
        price: 15000.00,
        currency: 'INR',
        maxFreezeDays: 30,
      },
    });

    // Verify existing subscription remains pinned to v1 price
    const subFetched = await ownerClient.memberSubscription.findUnique({
      where: { id: subscription.id },
      include: { planVersion: true },
    });
    assertTest(
      Number(subFetched?.planVersion.price) === 12000.00 && subFetched?.planVersion.version === 1,
      'Existing subscription remains bound to Version 1 (price 12000.00) despite Version 2 creation'
    );

    // -------------------------------------------------------------------------
    // 4. Native PostgreSQL STORED Generated Column (Attendance durationMinutes)
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Native STORED Generated Column for Attendance ---');
    const checkIn = new Date('2026-06-01T10:00:00Z');
    const checkOut = new Date('2026-06-01T11:45:00Z'); // 105 minutes

    attRecord = await ownerClient.attendanceRecord.create({
      data: {
        gymId: gymA.id,
        branchId: branchA.id,
        memberId: memberA.id,
        method: 'QR_CODE',
        checkInTime: checkIn,
        checkOutTime: checkOut,
      },
    });

    const attFetched: any = await ownerClient.$queryRawUnsafe(`
      SELECT id, "durationMinutes" FROM attendance_records WHERE id = '${attRecord.id}';
    `);
    assertTest(
      attFetched[0]?.durationMinutes === 105,
      'STORED generated column durationMinutes accurately computes 105 minutes on insert',
      `got: ${attFetched[0]?.durationMinutes}`
    );

    // Update checkOutTime to 2 hours later
    const newCheckOut = new Date('2026-06-01T12:00:00Z'); // 120 minutes
    await ownerClient.attendanceRecord.update({
      where: { id: attRecord.id },
      data: { checkOutTime: newCheckOut },
    });

    const attUpdated: any = await ownerClient.$queryRawUnsafe(`
      SELECT id, "durationMinutes" FROM attendance_records WHERE id = '${attRecord.id}';
    `);
    assertTest(
      attUpdated[0]?.durationMinutes === 120,
      'STORED generated column durationMinutes automatically recalculates to 120 minutes on update'
    );

    // -------------------------------------------------------------------------
    // 5. Financial Balance CHECK Constraint on Member Invoices
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Financial Breakdown & Balance Constraint on Member Invoices ---');
    // Mismatched total (totalAmount != subtotal + taxAmount - discountAmount)
    let rejectedInvoiceMismatch = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "taxAmount", "discountAmount", "totalAmount", currency, "dueDate", status, "updatedAt")
        VALUES ('inv_fail_${ts}', '${gymA.id}', '${memberA.id}', 'INV-FAIL-${ts}', 1000.00, 180.00, 50.00, 9999.00, 'INR', NOW(), 'PENDING', NOW());
      `);
    } catch (e: any) {
      rejectedInvoiceMismatch = e.message.includes('chk_member_invoice_total_reconciliation');
    }
    assertTest(rejectedInvoiceMismatch, 'chk_member_invoice_total_reconciliation rejected mismatched total (9999 != 1000 + 180 - 50)');

    // Reconciled invoice (1000 + 180 - 50 = 1130)
    await ownerClient.$executeRawUnsafe(`
      INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "taxAmount", "discountAmount", "totalAmount", currency, "dueDate", status, "updatedAt")
      VALUES ('inv_pass_${ts}', '${gymA.id}', '${memberA.id}', 'INV-PASS-${ts}', 1000.00, 180.00, 50.00, 1130.00, 'INR', NOW(), 'PENDING', NOW());
    `);
    assertTest(true, 'Accepted reconciled invoice total (1130.00 = 1000.00 + 180.00 - 50.00)');

    // -------------------------------------------------------------------------
    // 6. Anti-Overpayment, Partial Settlement & Refund Reconciliation Trigger
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Anti-Overpayment, Settlement & Refund Trigger on Payments ---');
    // Overpayment attempt (2000 on 1130 invoice)
    let rejectedOverpayment = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt")
        VALUES ('pay_fail_${ts}', 'inv_pass_${ts}', 2000.00, 'STRIPE', 'ch_over_${ts}', 'SUCCESS', NOW());
      `);
    } catch (e: any) {
      rejectedOverpayment = e.message.includes('Payment exceeds invoice total');
    }
    assertTest(rejectedOverpayment, 'trg_reconcile_member_payment rejected overpayment (2000.00 on 1130.00 invoice)');

    // Partial payment: 600.00
    await ownerClient.$executeRawUnsafe(`
      INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt")
      VALUES ('pay_p1_${ts}', 'inv_pass_${ts}', 600.00, 'STRIPE', 'ch_p1_${ts}', 'SUCCESS', NOW());
    `);
    const invPartial: any = await ownerClient.$queryRawUnsafe(`
      SELECT status, "paidAt" FROM member_invoices WHERE id = 'inv_pass_${ts}';
    `);
    assertTest(
      invPartial[0]?.status === 'PARTIALLY_PAID' && invPartial[0]?.paidAt === null,
      'Invoice status transitioned to PARTIALLY_PAID with null paidAt on partial payment'
    );

    // Full payment completion: remaining 530.00
    await ownerClient.$executeRawUnsafe(`
      INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt")
      VALUES ('pay_p2_${ts}', 'inv_pass_${ts}', 530.00, 'STRIPE', 'ch_p2_${ts}', 'SUCCESS', NOW());
    `);
    const invFull: any = await ownerClient.$queryRawUnsafe(`
      SELECT status, "paidAt" FROM member_invoices WHERE id = 'inv_pass_${ts}';
    `);
    assertTest(
      invFull[0]?.status === 'PAID' && invFull[0]?.paidAt !== null,
      'Invoice status transitioned to PAID with non-null paidAt timestamp upon full settlement'
    );

    // Refund reconciliation: refund 200 on first payment
    await ownerClient.$executeRawUnsafe(`
      UPDATE member_payments SET "refundedAmount" = 200.00 WHERE id = 'pay_p1_${ts}';
    `);
    const invRefunded: any = await ownerClient.$queryRawUnsafe(`
      SELECT status, "paidAt" FROM member_invoices WHERE id = 'inv_pass_${ts}';
    `);
    assertTest(
      invRefunded[0]?.status === 'PARTIALLY_PAID' && invRefunded[0]?.paidAt === null,
      'Invoice status automatically reverted to PARTIALLY_PAID and cleared paidAt upon partial refund'
    );

    // -------------------------------------------------------------------------
    // 7. Cross-Tenant & Cross-Gym Triggers
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Cross-Tenant and Cross-Gym Validation Triggers ---');
    // Cross-org member user linking (User B from Org B into Member in Gym A / Org A)
    let rejectedCrossOrgMember = false;
    try {
      await ownerClient.member.create({
        data: {
          gymId: gymA.id,
          userId: userB.id,
          memberCode: `M_CROSS_${ts}`,
          firstName: 'Evil',
          lastName: 'Cross',
        },
      });
    } catch (e: any) {
      rejectedCrossOrgMember = e.message.includes('does not belong to Gym');
    }
    assertTest(rejectedCrossOrgMember, 'trg_validate_member_user_organization rejected cross-org user linking');

    // Cross-gym trainer assignment (Trainer B from Gym B assigned to Member A in Gym A)
    let rejectedCrossGymTrainer = false;
    try {
      await ownerClient.trainerAssignment.create({
        data: {
          trainerId: trainerB.id,
          memberId: memberA.id,
          startDate: new Date(),
        },
      });
    } catch (e: any) {
      rejectedCrossGymTrainer = e.message.includes('belong to different gyms');
    }
    assertTest(rejectedCrossGymTrainer, 'trg_check_trainer_assignment_same_gym rejected cross-gym trainer assignment');

    // Valid same-gym trainer assignment
    validAssignment = await ownerClient.trainerAssignment.create({
      data: {
        trainerId: trainerA.id,
        memberId: memberA.id,
        startDate: new Date(),
      },
    });
    assertTest(validAssignment.id !== undefined, 'Same-gym trainer assignment accepted successfully');

    // -------------------------------------------------------------------------
    // 8. Subscription Freeze GiST Non-Overlap & Cumulative Limit
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Subscription Freeze Non-Overlap & Cumulative Limit ---');
    // Freeze 1: 10 days (2026-03-01 to 2026-03-11)
    freeze1 = await ownerClient.subscriptionFreeze.create({
      data: {
        subscriptionId: subscription.id,
        startDate: new Date('2026-03-01'),
        endDate: new Date('2026-03-11'),
        reason: 'Vacation',
      },
    });
    assertTest(freeze1.id !== undefined, 'First freeze (10 days) created successfully');

    // Overlapping freeze attempt (2026-03-05 to 2026-03-15) - Rejected by GiST
    let rejectedOverlappingFreeze = false;
    try {
      await ownerClient.subscriptionFreeze.create({
        data: {
          subscriptionId: subscription.id,
          startDate: new Date('2026-03-05'),
          endDate: new Date('2026-03-15'),
          reason: 'Overlap',
        },
      });
    } catch (e: any) {
      rejectedOverlappingFreeze = e.message.includes('subscription_freezes_no_overlap') || e.message.includes('conflicting key');
    }
    assertTest(rejectedOverlappingFreeze, 'GiST exclusion constraint rejected overlapping freeze dates');

    // Freeze exceeding cumulative limit (maxFreezeDays is 30, already used 10, adding 25 -> 35 total)
    let rejectedCumulativeFreeze = false;
    try {
      await ownerClient.subscriptionFreeze.create({
        data: {
          subscriptionId: subscription.id,
          startDate: new Date('2026-04-01'),
          endDate: new Date('2026-04-26'), // 25 days -> total 35 > 30
          reason: 'Exceed',
        },
      });
    } catch (e: any) {
      rejectedCumulativeFreeze = e.message.includes('Cumulative freeze days');
    }
    assertTest(rejectedCumulativeFreeze, 'Cumulative limit trigger rejected freeze exceeding plan maxFreezeDays (35 > 30)');

    // Immutability of subscriptionId
    let rejectedFreezeSubscriptionMutation = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        UPDATE subscription_freezes SET "subscriptionId" = 'sub_fake_other' WHERE id = '${freeze1.id}';
      `);
    } catch (e: any) {
      rejectedFreezeSubscriptionMutation = e.message.includes('subscriptionId is immutable');
    }
    assertTest(rejectedFreezeSubscriptionMutation, 'trg_subscription_freeze_immutability rejected reassigning freeze to different subscription');

    // Subscription date change validation (attempt to shrink subscription window so active freeze falls outside)
    let rejectedSubDateShrink = false;
    try {
      await ownerClient.memberSubscription.update({
        where: { id: subscription.id },
        data: { startDate: new Date('2026-03-05') }, // after freeze start 2026-03-01
      });
    } catch (e: any) {
      rejectedSubDateShrink = e.message.includes('Cannot modify subscription dates');
    }
    assertTest(rejectedSubDateShrink, 'trg_validate_subscription_date_change rejected subscription date shrink covering active freezes');

    // -------------------------------------------------------------------------
    // 9. Fail-Closed Row-Level Security (RLS) under gym_app_user
    // -------------------------------------------------------------------------
    console.log('\n--- 9. Fail-Closed Relational Row-Level Security (RLS) ---');
    // (a) No tenant context set -> Must return 0 rows (fail-closed)
    const emptyContextSubs: any[] = await appClient.$queryRawUnsafe(`
      SELECT * FROM member_subscriptions WHERE id = '${subscription.id}';
    `);
    assertTest(emptyContextSubs.length === 0, 'RLS fail-closed: 0 subscriptions visible when app.current_gym_id is unset');

    const emptyContextFreezes: any[] = await appClient.$queryRawUnsafe(`
      SELECT * FROM subscription_freezes WHERE id = '${freeze1.id}';
    `);
    assertTest(emptyContextFreezes.length === 0, 'RLS fail-closed: 0 freezes visible when app.current_gym_id is unset');

    const emptyContextInvoices: any[] = await appClient.$queryRawUnsafe(`
      SELECT * FROM member_invoices WHERE id = 'inv_pass_${ts}';
    `);
    assertTest(emptyContextInvoices.length === 0, 'RLS fail-closed: 0 invoices visible when app.current_gym_id is unset');

    // (b) Tenant context set to Gym A -> Rows visible
    const gymASubs: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      return tx.$queryRawUnsafe(`SELECT id FROM member_subscriptions WHERE id = '${subscription.id}';`);
    });
    assertTest(gymASubs.length === 1, 'RLS authorized: subscription visible when app.current_gym_id = gymA');

    const gymAFreezes: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      return tx.$queryRawUnsafe(`SELECT id FROM subscription_freezes WHERE id = '${freeze1.id}';`);
    });
    assertTest(gymAFreezes.length === 1, 'RLS authorized: freeze visible via relational parent link when app.current_gym_id = gymA');

    // (c) Tenant context set to Gym B -> 0 rows visible (tenant isolation)
    const gymBSubs: any[] = await withTenant(appClient, { gymId: gymB.id }, async (tx) => {
      return tx.$queryRawUnsafe(`SELECT id FROM member_subscriptions WHERE id = '${subscription.id}';`);
    });
    assertTest(gymBSubs.length === 0, 'RLS tenant isolation: 0 subscriptions visible when app.current_gym_id = gymB');

    const gymBFreezes: any[] = await withTenant(appClient, { gymId: gymB.id }, async (tx) => {
      return tx.$queryRawUnsafe(`SELECT id FROM subscription_freezes WHERE id = '${freeze1.id}';`);
    });
    assertTest(gymBFreezes.length === 0, 'RLS tenant isolation: 0 freezes visible when app.current_gym_id = gymB');

    // -------------------------------------------------------------------------
    // 10. Database Hardening & Concurrency Guards (as gym_app_user)
    // -------------------------------------------------------------------------
    console.log('\n--- 10. Hardening Guards, Tenant Composite FKs & Deadlock-Free Concurrency ---');
    const memberB = await ownerClient.member.create({
      data: { gymId: gymB.id, branchId: branchB.id, memberCode: `MB-${ts}`, firstName: 'Bob', lastName: 'GymB' },
    });
    const planB = await ownerClient.membershipPlan.create({
      data: { gymId: gymB.id, code: `PLAN_B_${ts}`, name: 'Plan B' },
    });
    const planVerB = await ownerClient.membershipPlanVersion.create({
      data: { planId: planB.id, version: 1, name: 'Plan B v1', durationDays: 30, price: 2000, currency: 'INR', maxFreezeDays: 0 },
    });
    const devA = await ownerClient.attendanceDevice.create({
      data: {
        branchId: branchA.id, name: 'Dev A', deviceType: 'RFID', identifier: `DEV-A-${ts}`,
        webhookPath: `/wh/test-a-${ts}`, webhookSecret: `whsec_test_a_${ts}`, isActive: true,
      },
    });
    const devB = await ownerClient.attendanceDevice.create({
      data: {
        branchId: branchB.id, name: 'Dev B', deviceType: 'RFID', identifier: `DEV-B-${ts}`,
        webhookPath: `/wh/test-b-${ts}`, webhookSecret: `whsec_test_b_${ts}`, isActive: true,
      },
    });

    // 10.1 Cross-gym subscription rejected (check_violation)
    let crossSubRejected = false;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO member_subscriptions (id, "memberId", "planVersionId", "branchId", "startDate", "endDate", status, "updatedAt")
          VALUES ('sub_cross_${ts}', '${memberA.id}', '${planVerB.id}', '${branchA.id}', NOW(), NOW() + INTERVAL '30 days', 'ACTIVE', NOW());
        `);
      } catch (e: any) {
        crossSubRejected = e.message.includes('not in the same gym') || e.message.includes('23514');
      }
    });
    assertTest(crossSubRejected, 'fn_check_subscription_same_gym rejected cross-gym subscription (check_violation)');

    // 10.2 Member with branchId from another gym rejected (foreign_key_violation)
    let crossMemberBranchRejected = false;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO members (id, "gymId", "branchId", "memberCode", "firstName", "lastName", status, "updatedAt")
          VALUES ('mem_cross_br_${ts}', '${gymA.id}', '${branchB.id}', 'MCB-${ts}', 'Cross', 'Br', 'ACTIVE', NOW());
        `);
      } catch (e: any) {
        crossMemberBranchRejected = e.message.includes('members_branchId_gymId_fkey') || e.message.includes('23503');
      }
    });
    assertTest(crossMemberBranchRejected, 'members_branchId_gymId_fkey rejected member with foreign branchId (foreign_key_violation)');

    // 10.3 Invoice mismatched member/gym or member/subscription rejected
    let crossInvGymRejected = false;
    let crossInvSubRejected = false;
    await withTenant(appClient, { gymId: gymB.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
          VALUES ('inv_cg_${ts}', '${gymB.id}', '${memberA.id}', 'INV-CG-${ts}', 500, 500, 'INR', NOW(), 'PENDING', NOW());
        `);
      } catch (e: any) {
        crossInvGymRejected = e.message.includes('member_invoices_memberId_gymId_fkey') || e.message.includes('23503');
      }
    });
    const memberA2 = await ownerClient.member.create({
      data: { gymId: gymA.id, branchId: branchA.id, memberCode: `MA2-${ts}`, firstName: 'Dan', lastName: 'Member' },
    });
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO member_invoices (id, "gymId", "memberId", "subscriptionId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
          VALUES ('inv_cs_${ts}', '${gymA.id}', '${memberA2.id}', '${subscription.id}', 'INV-CS-${ts}', 500, 500, 'INR', NOW(), 'PENDING', NOW());
        `);
      } catch (e: any) {
        crossInvSubRejected = e.message.includes('member_invoices_subscriptionId_memberId_fkey') || e.message.includes('23503');
      }
    });
    assertTest(crossInvGymRejected, 'member_invoices_memberId_gymId_fkey rejected cross-gym invoice');
    assertTest(crossInvSubRejected, 'member_invoices_subscriptionId_memberId_fkey rejected mismatched subscription owner');

    // 10.4 Cross-branch attendance device rejected
    let crossDeviceRejected = false;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO attendance_records (id, "gymId", "branchId", "memberId", "deviceId", method, "checkInTime", "updatedAt")
          VALUES ('att_cd_${ts}', '${gymA.id}', '${branchA.id}', '${memberA.id}', '${devB.id}', 'RFID', NOW(), NOW());
        `);
      } catch (e: any) {
        crossDeviceRejected = e.message.includes('attendance_records_deviceId_branchId_fkey') || e.message.includes('23503');
      }
    });
    assertTest(crossDeviceRejected, 'attendance_records_deviceId_branchId_fkey rejected cross-branch device');

    // 10.5 Duplicate webhookPath rejected + auth_resolve_device_tenant returns 1 row
    let dupWebhookRejected = false;
    let resolvedRows: any[] = [];
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      resolvedRows = await tx.$queryRawUnsafe(`SELECT * FROM public.auth_resolve_device_tenant('/wh/test-a-${ts}');`);
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO attendance_devices (id, "branchId", name, "deviceType", identifier, "webhookPath", "webhookSecret", "updatedAt")
          VALUES ('dev_dup_${ts}', '${branchA.id}', 'Dup', 'RFID', 'DUP-${ts}', '/wh/test-a-${ts}', 'whsec_dup', NOW());
        `);
      } catch (e: any) {
        dupWebhookRejected = e.message.includes('attendance_devices_webhookPath_key') || e.message.includes('23505');
      }
    });
    assertTest(dupWebhookRejected, 'attendance_devices_webhookPath_key rejected duplicate webhookPath (unique_violation)');
    assertTest(
      resolvedRows.length === 1 && resolvedRows[0].gymId === gymA.id && resolvedRows[0].organizationId === orgA.id,
      'auth_resolve_device_tenant resolved deviceId/gymId/branchId/organizationId accurately'
    );

    // 10.6 Immutable members.gymId and member_payments.memberInvoiceId + invoice total guard
    let gymImmutableRejected = false;
    let payMoveRejected = false;
    let invLowerRejected = false;
    let statusMatrixValid = false;
    let paidAtPreserved = false;
    let auditBlocked = false;

    const invMoveSrcId = `inv_ms_${ts}`;
    const invMoveDstId = `inv_md_${ts}`;
    const invOverdueId = `inv_od_${ts}`;
    const invCancelId = `inv_cn_${ts}`;
    const invPaidId = `inv_pd_${ts}`;
    const payPaidId = `pay_pd_${ts}`;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`UPDATE members SET "gymId" = '${gymB.id}' WHERE id = '${memberA.id}';`);
      } catch (e: any) {
        gymImmutableRejected = e.message.includes('members.gymId is immutable') || e.message.includes('23001');
      }
    });

    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt") VALUES
        ('${invMoveSrcId}', '${gymA.id}', '${memberA.id}', 'INV-MS-${ts}', 500, 500, 'INR', NOW(), 'PENDING', NOW()),
        ('${invMoveDstId}', '${gymA.id}', '${memberA.id}', 'INV-MD-${ts}', 500, 500, 'INR', NOW(), 'PENDING', NOW()),
        ('${invOverdueId}', '${gymA.id}', '${memberA.id}', 'INV-OD-${ts}', 500, 500, 'INR', NOW(), 'OVERDUE', NOW()),
        ('${invCancelId}', '${gymA.id}', '${memberA.id}', 'INV-CN-${ts}', 500, 500, 'INR', NOW(), 'CANCELLED', NOW()),
        ('${invPaidId}',    '${gymA.id}', '${memberA.id}', 'INV-PD-${ts}', 500, 500, 'INR', NOW(), 'PENDING', NOW());
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt") VALUES
        ('pay_ms_${ts}', '${invMoveSrcId}', 500, 'MANUAL', 'ref_ms_${ts}', 'SUCCESS', NOW()),
        ('pay_od_${ts}', '${invOverdueId}', 500, 'MANUAL', 'ref_od_${ts}', 'FAILED',  NOW()),
        ('pay_cn_${ts}', '${invCancelId}',  500, 'MANUAL', 'ref_cn_${ts}', 'SUCCESS', NOW()),
        ('${payPaidId}', '${invPaidId}',    500, 'MANUAL', 'ref_pd_${ts}', 'SUCCESS', NOW());
      `);
      const stRows: any[] = await tx.$queryRawUnsafe(`SELECT id, status::text FROM member_invoices WHERE id IN ('${invOverdueId}', '${invCancelId}');`);
      const od = stRows.find((r) => r.id === invOverdueId)?.status;
      const cn = stRows.find((r) => r.id === invCancelId)?.status;
      statusMatrixValid = od === 'OVERDUE' && cn === 'CANCELLED';
    });

    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`UPDATE member_payments SET "memberInvoiceId" = '${invMoveDstId}' WHERE id = 'pay_ms_${ts}';`);
      } catch (e: any) {
        payMoveRejected = e.message.includes('memberInvoiceId is immutable') || e.message.includes('23001');
      }
    });

    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`UPDATE member_invoices SET "discountAmount" = 200, "totalAmount" = 300 WHERE id = '${invPaidId}';`);
      } catch (e: any) {
        invLowerRejected = e.message.includes('below amount already paid') || e.message.includes('23514');
      }
    });

    const initialPaidRow: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      return tx.$queryRawUnsafe(`SELECT "paidAt" FROM member_invoices WHERE id = '${invPaidId}';`);
    });
    await new Promise((r) => setTimeout(r, 150));
    const afterNoopRow: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE member_payments SET status = 'SUCCESS' WHERE id = '${payPaidId}';`);
      return tx.$queryRawUnsafe(`SELECT "paidAt" FROM member_invoices WHERE id = '${invPaidId}';`);
    });
    paidAtPreserved =
      initialPaidRow[0]?.paidAt instanceof Date &&
      afterNoopRow[0]?.paidAt instanceof Date &&
      initialPaidRow[0].paidAt.getTime() === afterNoopRow[0].paidAt.getTime();

    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`TRUNCATE TABLE audit_logs;`);
      } catch (e: any) {
        auditBlocked = e.message.includes('permission denied') || e.message.includes('immutable');
      }
    });

    assertTest(gymImmutableRejected, 'fn_forbid_column_change rejected UPDATE of members.gymId');
    assertTest(payMoveRejected, 'fn_lock_member_invoice_for_payment rejected moving member_payments.memberInvoiceId');
    assertTest(invLowerRejected, 'fn_guard_member_invoice_total rejected lowering invoice total below amount paid');
    assertTest(statusMatrixValid, 'OVERDUE + FAILED stays OVERDUE and CANCELLED + SUCCESS stays CANCELLED');
    assertTest(paidAtPreserved, 'PAID invoice no-op payment status update preserved exact paidAt');
    assertTest(auditBlocked, 'gym_app_user blocked from TRUNCATE on audit_logs');

    // 10.7 Parallel concurrency without deadlocks on BOTH member_payments and payment_transactions
    const memConcInvId = `inv_mconc_${ts}`;
    const b2bConcInvId = `inv_bconc_${ts}`;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
        VALUES ('${memConcInvId}', '${gymA.id}', '${memberA.id}', 'INV-MCONC-${ts}', 1200, 1200, 'INR', NOW(), 'PENDING', NOW());
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO invoices (id, "organizationId", "gymId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd", "baseSubscription", "totalAmount", currency, status, "dueDate", "updatedAt")
        VALUES ('${b2bConcInvId}', '${orgA.id}', '${gymA.id}', 'BINV-CONC-${ts}', NOW(), NOW() + INTERVAL '30 days', 1200, 1200, 'INR', 'PENDING', NOW() + INTERVAL '15 days', NOW());
      `);
    });

    const memPayResults = await Promise.all(
      Array.from({ length: 12 }).map((_, i) =>
        withTenant(appClient, { gymId: gymA.id }, async (tx) => {
          return tx.$executeRawUnsafe(`
            INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt")
            VALUES ('mp_conc_${ts}_${i}', '${memConcInvId}', 100, 'STRIPE', 'mp_ref_${ts}_${i}', 'SUCCESS', NOW());
          `);
        }).catch((e) => e)
      )
    );
    const b2bTxResults = await Promise.all(
      Array.from({ length: 12 }).map((_, i) =>
        withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
          return tx.$executeRawUnsafe(`
            INSERT INTO payment_transactions (id, "invoiceId", amount, currency, gateway, "gatewayRef", status, "updatedAt")
            VALUES ('ptx_conc_${ts}_${i}', '${b2bConcInvId}', 100, 'INR', 'STRIPE', 'ptx_ref_${ts}_${i}', 'SUCCESS', NOW());
          `);
        }).catch((e) => e)
      )
    );
    const memConcAllOk = memPayResults.every((r) => typeof r === 'number');
    const b2bConcAllOk = b2bTxResults.every((r) => typeof r === 'number');
    assertTest(memConcAllOk, '12 parallel member_payments SUCCESS inserts finished with zero deadlocks');
    assertTest(b2bConcAllOk, '12 parallel payment_transactions SUCCESS inserts finished with zero deadlocks');

    // -------------------------------------------------------------------------
    // Tests A-E: Comprehensive Hardening, Refunds, Attendance Key & Triggers
    // -------------------------------------------------------------------------
    console.log('\n--- Tests A-E: Overpayment Concurrency, Delete/Refund Triggers, Attendance Tenant Key & Access Check ---');

    // Test A: Concurrent OVER-payment (invoice 1000, 12 parallel SUCCESS payments of 100 -> 10 succeed, 2 fail check_violation, 0 deadlocks, PAID, sum=1000)
    const testAMemInvId = `inv_ta_mem_${ts}`;
    const testAB2bInvId = `inv_ta_b2b_${ts}`;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
        VALUES ('${testAMemInvId}', '${gymA.id}', '${memberA.id}', 'INV-TA-MEM-${ts}', 1000, 1000, 'INR', NOW(), 'PENDING', NOW());
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO invoices (id, "organizationId", "gymId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd", "baseSubscription", "totalAmount", currency, status, "dueDate", "updatedAt")
        VALUES ('${testAB2bInvId}', '${orgA.id}', '${gymA.id}', 'BINV-TA-${ts}', NOW(), NOW() + INTERVAL '30 days', 1000, 1000, 'INR', 'PENDING', NOW() + INTERVAL '15 days', NOW());
      `);
    });

    const testAMemResults = await Promise.allSettled(
      Array.from({ length: 12 }).map((_, i) =>
        withTenant(appClient, { gymId: gymA.id }, async (tx) => {
          return tx.$executeRawUnsafe(`
            INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt")
            VALUES ('mp_ta_${ts}_${i}', '${testAMemInvId}', 100, 'STRIPE', 'mp_ta_ref_${ts}_${i}', 'SUCCESS', NOW());
          `);
        })
      )
    );
    const testAMemOk = testAMemResults.filter((r) => r.status === 'fulfilled');
    const testAMemFail = testAMemResults.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    const testAMemCheckViol = testAMemFail.filter((r) => String(r.reason?.message).includes('23514') || String(r.reason?.message).includes('Payment exceeds invoice total'));
    const testAMemDeadlocks = testAMemFail.filter((r) => String(r.reason?.message).includes('40P01') || String(r.reason?.message).toLowerCase().includes('deadlock'));
    const testAMemInvRow: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      return tx.$queryRawUnsafe(`
        SELECT i.status, i."paidAt", COALESCE((SELECT SUM(p.amount) FROM member_payments p WHERE p."memberInvoiceId" = i.id AND p.status = 'SUCCESS'), 0)::float8 AS sum_paid
        FROM member_invoices i WHERE i.id = '${testAMemInvId}';
      `);
    });
    console.log(`  [Test A member_payments] succeeded=${testAMemOk.length}, failed=${testAMemFail.length}, check_violation=${testAMemCheckViol.length}, deadlocks=${testAMemDeadlocks.length}, status=${testAMemInvRow[0]?.status}, sum_paid=${testAMemInvRow[0]?.sum_paid}`);
    assertTest(
      testAMemOk.length === 10 &&
      testAMemFail.length === 2 &&
      testAMemCheckViol.length === 2 &&
      testAMemDeadlocks.length === 0 &&
      testAMemInvRow[0]?.status === 'PAID' &&
      testAMemInvRow[0]?.paidAt !== null &&
      testAMemInvRow[0]?.sum_paid === 1000,
      'Test A (member_payments): 10/12 succeeded, 2 failed 23514 check_violation, 0 deadlocks, PAID, sum=1000'
    );

    const testAB2bResults = await Promise.allSettled(
      Array.from({ length: 12 }).map((_, i) =>
        withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
          return tx.$executeRawUnsafe(`
            INSERT INTO payment_transactions (id, "invoiceId", amount, currency, gateway, "gatewayRef", status, "updatedAt")
            VALUES ('ptx_ta_${ts}_${i}', '${testAB2bInvId}', 100, 'INR', 'STRIPE', 'ptx_ta_ref_${ts}_${i}', 'SUCCESS', NOW());
          `);
        })
      )
    );
    const testAB2bOk = testAB2bResults.filter((r) => r.status === 'fulfilled');
    const testAB2bFail = testAB2bResults.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    const testAB2bCheckViol = testAB2bFail.filter((r) => String(r.reason?.message).includes('23514') || String(r.reason?.message).includes('Payment exceeds invoice total'));
    const testAB2bDeadlocks = testAB2bFail.filter((r) => String(r.reason?.message).includes('40P01') || String(r.reason?.message).toLowerCase().includes('deadlock'));
    const testAB2bInvRow: any[] = await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      return tx.$queryRawUnsafe(`
        SELECT i.status, i."paidAt", COALESCE((SELECT SUM(p.amount) FROM payment_transactions p WHERE p."invoiceId" = i.id AND p.status = 'SUCCESS'), 0)::float8 AS sum_paid
        FROM invoices i WHERE i.id = '${testAB2bInvId}';
      `);
    });
    console.log(`  [Test A payment_transactions] succeeded=${testAB2bOk.length}, failed=${testAB2bFail.length}, check_violation=${testAB2bCheckViol.length}, deadlocks=${testAB2bDeadlocks.length}, status=${testAB2bInvRow[0]?.status}, sum_paid=${testAB2bInvRow[0]?.sum_paid}`);
    assertTest(
      testAB2bOk.length === 10 &&
      testAB2bFail.length === 2 &&
      testAB2bCheckViol.length === 2 &&
      testAB2bDeadlocks.length === 0 &&
      testAB2bInvRow[0]?.status === 'PAID' &&
      testAB2bInvRow[0]?.paidAt !== null &&
      testAB2bInvRow[0]?.sum_paid === 1000,
      'Test A (payment_transactions): 10/12 succeeded, 2 failed 23514 check_violation, 0 deadlocks, PAID, sum=1000'
    );

    // Test B: Delete a SUCCESS payment (check gym_app_user DELETE denial + DELETE trigger reconciliation via ownerClient)
    const testBMemInvId = `inv_tb_mem_${ts}`;
    const testBB2bInvId = `inv_tb_b2b_${ts}`;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
        VALUES ('${testBMemInvId}', '${gymA.id}', '${memberA.id}', 'INV-TB-MEM-${ts}', 200, 200, 'INR', NOW(), 'PENDING', NOW());
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt") VALUES
        ('mp_tb_1_${ts}', '${testBMemInvId}', 100, 'STRIPE', 'mp_tb_ref1_${ts}', 'SUCCESS', NOW()),
        ('mp_tb_2_${ts}', '${testBMemInvId}', 100, 'STRIPE', 'mp_tb_ref2_${ts}', 'SUCCESS', NOW());
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO invoices (id, "organizationId", "gymId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd", "baseSubscription", "totalAmount", currency, status, "dueDate", "updatedAt")
        VALUES ('${testBB2bInvId}', '${orgA.id}', '${gymA.id}', 'BINV-TB-${ts}', NOW(), NOW() + INTERVAL '30 days', 200, 200, 'INR', 'PENDING', NOW() + INTERVAL '15 days', NOW());
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO payment_transactions (id, "invoiceId", amount, currency, gateway, "gatewayRef", status, "updatedAt") VALUES
        ('ptx_tb_1_${ts}', '${testBB2bInvId}', 100, 'INR', 'STRIPE', 'ptx_tb_ref1_${ts}', 'SUCCESS', NOW()),
        ('ptx_tb_2_${ts}', '${testBB2bInvId}', 100, 'INR', 'STRIPE', 'ptx_tb_ref2_${ts}', 'SUCCESS', NOW());
      `);
    });

    let appMemDeleteDenied = false;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`DELETE FROM member_payments WHERE id = 'mp_tb_1_${ts}';`);
      } catch (e: any) {
        appMemDeleteDenied = String(e.message).includes('permission denied') || String(e.message).includes('42501');
      }
    });
    let appB2bDeleteDenied = false;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`DELETE FROM payment_transactions WHERE id = 'ptx_tb_1_${ts}';`);
      } catch (e: any) {
        appB2bDeleteDenied = String(e.message).includes('permission denied') || String(e.message).includes('42501');
      }
    });
    console.log(`  [Test B privileges] gym_app_user DELETE denied on member_payments=${appMemDeleteDenied}, payment_transactions=${appB2bDeleteDenied}`);
    assertTest(appMemDeleteDenied && appB2bDeleteDenied, 'Test B: gym_app_user has no DELETE privilege on member_payments or payment_transactions (42501 denied)');

    await ownerClient.$executeRawUnsafe(`DELETE FROM member_payments WHERE id = 'mp_tb_1_${ts}';`);
    const bMemAfter1: any[] = await ownerClient.$queryRawUnsafe(`SELECT status, "paidAt" FROM member_invoices WHERE id = '${testBMemInvId}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM member_payments WHERE id = 'mp_tb_2_${ts}';`);
    const bMemAfter2: any[] = await ownerClient.$queryRawUnsafe(`SELECT status, "paidAt" FROM member_invoices WHERE id = '${testBMemInvId}';`);
    console.log(`  [Test B member_payments DELETE trigger] after 1st delete: ${bMemAfter1[0]?.status} paidAt=${bMemAfter1[0]?.paidAt}; after 2nd delete: ${bMemAfter2[0]?.status} paidAt=${bMemAfter2[0]?.paidAt}`);
    assertTest(
      bMemAfter1[0]?.status === 'PARTIALLY_PAID' && bMemAfter1[0]?.paidAt === null &&
      bMemAfter2[0]?.status === 'PENDING' && bMemAfter2[0]?.paidAt === null,
      'Test B (member_payments DELETE trigger): PAID -> PARTIALLY_PAID -> PENDING and paidAt cleared'
    );

    await ownerClient.$executeRawUnsafe(`DELETE FROM payment_transactions WHERE id = 'ptx_tb_1_${ts}';`);
    const bB2bAfter1: any[] = await ownerClient.$queryRawUnsafe(`SELECT status, "paidAt" FROM invoices WHERE id = '${testBB2bInvId}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM payment_transactions WHERE id = 'ptx_tb_2_${ts}';`);
    const bB2bAfter2: any[] = await ownerClient.$queryRawUnsafe(`SELECT status, "paidAt" FROM invoices WHERE id = '${testBB2bInvId}';`);
    console.log(`  [Test B payment_transactions DELETE trigger] after 1st delete: ${bB2bAfter1[0]?.status} paidAt=${bB2bAfter1[0]?.paidAt}; after 2nd delete: ${bB2bAfter2[0]?.status} paidAt=${bB2bAfter2[0]?.paidAt}`);
    assertTest(
      bB2bAfter1[0]?.status === 'PARTIALLY_PAID' && bB2bAfter1[0]?.paidAt === null &&
      bB2bAfter2[0]?.status === 'PENDING' && bB2bAfter2[0]?.paidAt === null,
      'Test B (payment_transactions DELETE trigger): PAID -> PARTIALLY_PAID -> PENDING and paidAt cleared'
    );

    // Test C: Partial refund then full refund via refundedAmount
    const testCMemInvId = `inv_tc_mem_${ts}`;
    const testCPayId = `mp_tc_${ts}`;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
        VALUES ('${testCMemInvId}', '${gymA.id}', '${memberA.id}', 'INV-TC-MEM-${ts}', 200, 200, 'INR', NOW(), 'PENDING', NOW());
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt")
        VALUES ('${testCPayId}', '${testCMemInvId}', 200, 'STRIPE', 'mp_tc_ref_${ts}', 'SUCCESS', NOW());
      `);
    });
    const cPaidRow: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => tx.$queryRawUnsafe(`SELECT status, "paidAt" FROM member_invoices WHERE id = '${testCMemInvId}';`));
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE member_payments SET "refundedAmount" = 50 WHERE id = '${testCPayId}';`);
    });
    const cPartRow: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => tx.$queryRawUnsafe(`SELECT status, "paidAt" FROM member_invoices WHERE id = '${testCMemInvId}';`));
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE member_payments SET "refundedAmount" = 200 WHERE id = '${testCPayId}';`);
    });
    const cFullRow: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => tx.$queryRawUnsafe(`SELECT status, "paidAt" FROM member_invoices WHERE id = '${testCMemInvId}';`));
    console.log(`  [Test C refunds] paid=${cPaidRow[0]?.status}/${cPaidRow[0]?.paidAt !== null}, partial=${cPartRow[0]?.status}/paidAt=${cPartRow[0]?.paidAt}, full=${cFullRow[0]?.status}/paidAt=${cFullRow[0]?.paidAt}`);
    assertTest(
      cPaidRow[0]?.status === 'PAID' && cPaidRow[0]?.paidAt !== null &&
      cPartRow[0]?.status === 'PARTIALLY_PAID' && cPartRow[0]?.paidAt === null &&
      cFullRow[0]?.status === 'PENDING' && cFullRow[0]?.paidAt === null,
      'Test C: partial refund -> PARTIALLY_PAID (paidAt NULL), full refund -> PENDING (paidAt NULL)'
    );

    // Test D: Attendance tenant key checks (gym_app_user via withTenant)
    let attMismatchRejected = false;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO attendance_records (id, "gymId", "branchId", "memberId", method, "checkInTime", "updatedAt")
          VALUES ('att_td_mis_${ts}', '${gymA.id}', '${branchB.id}', '${memberA.id}', 'MANUAL', NOW(), NOW());
        `);
      } catch (e: any) {
        attMismatchRejected = String(e.message).includes('attendance_records_branchId_gymId_fkey') || String(e.message).includes('23503');
      }
    });
    let attMissingGymRejected = false;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO attendance_records (id, "branchId", "memberId", method, "checkInTime", "updatedAt")
          VALUES ('att_td_nogym_${ts}', '${branchA.id}', '${memberA.id}', 'MANUAL', NOW(), NOW());
        `);
      } catch (e: any) {
        const msg = String(e.message);
        attMissingGymRejected = msg.includes('42501') || msg.includes('23502') || msg.includes('row-level security policy');
      }
    });
    let attMissingGymNotNullRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO attendance_records (id, "branchId", "memberId", method, "checkInTime", "updatedAt")
        VALUES ('att_td_nogym_own_${ts}', '${branchA.id}', '${memberA.id}', 'MANUAL', NOW(), NOW());
      `);
    } catch (e: any) {
      const msg = String(e.message);
      attMissingGymNotNullRejected = msg.includes('23502') || msg.toLowerCase().includes('null value in column "gymId"');
    }
    const attD_AId = `att_td_a_${ts}`;
    const attD_BId = `att_td_b_${ts}`;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO attendance_records (id, "gymId", "branchId", "memberId", method, "checkInTime", "updatedAt")
        VALUES ('${attD_AId}', '${gymA.id}', '${branchA.id}', '${memberA.id}', 'MANUAL', NOW(), NOW());
      `);
    });
    await withTenant(appClient, { gymId: gymB.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO attendance_records (id, "gymId", "branchId", "memberId", method, "checkInTime", "updatedAt")
        VALUES ('${attD_BId}', '${gymB.id}', '${branchB.id}', '${memberB.id}', 'MANUAL', NOW(), NOW());
      `);
    });
    let attUpdateGymRejected = false;
    await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`UPDATE attendance_records SET "gymId" = '${gymB.id}' WHERE id = '${attD_AId}';`);
      } catch (e: any) {
        attUpdateGymRejected = String(e.message).includes('attendance_records.gymId is immutable') || String(e.message).includes('23001');
      }
    });
    const attSeenByA: any[] = await withTenant(appClient, { gymId: gymA.id }, async (tx) => {
      return tx.$queryRawUnsafe(`SELECT id FROM attendance_records WHERE id IN ('${attD_AId}', '${attD_BId}');`);
    });
    const attSeenUnset: any[] = await appClient.$queryRawUnsafe(`SELECT id FROM attendance_records WHERE id IN ('${attD_AId}', '${attD_BId}');`);
    console.log(`  [Test D attendance] mismatchRejected=${attMismatchRejected}, missingGymRlsRejected=${attMissingGymRejected}, missingGymNotNullRejected=${attMissingGymNotNullRejected}, updateGymRejected=${attUpdateGymRejected}, seenByA=${attSeenByA.map((r) => r.id).join(',')}, seenUnset=${attSeenUnset.length}`);
    assertTest(attMismatchRejected, 'Test D1: attendance member vs branch gym mismatch rejected (attendance_records_branchId_gymId_fkey)');
    assertTest(attMissingGymRejected && attMissingGymNotNullRejected, 'Test D2: attendance insert without gymId rejected (42501 RLS WITH CHECK + 23502 NOT NULL)');
    assertTest(attUpdateGymRejected, 'Test D3: UPDATE attendance_records.gymId rejected by trg_attendance_gym_immutable');
    assertTest(
      attSeenByA.length === 1 && attSeenByA[0]?.id === attD_AId && attSeenUnset.length === 0,
      'Test D4: direct RLS isolation — Gym A sees only Gym A rows (0 Gym B), unset sees 0 rows'
    );

    // Test E: Cross-org user_gym_access still rejected after dropping duplicate trigger
    const dupTriggerRows: any[] = await ownerClient.$queryRawUnsafe(`
      SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.user_gym_accesses'::regclass AND NOT tgisinternal;
    `);
    const dupProcRows: any[] = await ownerClient.$queryRawUnsafe(`
      SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'check_user_gym_access_org_consistency';
    `);
    let crossOrgAccessRejected = false;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO user_gym_accesses (id, "userId", "gymId", role, "updatedAt")
          VALUES ('uga_cross_${ts}', '${userB.id}', '${gymA.id}', 'MANAGER', NOW());
        `);
      } catch (e: any) {
        crossOrgAccessRejected = String(e.message).includes('Cross-organization access rejected') || String(e.message).includes('23514');
      }
    });
    console.log(`  [Test E user_gym_access] triggers=${dupTriggerRows.map((r) => r.tgname).join(',')}, oldProcCount=${dupProcRows.length}, crossOrgRejected=${crossOrgAccessRejected}`);
    assertTest(
      dupTriggerRows.length === 1 &&
      dupTriggerRows[0]?.tgname === 'trg_enforce_user_gym_access_org' &&
      dupProcRows.length === 0 &&
      crossOrgAccessRejected,
      'Test E: duplicate trigger/function dropped and cross-org user_gym_access grant still rejected'
    );

    // -------------------------------------------------------------------------
    // 11. UTC Timezone + Column-Level UPDATE REVOKE on Invoices (Definer Works)
    // -------------------------------------------------------------------------
    console.log('\n--- 11. UTC Timezone & Column-Level REVOKE Verification ---');
    const tzRows: any[] = await appClient.$queryRawUnsafe(`SHOW timezone;`);
    assertTest(tzRows[0]?.TimeZone === 'UTC', `gym_app_user session timezone is UTC (got ${tzRows[0]?.TimeZone})`);

    const sec11MemInvId = `inv_s11_mem_${ts}`;
    const sec11B2bInvId = `inv_s11_b2b_${ts}`;
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
        VALUES ('${sec11MemInvId}', '${gymA.id}', '${memberA.id}', 'INV-S11-MEM-${ts}', 300, 300, 'INR', (now() AT TIME ZONE 'UTC'), 'PENDING', (now() AT TIME ZONE 'UTC'));
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO invoices (id, "organizationId", "gymId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd", "baseSubscription", "totalAmount", currency, status, "dueDate", "updatedAt")
        VALUES ('${sec11B2bInvId}', '${orgA.id}', '${gymA.id}', 'BINV-S11-${ts}', (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC') + interval '30 days', 300, 300, 'INR', 'PENDING', (now() AT TIME ZONE 'UTC') + interval '15 days', (now() AT TIME ZONE 'UTC'));
      `);
    });

    const revokeChecks: Array<[string, string]> = [
      ['member_invoices.status', `UPDATE member_invoices SET status = 'PAID' WHERE id = '${sec11MemInvId}';`],
      ['member_invoices.paidAt', `UPDATE member_invoices SET "paidAt" = now() WHERE id = '${sec11MemInvId}';`],
      ['invoices.status', `UPDATE invoices SET status = 'PAID' WHERE id = '${sec11B2bInvId}';`],
      ['invoices.paidAt', `UPDATE invoices SET "paidAt" = (now() AT TIME ZONE 'UTC') WHERE id = '${sec11B2bInvId}';`],
    ];
    for (const [label, sql] of revokeChecks) {
      let denied = false;
      await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
        try {
          await tx.$executeRawUnsafe(sql);
        } catch (e: any) {
          denied = String(e.message).includes('42501') || String(e.message).includes('permission denied');
        }
      });
      assertTest(denied, `Column-level REVOKE blocks gym_app_user direct UPDATE on ${label} (42501)`);
    }

    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$executeRawUnsafe(`UPDATE member_invoices SET notes = 'allowed edit' WHERE id = '${sec11MemInvId}';`);
      await tx.$executeRawUnsafe(`UPDATE invoices SET notes = 'allowed edit' WHERE id = '${sec11B2bInvId}';`);
      await tx.$executeRawUnsafe(`
        INSERT INTO member_payments (id, "memberInvoiceId", amount, gateway, "gatewayRef", status, "updatedAt")
        VALUES ('mp_s11_${ts}', '${sec11MemInvId}', 300, 'STRIPE', 'mp_s11_ref_${ts}', 'SUCCESS', (now() AT TIME ZONE 'UTC'));
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO payment_transactions (id, "invoiceId", amount, currency, gateway, "gatewayRef", status, "updatedAt")
        VALUES ('ptx_s11_${ts}', '${sec11B2bInvId}', 300, 'INR', 'STRIPE', 'ptx_s11_ref_${ts}', 'SUCCESS', (now() AT TIME ZONE 'UTC'));
      `);
    });
    const s11States: any[] = await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const m = await tx.$queryRawUnsafe<any[]>(`SELECT status::text AS status, "paidAt" FROM member_invoices WHERE id = '${sec11MemInvId}';`);
      const b = await tx.$queryRawUnsafe<any[]>(`SELECT status::text AS status, "paidAt" FROM invoices WHERE id = '${sec11B2bInvId}';`);
      return [m[0], b[0]];
    });
    assertTest(
      s11States[0]?.status === 'PAID' && s11States[0]?.paidAt !== null &&
      s11States[1]?.status === 'PAID' && s11States[1]?.paidAt !== null,
      'Definer triggers still set status=PAID and paidAt on both invoice tables despite column REVOKE from gym_app_user'
    );

    // -------------------------------------------------------------------------
    // 12. SECURITY DEFINER Atomic Invoice Sequence (20 Parallel + Rollover)
    // -------------------------------------------------------------------------
    console.log('\n--- 12. Atomic Invoice Number Generator (20 Parallel + Year Rollover) ---');
    const fnOwnerRow: any[] = await ownerClient.$queryRawUnsafe(`
      SELECT r.rolname, p.prosecdef FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'fn_next_member_invoice_number';
    `);
    assertTest(
      fnOwnerRow[0]?.rolname === 'gym_auth_definer' && fnOwnerRow[0]?.prosecdef === true,
      'fn_next_member_invoice_number is SECURITY DEFINER owned by gym_auth_definer'
    );

    let unsetSeqDenied = false;
    try {
      await appClient.$queryRawUnsafe(`SELECT public.fn_next_member_invoice_number('${gymA.id}', 2026);`);
    } catch (e: any) {
      unsetSeqDenied = String(e.message).includes('42501') || String(e.message).includes('Tenant context mismatch');
    }
    let crossGymSeqDenied = false;
    await withTenant(appClient, { gymId: gymB.id }, async (tx) => {
      try {
        await tx.$queryRawUnsafe(`SELECT public.fn_next_member_invoice_number('${gymA.id}', 2026);`);
      } catch (e: any) {
        crossGymSeqDenied = String(e.message).includes('42501') || String(e.message).includes('Tenant context mismatch');
      }
    });
    assertTest(unsetSeqDenied && crossGymSeqDenied, 'fn_next_member_invoice_number rejects unset or mismatched app.current_gym_id');

    const seq2026Calls = await Promise.all(
      Array.from({ length: 20 }).map(() =>
        withTenant(appClient, { gymId: gymA.id }, async (tx) => {
          const rows: any[] = await tx.$queryRawUnsafe(`SELECT public.fn_next_member_invoice_number('${gymA.id}', 2026) AS num;`);
          return rows[0].num as string;
        })
      )
    );
    const seq2026Sorted = [...seq2026Calls].sort();
    const seq2026Expected = Array.from({ length: 20 }, (_, i) => `INV-2026-${String(i + 1).padStart(6, '0')}`);
    console.log(`  [Seq 2026] count=${seq2026Calls.length}, distinct=${new Set(seq2026Calls).size}, range=${seq2026Sorted[0]}..${seq2026Sorted[19]}`);
    assertTest(
      new Set(seq2026Calls).size === 20 && JSON.stringify(seq2026Sorted) === JSON.stringify(seq2026Expected),
      '20 parallel invoice sequence calls for 2026 produced 20 distinct numbers INV-2026-000001..000020'
    );

    const seq2027Calls = await Promise.all(
      Array.from({ length: 10 }).map(() =>
        withTenant(appClient, { gymId: gymA.id }, async (tx) => {
          const rows: any[] = await tx.$queryRawUnsafe(`SELECT public.fn_next_member_invoice_number('${gymA.id}', 2027) AS num;`);
          return rows[0].num as string;
        })
      )
    );
    const seq2027Sorted = [...seq2027Calls].sort();
    const seq2027Expected = Array.from({ length: 10 }, (_, i) => `INV-2027-${String(i + 1).padStart(6, '0')}`);
    console.log(`  [Seq 2027 Rollover] count=${seq2027Calls.length}, distinct=${new Set(seq2027Calls).size}, range=${seq2027Sorted[0]}..${seq2027Sorted[9]}`);
    assertTest(
      new Set(seq2027Calls).size === 10 && JSON.stringify(seq2027Sorted) === JSON.stringify(seq2027Expected),
      '10 parallel year-rollover calls for 2027 reset cleanly and produced INV-2027-000001..000010'
    );

    // Clean up Section 10, Tests A-E, and Section 11 extra fixtures before main cleanup
    await ownerClient.$executeRawUnsafe(`DELETE FROM attendance_records WHERE id IN ('${attD_AId}', '${attD_BId}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM payment_transactions WHERE "invoiceId" IN ('${b2bConcInvId}', '${testAB2bInvId}', '${testBB2bInvId}', '${sec11B2bInvId}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM invoices WHERE id IN ('${b2bConcInvId}', '${testAB2bInvId}', '${testBB2bInvId}', '${sec11B2bInvId}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM member_payments WHERE "memberInvoiceId" IN ('${invMoveSrcId}', '${invMoveDstId}', '${invOverdueId}', '${invCancelId}', '${invPaidId}', '${memConcInvId}', '${testAMemInvId}', '${testBMemInvId}', '${testCMemInvId}', '${sec11MemInvId}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM member_invoices WHERE id IN ('${invMoveSrcId}', '${invMoveDstId}', '${invOverdueId}', '${invCancelId}', '${invPaidId}', '${memConcInvId}', '${testAMemInvId}', '${testBMemInvId}', '${testCMemInvId}', '${sec11MemInvId}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM attendance_devices WHERE id IN ('${devA.id}', '${devB.id}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM members WHERE id IN ('${memberB.id}', '${memberA2.id}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM membership_plan_versions WHERE "planId" = '${planB.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM membership_plans WHERE id = '${planB.id}';`);

    // -------------------------------------------------------------------------
    // Clean up test fixtures in strict dependency order
    // -------------------------------------------------------------------------
    console.log('\n--- Cleaning up test fixtures ---');
    await ownerClient.$executeRawUnsafe(`DELETE FROM member_payments WHERE "memberInvoiceId" IN ('inv_pass_${ts}', 'inv_fail_${ts}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM member_invoices WHERE id IN ('inv_pass_${ts}', 'inv_fail_${ts}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM subscription_freezes WHERE id = '${freeze1.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM trainer_assignments WHERE id = '${validAssignment.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM member_subscriptions WHERE id = '${subscription.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM attendance_records WHERE id = '${attRecord.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM members WHERE id = '${memberA.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM trainers WHERE id IN ('${trainerA.id}', '${trainerB.id}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM users WHERE id IN ('${userA.id}', '${userB.id}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM branches WHERE id IN ('${branchA.id}', '${branchB.id}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM membership_plan_versions WHERE "planId" = '${plan.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM membership_plans WHERE id = '${plan.id}';`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM member_invoice_sequences WHERE "gymId" IN ('${gymA.id}', '${gymB.id}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM gyms WHERE id IN ('${gymA.id}', '${gymB.id}');`);
    await ownerClient.$executeRawUnsafe(`DELETE FROM organizations WHERE id IN ('${orgA.id}', '${orgB.id}');`);

    console.log('Test fixtures cleaned up cleanly.\n');
  } catch (err: any) {
    console.error('Unexpected test runner error:', err);
    failed++;
  } finally {
    await ownerClient.$disconnect();
    await appClient.$disconnect();
  }

  console.log('================================================================');
  console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runNormalizedIntegrityTests();
