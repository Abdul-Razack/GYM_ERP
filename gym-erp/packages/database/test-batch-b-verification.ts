import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

const OWNER_URL = 'postgresql://abdul-razack-a@localhost/gym_erp_central?host=/var/run/postgresql';
const RUNTIME_URL = 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central';

const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });

async function verifyBatchB() {
  console.log('================================================================');
  console.log('BATCH B POST-MIGRATION CATALOG & INTEGRITY TEST SUITE');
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

  // Setup test fixtures
  const org = await ownerClient.organization.create({ data: { name: 'BatchB Org', slug: `bb-org-${ts}`, email: `bb-${ts}@example.com` } });
  const gymA = await ownerClient.gym.create({ data: { name: 'BatchB Gym A', slug: `bb-gym-a-${ts}`, organizationId: org.id, currency: 'INR' } });
  const gymB = await ownerClient.gym.create({ data: { name: 'BatchB Gym B', slug: `bb-gym-b-${ts}`, organizationId: org.id, currency: 'INR' } });
  const branchA = await ownerClient.branch.create({ data: { gymId: gymA.id, name: 'Branch A', slug: `bb-br-a-${ts}` } });
  const branchB = await ownerClient.branch.create({ data: { gymId: gymB.id, name: 'Branch B', slug: `bb-br-b-${ts}` } });

  try {
    // -------------------------------------------------------------------------
    // 1. Verify User Status & DisabledAt Bijection
    // -------------------------------------------------------------------------
    console.log('--- 1. Verify User Status & DisabledAt Bijection ---');

    // Case 1a: ACTIVE user with disabledAt = NULL -> SUCCEEDS
    const uActive = await ownerClient.user.create({
      data: { organizationId: org.id, email: `u-act-${ts}@example.com`, name: 'User Active', platformRole: 'USER' },
    });
    assertTest(uActive.id !== null, 'ACTIVE user with disabledAt = NULL created successfully');

    // Case 1b: INACTIVE user with disabledAt = NOW() -> SUCCEEDS
    const uInactive = await ownerClient.$executeRawUnsafe(`
      INSERT INTO users (id, "organizationId", email, name, "platformRole", status, "disabledAt", "createdAt", "updatedAt")
      VALUES ('u-inact-${ts}', '${org.id}', 'u-inact-${ts}@example.com', 'User Inactive', 'USER', 'INACTIVE', NOW(), NOW(), NOW());
    `);
    assertTest(uInactive === 1, 'INACTIVE user with disabledAt = NOW() created successfully');

    // Case 1c: INACTIVE user with disabledAt = NULL -> FAILS via chk_user_disabled_state
    let inactiveWithoutDisabledAtFailed = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO users (id, "organizationId", email, name, "platformRole", status, "disabledAt", "createdAt", "updatedAt")
        VALUES ('u-bad-inact-${ts}', '${org.id}', 'u-bad-inact-${ts}@example.com', 'Bad Inactive', 'USER', 'INACTIVE', NULL, NOW(), NOW());
      `);
    } catch (e: any) {
      inactiveWithoutDisabledAtFailed = e.message.includes('chk_user_disabled_state');
    }
    assertTest(inactiveWithoutDisabledAtFailed, 'INACTIVE user without disabledAt rejected via chk_user_disabled_state');

    // Case 1d: ACTIVE user with disabledAt IS NOT NULL -> FAILS via chk_user_disabled_state
    let activeWithDisabledAtFailed = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO users (id, "organizationId", email, name, "platformRole", status, "disabledAt", "createdAt", "updatedAt")
        VALUES ('u-bad-act-${ts}', '${org.id}', 'u-bad-act-${ts}@example.com', 'Bad Active', 'USER', 'ACTIVE', NOW(), NOW(), NOW());
      `);
    } catch (e: any) {
      activeWithDisabledAtFailed = e.message.includes('chk_user_disabled_state');
    }
    assertTest(activeWithDisabledAtFailed, 'ACTIVE user with disabledAt IS NOT NULL rejected via chk_user_disabled_state');

    // -------------------------------------------------------------------------
    // 2. Verify Gym-Scoped Member User Uniqueness (Cross-Gym & Null Allowed)
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Verify Gym-Scoped Member User Uniqueness ---');

    // Case 2a: Same user registered as member in Gym A AND Gym B -> SUCCEEDS
    const memGymA = await ownerClient.member.create({
      data: { gymId: gymA.id, branchId: branchA.id, memberCode: `M-A-${ts}`, firstName: 'Alice', lastName: 'A', userId: uActive.id },
    });
    let crossGymMemberAllowed = false;
    try {
      const memGymB = await ownerClient.member.create({
        data: { gymId: gymB.id, branchId: branchB.id, memberCode: `M-B-${ts}`, firstName: 'Alice', lastName: 'B', userId: uActive.id },
      });
      crossGymMemberAllowed = true;
      await ownerClient.member.delete({ where: { id: memGymB.id } });
    } catch (e: any) {
      crossGymMemberAllowed = false;
    }
    assertTest(crossGymMemberAllowed, 'Single user account can be linked to members in multiple distinct gyms (Cross-gym member allowed)');

    // Case 2b: Same user registered as member TWICE in Gym A -> FAILS via members_gymId_userId_key
    let duplicateMemberInSameGymFailed = false;
    try {
      await ownerClient.member.create({
        data: { gymId: gymA.id, branchId: branchA.id, memberCode: `M-A2-${ts}`, firstName: 'Alice', lastName: 'Dup', userId: uActive.id },
      });
    } catch (e: any) {
      duplicateMemberInSameGymFailed = e.code === 'P2002' || e.message.toLowerCase().includes('unique constraint') || e.message.includes('members_gymId_userId_key');
    }
    assertTest(duplicateMemberInSameGymFailed, 'Same user cannot be registered twice as member in the same gym (Blocked by members_gymId_userId_key)');
    await ownerClient.member.delete({ where: { id: memGymA.id } });

    // Case 2c: Multiple unlinked members (userId = NULL) in Gym A -> SUCCEEDS
    const memNull1 = await ownerClient.member.create({
      data: { gymId: gymA.id, branchId: branchA.id, memberCode: `M-NULL1-${ts}`, firstName: 'NoUser1', lastName: 'Mem', userId: null },
    });
    const memNull2 = await ownerClient.member.create({
      data: { gymId: gymA.id, branchId: branchA.id, memberCode: `M-NULL2-${ts}`, firstName: 'NoUser2', lastName: 'Mem', userId: null },
    });
    assertTest(memNull1.id !== null && memNull2.id !== null, 'Multiple members with userId = NULL permitted in the same gym (Unlinked members)');
    await ownerClient.member.deleteMany({ where: { id: { in: [memNull1.id, memNull2.id] } } });

    // -------------------------------------------------------------------------
    // 3. Verify Gym-Scoped Trainer User Uniqueness (Cross-Gym & Null Allowed)
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Verify Gym-Scoped Trainer User Uniqueness ---');

    // Case 3a: Same user registered as trainer in Gym A AND Gym B -> SUCCEEDS
    const trnGymA = await ownerClient.trainer.create({
      data: { gymId: gymA.id, trainerCode: `T-A-${ts}`, firstName: 'Trainer', lastName: 'A', userId: uActive.id },
    });
    let crossGymTrainerAllowed = false;
    try {
      const trnGymB = await ownerClient.trainer.create({
        data: { gymId: gymB.id, trainerCode: `T-B-${ts}`, firstName: 'Trainer', lastName: 'B', userId: uActive.id },
      });
      crossGymTrainerAllowed = true;
      await ownerClient.trainer.delete({ where: { id: trnGymB.id } });
    } catch (e: any) {
      crossGymTrainerAllowed = false;
    }
    assertTest(crossGymTrainerAllowed, 'Single user account can be registered as trainer in multiple distinct gyms (Cross-gym trainer allowed)');

    // Case 3b: Same user registered as trainer TWICE in Gym A -> FAILS via trainers_gymId_userId_key
    let duplicateTrainerInSameGymFailed = false;
    try {
      await ownerClient.trainer.create({
        data: { gymId: gymA.id, trainerCode: `T-A2-${ts}`, firstName: 'Trainer', lastName: 'Dup', userId: uActive.id },
      });
    } catch (e: any) {
      duplicateTrainerInSameGymFailed = e.code === 'P2002' || e.message.toLowerCase().includes('unique constraint') || e.message.includes('trainers_gymId_userId_key');
    }
    assertTest(duplicateTrainerInSameGymFailed, 'Same user cannot be registered twice as trainer in the same gym (Blocked by trainers_gymId_userId_key)');
    await ownerClient.trainer.delete({ where: { id: trnGymA.id } });

    // Case 3c: Multiple unlinked trainers (userId = NULL) in Gym A -> SUCCEEDS
    const trnNull1 = await ownerClient.trainer.create({
      data: { gymId: gymA.id, trainerCode: `T-NULL1-${ts}`, firstName: 'NoUser1', lastName: 'Trn', userId: null },
    });
    const trnNull2 = await ownerClient.trainer.create({
      data: { gymId: gymA.id, trainerCode: `T-NULL2-${ts}`, firstName: 'NoUser2', lastName: 'Trn', userId: null },
    });
    assertTest(trnNull1.id !== null && trnNull2.id !== null, 'Multiple trainers with userId = NULL permitted in the same gym (Unlinked trainers)');
    await ownerClient.trainer.deleteMany({ where: { id: { in: [trnNull1.id, trnNull2.id] } } });

    // -------------------------------------------------------------------------
    // 4. Verify MemberStatus Enum: EXPIRED Removed
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Verify MemberStatus Enum (EXPIRED value rejected) ---');
    let expiredRejected = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO members (id, "gymId", "branchId", "memberCode", "firstName", "lastName", status, "joinedAt", "createdAt", "updatedAt")
        VALUES ('mem-exp-${ts}', '${gymA.id}', '${branchA.id}', 'M-EXP-${ts}', 'Exp', 'User', 'EXPIRED'::"MemberStatus", NOW(), NOW(), NOW());
      `);
    } catch (e: any) {
      expiredRejected = e.message.includes('invalid input value for enum') || e.message.includes('MemberStatus');
    }
    assertTest(expiredRejected, 'Setting MemberStatus to EXPIRED is rejected by PostgreSQL enum');

    // -------------------------------------------------------------------------
    // 5. Verify Column-Level Privilege Protection on users
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Verify Column-Level Privilege Protection on users ---');
    let appUserUpdateStatusFailed = false;
    await withTenant(appClient, { orgId: org.id }, async (tx) => {
      try {
        await tx.$executeRawUnsafe(`UPDATE users SET status = 'INACTIVE' WHERE id = '${uActive.id}';`);
      } catch (e: any) {
        appUserUpdateStatusFailed = e.message.includes('permission denied');
      }
    });
    assertTest(appUserUpdateStatusFailed, 'gym_app_user CANNOT UPDATE users.status (Permission denied by column grant)');

    // Cleanup users
    await ownerClient.$executeRawUnsafe(`DELETE FROM users WHERE id IN ('${uActive.id}', 'u-inact-${ts}');`);

  } finally {
    await ownerClient.branch.deleteMany({ where: { id: { in: [branchA.id, branchB.id] } } });
    await ownerClient.gym.deleteMany({ where: { id: { in: [gymA.id, gymB.id] } } });
    await ownerClient.organization.deleteMany({ where: { id: org.id } });
    await ownerClient.$disconnect();
    await appClient.$disconnect();
  }

  console.log('\n================================================================');
  console.log(`BATCH B VERIFICATION TEST SUMMARY: TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

verifyBatchB().catch((e) => {
  console.error('Fatal error in verifyBatchB:', e);
  process.exit(1);
});
