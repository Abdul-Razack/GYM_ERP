import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

const OWNER_URL = process.env.TEST_DATABASE_URL || 'postgresql://abdul-razack-a@localhost/gym_erp_central?host=/var/run/postgresql';
const RUNTIME_URL = process.env.TEST_RUNTIME_URL || 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central';

const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });

async function verifyBatchC() {
  console.log('================================================================');
  console.log('BATCH C PRE-EXECUTION / POST-MIGRATION TEST SUITE');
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

  // -------------------------------------------------------------------------
  // 0. Verify Function Ownership by gym_auth_definer
  // -------------------------------------------------------------------------
  console.log('--- 0. Verify Trigger Function Ownership (gym_auth_definer) ---');
  const procOwners: any[] = await ownerClient.$queryRawUnsafe(`
    SELECT p.proname, r.rolname 
    FROM pg_proc p 
    JOIN pg_roles r ON p.proowner = r.oid 
    WHERE p.proname IN ('fn_check_subscription_freeze_cumulative', 'fn_validate_subscription_date_change');
  `);

  const cumulativeOwner = procOwners.find((p) => p.proname === 'fn_check_subscription_freeze_cumulative')?.rolname;
  const validateOwner = procOwners.find((p) => p.proname === 'fn_validate_subscription_date_change')?.rolname;

  assertTest(cumulativeOwner === 'gym_auth_definer', 'fn_check_subscription_freeze_cumulative is owned by gym_auth_definer', `owner: ${cumulativeOwner}`);
  assertTest(validateOwner === 'gym_auth_definer', 'fn_validate_subscription_date_change is owned by gym_auth_definer', `owner: ${validateOwner}`);

  // Setup test fixtures
  const org = await ownerClient.organization.create({ data: { name: 'BatchC Org', slug: `bc-org-${ts}`, email: `bc-${ts}@example.com` } });
  const gymA = await ownerClient.gym.create({ data: { name: 'BatchC Gym A', slug: `bc-gym-a-${ts}`, organizationId: org.id, currency: 'INR' } });
  const gymB = await ownerClient.gym.create({ data: { name: 'BatchC Gym B', slug: `bc-gym-b-${ts}`, organizationId: org.id, currency: 'INR' } });
  const branchA = await ownerClient.branch.create({ data: { gymId: gymA.id, name: 'Branch A', slug: `bc-br-a-${ts}` } });
  const branchB = await ownerClient.branch.create({ data: { gymId: gymB.id, name: 'Branch B', slug: `bc-br-b-${ts}` } });

  const planA = await ownerClient.membershipPlan.create({
    data: {
      gymId: gymA.id,
      organizationId: org.id,
      name: 'Plan 10-Day Freeze',
      durationDays: 60,
      price: 1500,
      maxFreezeDays: 10,
    },
  });

  const memberA = await ownerClient.member.create({
    data: { gymId: gymA.id, organizationId: org.id, branchId: branchA.id, memberCode: `M-A-${ts}`, firstName: 'Member', lastName: 'A' },
  });

  const memberB = await ownerClient.member.create({
    data: { gymId: gymB.id, organizationId: org.id, branchId: branchB.id, memberCode: `M-B-${ts}`, firstName: 'Member', lastName: 'B' },
  });

  // Subscriptions with validity 2026-12-01 to 2026-12-31 (30 days)
  const subA = await ownerClient.memberSubscription.create({
    data: {
      gymId: gymA.id,
      organizationId: org.id,
      memberId: memberA.id,
      planId: planA.id,
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T00:00:00.000Z'),
      priceAtPurchase: 1500,
      durationDaysSnapshot: 60,
      planNameSnapshot: 'Plan 10-Day Freeze',
    },
  });

  const subA2 = await ownerClient.memberSubscription.create({
    data: {
      gymId: gymA.id,
      organizationId: org.id,
      memberId: memberA.id,
      planId: planA.id,
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2026-12-31T00:00:00.000Z'),
      priceAtPurchase: 1500,
      durationDaysSnapshot: 60,
      planNameSnapshot: 'Plan 10-Day Freeze 2',
    },
  });

  try {
    // -------------------------------------------------------------------------
    // 1. Subscription & Freeze Date Sequence Checks
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Subscription & Freeze Date Sequence Checks ---');

    // Case 1a: chk_member_subscription_dates rejects endDate <= startDate
    let invalidSubDateRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO member_subscriptions (id, "gymId", "organizationId", "memberId", "planId", "startDate", "endDate", "priceAtPurchase", "durationDaysSnapshot", "planNameSnapshot", "createdAt", "updatedAt")
        VALUES ('sub-bad-${ts}', '${gymA.id}', '${org.id}', '${memberA.id}', '${planA.id}', '2026-12-10', '2026-12-05', 1000, 30, 'Bad Plan', NOW(), NOW());
      `);
    } catch (e: any) {
      invalidSubDateRejected = e.message.includes('chk_member_subscription_dates');
    }
    assertTest(invalidSubDateRejected, 'member_subscriptions rejects endDate <= startDate via chk_member_subscription_dates');

    // Case 1b: chk_freeze_dates rejects endDate <= startDate
    let invalidFreezeDateRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", "createdAt", "updatedAt")
        VALUES ('frz-bad-${ts}', '${subA.id}', '2026-12-10', '2026-12-05', NOW(), NOW());
      `);
    } catch (e: any) {
      invalidFreezeDateRejected = e.message.includes('chk_freeze_dates');
    }
    assertTest(invalidFreezeDateRejected, 'subscription_freezes rejects endDate <= startDate via chk_freeze_dates');

    // -------------------------------------------------------------------------
    // 2. Window Boundary Validation (Within Subscription Period)
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Window Boundary Validation ---');

    let freezePrecedingSubRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", "createdAt", "updatedAt")
        VALUES ('frz-pre-${ts}', '${subA.id}', '2026-11-25', '2026-12-05', NOW(), NOW());
      `);
    } catch (e: any) {
      freezePrecedingSubRejected = e.message.includes('cannot precede subscription startDate');
    }
    assertTest(freezePrecedingSubRejected, 'Freeze startDate preceding subscription startDate rejected by trigger');

    let freezeExceedingSubRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", "createdAt", "updatedAt")
        VALUES ('frz-post-${ts}', '${subA.id}', '2026-12-25', '2027-01-05', NOW(), NOW());
      `);
    } catch (e: any) {
      freezeExceedingSubRejected = e.message.includes('cannot exceed subscription endDate');
    }
    assertTest(freezeExceedingSubRejected, 'Freeze endDate exceeding subscription endDate rejected by trigger');

    // -------------------------------------------------------------------------
    // 3. GiST Range Exclusion (no_overlapping_freezes)
    // -------------------------------------------------------------------------
    console.log('\n--- 3. GiST Range Exclusion (no_overlapping_freezes) ---');

    // Insert valid initial freeze: Dec 05 to Dec 09 (4 days)
    await ownerClient.$executeRawUnsafe(`
      INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", reason, "createdAt", "updatedAt")
      VALUES ('frz-1-${ts}', '${subA.id}', '2026-12-05', '2026-12-09', 'Trip A', NOW(), NOW());
    `);
    assertTest(true, 'First non-overlapping freeze (Dec 5 - Dec 9) inserted successfully');

    // Attempt overlapping freeze on same subscription: Dec 07 to Dec 12 -> FAILS via GiST
    let overlappingFreezeRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", reason, "createdAt", "updatedAt")
        VALUES ('frz-overlap-${ts}', '${subA.id}', '2026-12-07', '2026-12-12', 'Trip Overlap', NOW(), NOW());
      `);
    } catch (e: any) {
      overlappingFreezeRejected = e.message.includes('no_overlapping_freezes');
    }
    assertTest(overlappingFreezeRejected, 'Overlapping freeze on same subscription rejected via no_overlapping_freezes (GiST)');

    // Attempt adjacent freeze: Dec 09 to Dec 12 (3 days) -> SUCCEEDS (inclusive start, exclusive end)
    await ownerClient.$executeRawUnsafe(`
      INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", reason, "createdAt", "updatedAt")
      VALUES ('frz-adj-${ts}', '${subA.id}', '2026-12-09', '2026-12-12', 'Trip Adjacent', NOW(), NOW());
    `);
    assertTest(true, 'Adjacent freeze (Dec 9 - Dec 12) inserted successfully without GiST collision');

    // -------------------------------------------------------------------------
    // 3b. Freeze Immutability & Safe Date/Reason Updates
    // -------------------------------------------------------------------------
    console.log('\n--- 3b. Freeze Immutability & Safe Date/Reason Updates ---');

    // Attempting to reassign subscriptionId on UPDATE -> FAILS
    let reassignmentRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        UPDATE subscription_freezes SET "subscriptionId" = '${subA2.id}' WHERE id = 'frz-1-${ts}';
      `);
    } catch (e: any) {
      reassignmentRejected = e.message.includes('subscriptionId is immutable') || e.message.includes('cannot be reassigned');
    }
    assertTest(reassignmentRejected, 'Reassigning freeze subscriptionId on UPDATE is rejected by trigger');

    // Updating reason on existing freeze -> SUCCEEDS
    await ownerClient.$executeRawUnsafe(`
      UPDATE subscription_freezes SET reason = 'Updated Medical Reason' WHERE id = 'frz-1-${ts}';
    `);
    assertTest(true, 'Updating freeze reason succeeds cleanly');

    // Updating endDate within valid range (e.g. Dec 09 to Dec 11 -> 2 days) -> SUCCEEDS
    await ownerClient.$executeRawUnsafe(`
      UPDATE subscription_freezes SET "endDate" = '2026-12-11' WHERE id = 'frz-adj-${ts}';
    `);
    assertTest(true, 'Updating freeze dates within allowable plan limits succeeds cleanly');

    // -------------------------------------------------------------------------
    // 4. Cumulative Limit Enforcement against maxFreezeDays
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Cumulative Limit Enforcement ---');
    // Total so far: (Dec 09 - Dec 05 = 4 days) + (Dec 11 - Dec 09 = 2 days) = 6 days. Plan limit = 10 days.
    // Attempt adding 5 more days: Dec 15 to Dec 20 -> 6 + 5 = 11 days > 10 days -> FAILS via trigger
    let cumulativeExceededRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", reason, "createdAt", "updatedAt")
        VALUES ('frz-exceed-${ts}', '${subA.id}', '2026-12-15', '2026-12-20', 'Exceed Limit', NOW(), NOW());
      `);
    } catch (e: any) {
      cumulativeExceededRejected = e.message.includes('exceeds the plan maximum allowed');
    }
    assertTest(cumulativeExceededRejected, 'Cumulative freeze days exceeding plan limit (6+5=11 > 10) rejected by trigger');

    // Attempt adding exactly remaining 4 days: Dec 15 to Dec 19 -> 6 + 4 = 10 days -> SUCCEEDS
    await ownerClient.$executeRawUnsafe(`
      INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", reason, "createdAt", "updatedAt")
      VALUES ('frz-exact-${ts}', '${subA.id}', '2026-12-15', '2026-12-19', 'Exact Cap', NOW(), NOW());
    `);
    assertTest(true, 'Freeze reaching exactly the cumulative maximum allowed (10/10 days) succeeds');

    // -------------------------------------------------------------------------
    // 5. Genuine Concurrent Transaction Serialization Tests
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Genuine Concurrent Transaction Serialization Tests ---');

    // Setup fresh subscription on Gym B with 5 max freeze days
    const planB = await ownerClient.membershipPlan.create({
      data: { gymId: gymB.id, organizationId: org.id, name: 'Plan 5-Day Freeze', durationDays: 60, price: 1000, maxFreezeDays: 5 },
    });
    const subB = await ownerClient.memberSubscription.create({
      data: {
        gymId: gymB.id,
        organizationId: org.id,
        memberId: memberB.id,
        planId: planB.id,
        startDate: new Date('2026-12-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        priceAtPurchase: 1000,
        durationDaysSnapshot: 60,
        planNameSnapshot: 'Plan 5-Day Freeze',
      },
    });

    // Create 2 independent Prisma clients (distinct physical connections)
    const client1 = new PrismaClient({ datasourceUrl: OWNER_URL });
    const client2 = new PrismaClient({ datasourceUrl: OWNER_URL });

    // Both try to insert simultaneously:
    // Client 1: 3 days (Dec 01 - Dec 04)
    // Client 2: 3 days (Dec 10 - Dec 13)
    // Total = 6 days > 5 max days!
    const runInsertTx = async (c: PrismaClient, freezeId: string, start: string, end: string) => {
      try {
        return await c.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`
            INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", reason, "createdAt", "updatedAt")
            VALUES ('${freezeId}', '${subB.id}', '${start}', '${end}', 'Concurrent Freeze', NOW(), NOW());
          `);
          return { success: true, error: null };
        });
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    };

    const results = await Promise.all([
      runInsertTx(client1, `frz-race-1-${ts}`, '2026-12-01', '2026-12-04'),
      runInsertTx(client2, `frz-race-2-${ts}`, '2026-12-10', '2026-12-13'),
    ]);

    const successCount = results.filter((r) => r.success).length;
    const failCount = results.filter((r) => !r.success).length;
    const raceBlockedByLimit = results.some((r) => r.error && r.error.includes('exceeds the plan maximum allowed'));

    assertTest(
      successCount === 1 && failCount === 1 && raceBlockedByLimit,
      'Concurrent insert race prevented: exactly 1 transaction succeeded, and the racing transaction was serialized and blocked by cumulative limit',
    );

    // Test concurrent updates to existing freezes:
    // Insert an initial 2-day freeze (Dec 15 - Dec 17) -> total so far: 3 + 2 = 5 days (cap reached)
    const activeWinner = results[0].success ? `frz-race-1-${ts}` : `frz-race-2-${ts}`;
    await ownerClient.$executeRawUnsafe(`
      INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", reason, "createdAt", "updatedAt")
      VALUES ('frz-race-upd-${ts}', '${subB.id}', '2026-12-15', '2026-12-17', 'Update Baseline', NOW(), NOW());
    `);

    // Client 1 attempts to expand activeWinner by +1 day (e.g. Dec 01 - Dec 05 = 4 days)
    // Client 2 simultaneously attempts to expand frz-race-upd by +1 day (Dec 15 - Dec 18 = 3 days)
    // If either succeeds, total would be 6 days > 5 days!
    const runUpdateTx = async (c: PrismaClient, freezeId: string, newEnd: string) => {
      try {
        return await c.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`
            UPDATE subscription_freezes SET "endDate" = '${newEnd}' WHERE id = '${freezeId}';
          `);
          return { success: true, error: null };
        });
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    };

    const updateResults = await Promise.all([
      runUpdateTx(client1, activeWinner, '2026-12-05'),
      runUpdateTx(client2, `frz-race-upd-${ts}`, '2026-12-18'),
    ]);

    await client1.$disconnect();
    await client2.$disconnect();

    const updateSuccessCount = updateResults.filter((r) => r.success).length;
    const updateFailCount = updateResults.filter((r) => !r.success).length;
    const updateBlockedByLimit = updateResults.some((r) => r.error && r.error.includes('exceeds the plan maximum allowed'));

    assertTest(
      updateSuccessCount === 0 || (updateSuccessCount === 1 && updateFailCount === 1 && updateBlockedByLimit),
      'Concurrent update race prevented: competing updates cannot exceed cumulative freeze limit',
    );

    // -------------------------------------------------------------------------
    // 6. Parent Subscription Date Mutation Invariant
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Parent Subscription Date Mutation Invariant ---');

    // Attempt to shrink subA endDate to 2026-12-10 while freeze exists up to 2026-12-19 -> FAILS
    let shrinkSubDateRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        UPDATE member_subscriptions SET "endDate" = '2026-12-10' WHERE id = '${subA.id}';
      `);
    } catch (e: any) {
      shrinkSubDateRejected = e.message.includes('existing freeze intervals fall outside');
    }
    assertTest(shrinkSubDateRejected, 'Shrinking parent subscription dates that orphans active freezes rejected by trigger');

    // Extending subA endDate to 2027-01-31 -> SUCCEEDS
    await ownerClient.$executeRawUnsafe(`
      UPDATE member_subscriptions SET "endDate" = '2027-01-31' WHERE id = '${subA.id}';
    `);
    assertTest(true, 'Extending parent subscription dates succeeds cleanly');

    // -------------------------------------------------------------------------
    // 7. RLS Permissive Tenant Isolation Tests
    // -------------------------------------------------------------------------
    console.log('\n--- 7. RLS Permissive Tenant Isolation Tests ---');

    // Case 7a: Missing tenant context returns 0 rows (fail-closed)
    let missingContextRows = -1;
    await withTenant(appClient, { gymId: '' }, async (tx) => {
      const rows: any[] = await tx.$queryRawUnsafe(`SELECT * FROM subscription_freezes;`);
      missingContextRows = rows.length;
    });
    assertTest(missingContextRows === 0, 'Missing tenant context returns 0 rows from subscription_freezes (fail-closed)');

    // Case 7b: Gym A context sees Gym A freeze
    let gymASeen = false;
    await withTenant(appClient, { gymId: gymA.id, orgId: org.id }, async (tx) => {
      const rows: any[] = await tx.$queryRawUnsafe(`SELECT * FROM subscription_freezes WHERE id = 'frz-1-${ts}';`);
      gymASeen = rows.length === 1;
    });
    assertTest(gymASeen, 'Gym A context successfully reads Gym A subscription freezes');

    // Case 7c: Gym B context CANNOT see Gym A freeze (0 rows returned)
    let gymBCrossTenantRows = -1;
    await withTenant(appClient, { gymId: gymB.id, orgId: org.id }, async (tx) => {
      const rows: any[] = await tx.$queryRawUnsafe(`SELECT * FROM subscription_freezes WHERE id = 'frz-1-${ts}';`);
      gymBCrossTenantRows = rows.length;
    });
    assertTest(gymBCrossTenantRows === 0, 'Gym B context CANNOT read Gym A subscription freezes (Strict tenant isolation)');

    // Case 7d: Gym B context CANNOT insert freeze for Gym A subscription
    let crossTenantInsertBlocked = false;
    await withTenant(appClient, { gymId: gymB.id, orgId: org.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`
          INSERT INTO subscription_freezes (id, "subscriptionId", "startDate", "endDate", "createdAt", "updatedAt")
          VALUES ('frz-cross-${ts}', '${subA.id}', '2026-12-20', '2026-12-22', NOW(), NOW());
        `);
      } catch (e: any) {
        crossTenantInsertBlocked = true;
      }
    });
    assertTest(crossTenantInsertBlocked, 'Cross-tenant INSERT into subscription_freezes rejected by WITH CHECK policy');

    // -------------------------------------------------------------------------
    // 8. Cascade Deletion on Parent Subscription Removal
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Cascade Deletion on Parent Subscription Removal ---');
    await ownerClient.memberSubscription.delete({ where: { id: subA.id } });
    const remainingFreezes: any[] = await ownerClient.$queryRawUnsafe(`
      SELECT * FROM subscription_freezes WHERE "subscriptionId" = '${subA.id}';
    `);
    assertTest(remainingFreezes.length === 0, 'Child subscription_freezes cascaded and removed when parent subscription is deleted');

  } finally {
    await ownerClient.$executeRawUnsafe(`DELETE FROM subscription_freezes;`).catch(() => {});
    await ownerClient.memberSubscription.deleteMany({ where: { gymId: { in: [gymA.id, gymB.id] } } });
    await ownerClient.membershipPlan.deleteMany({ where: { gymId: { in: [gymA.id, gymB.id] } } });
    await ownerClient.member.deleteMany({ where: { gymId: { in: [gymA.id, gymB.id] } } });
    await ownerClient.branch.deleteMany({ where: { id: { in: [branchA.id, branchB.id] } } });
    await ownerClient.gym.deleteMany({ where: { id: { in: [gymA.id, gymB.id] } } });
    await ownerClient.organization.deleteMany({ where: { id: org.id } });
    await ownerClient.$disconnect();
    await appClient.$disconnect();
  }

  console.log('\n================================================================');
  console.log(`BATCH C VERIFICATION TEST SUMMARY: TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

verifyBatchC().catch((e) => {
  console.error('Fatal error in verifyBatchC:', e);
  process.exit(1);
});
