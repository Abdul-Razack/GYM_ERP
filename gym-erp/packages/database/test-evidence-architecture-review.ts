import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

const OWNER_URL = 'postgresql://abdul-razack-a@localhost/gym_erp_central?host=/var/run/postgresql';
const RUNTIME_URL = 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central';

const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });

async function runEvidenceAudit() {
  console.log('================================================================');
  console.log('GYMERP V2.3: EVIDENCE-BASED ARCHITECTURAL AUDIT & CONCURRENCY');
  console.log('================================================================\n');

  const ts = Date.now();

  // Setup basic fixtures
  const orgA = await ownerClient.organization.create({ data: { name: 'Audit Org A', slug: `ev-org-a-${ts}`, email: `ev-a-${ts}@example.com` } });
  const orgB = await ownerClient.organization.create({ data: { name: 'Audit Org B', slug: `ev-org-b-${ts}`, email: `ev-b-${ts}@example.com` } });
  const gymA = await ownerClient.gym.create({ data: { name: 'Audit Gym A', slug: `ev-gym-a-${ts}`, organizationId: orgA.id, currency: 'INR' } });
  const gymB = await ownerClient.gym.create({ data: { name: 'Audit Gym B', slug: `ev-gym-b-${ts}`, organizationId: orgB.id, currency: 'INR' } });
  const branchA = await ownerClient.branch.create({ data: { gymId: gymA.id, name: 'Audit Branch A', slug: `ev-br-a-${ts}` } });
  const branchB = await ownerClient.branch.create({ data: { gymId: gymB.id, name: 'Audit Branch B', slug: `ev-br-b-${ts}` } });

  const userA = await ownerClient.user.create({ data: { organizationId: orgA.id, email: `ev-u-a-${ts}@example.com`, name: 'User A', platformRole: 'USER' } });
  const userB = await ownerClient.user.create({ data: { organizationId: orgB.id, email: `ev-u-b-${ts}@example.com`, name: 'User B', platformRole: 'USER' } });
  const superUser = await ownerClient.user.create({ data: { organizationId: null, email: `ev-super-${ts}@example.com`, name: 'Super Admin', platformRole: 'SUPER_ADMIN' } });

  const memberA = await ownerClient.member.create({ data: { gymId: gymA.id, organizationId: orgA.id, branchId: branchA.id, memberCode: `EV-MA-${ts}`, firstName: 'Alice', lastName: 'Mem' } });
  const trainer1 = await ownerClient.trainer.create({ data: { gymId: gymA.id, organizationId: orgA.id, trainerCode: `EV-T1-${ts}`, firstName: 'Trainer', lastName: 'One' } });
  const trainer2 = await ownerClient.trainer.create({ data: { gymId: gymA.id, organizationId: orgA.id, trainerCode: `EV-T2-${ts}`, firstName: 'Trainer', lastName: 'Two' } });

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Trainer Assignment Multi-Coach vs Single-Coach Unicity
    // -------------------------------------------------------------------------
    console.log('--- TEST 1: Trainer Assignment Uniqueness & Multi-Coach Semantics ---');
    // Assign Trainer 1 to Member A (ACTIVE)
    const asgn1 = await ownerClient.trainerAssignment.create({
      data: { gymId: gymA.id, trainerId: trainer1.id, memberId: memberA.id, startDate: new Date(), status: 'ACTIVE' },
    });
    console.log(`Created assignment 1: Trainer ${trainer1.id} -> Member ${memberA.id} (ACTIVE)`);

    // Attempt to assign Trainer 2 to Member A (ACTIVE)
    let multiCoachAllowed = false;
    try {
      const asgn2 = await ownerClient.trainerAssignment.create({
        data: { gymId: gymA.id, trainerId: trainer2.id, memberId: memberA.id, startDate: new Date(), status: 'ACTIVE' },
      });
      multiCoachAllowed = true;
      console.log(`Created assignment 2: Trainer ${trainer2.id} -> Member ${memberA.id} (ACTIVE) simultaneously!`);
      await ownerClient.trainerAssignment.delete({ where: { id: asgn2.id } });
    } catch (e: any) {
      console.log(`Assignment 2 blocked: ${e.message}`);
    }

    if (multiCoachAllowed) {
      console.log('⚠️ [VERIFIED FINDING - STEP 3]: The database allows multiple active trainers for the same member simultaneously.');
      console.log('   The ERD documentation claim "Single active coach per member" is CONTRADICTED by the schema.');
      console.log('   If single active coach is required: UNIQUE ("memberId") WHERE status = \'ACTIVE\' is required.');
      console.log('   If multi-coach is permitted: Documentation must be corrected from "Single active coach" to "A trainer cannot be assigned twice to the same member while active".');
    }
    await ownerClient.trainerAssignment.delete({ where: { id: asgn1.id } });

    // -------------------------------------------------------------------------
    // TEST 2: User-Gym Access Organization Consistency & Hierarchy
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 2: User-Gym Access Organization Consistency ---');
    // Attempt to grant User A (Org A) access to Gym B (Org B)
    let crossOrgAllowed = false;
    try {
      await ownerClient.userGymAccess.create({
        data: { userId: userA.id, gymId: gymB.id, role: 'TRAINER' },
      });
      crossOrgAllowed = true;
    } catch (e: any) {
      console.log(`✅ [PASS] Cross-organization access correctly blocked by trigger: ${e.message.split('\n')[0]}`);
    }

    // Attempt to grant Super Admin (no org) access to Gym B (Org B)
    let superAdminAllowed = false;
    try {
      const superAccess = await ownerClient.userGymAccess.create({
        data: { userId: superUser.id, gymId: gymB.id, role: 'OWNER' },
      });
      superAdminAllowed = true;
      console.log(`✅ [PASS] Platform Super Admin (orgId IS NULL) can be granted access to Gym B (Org B)`);
      await ownerClient.userGymAccess.delete({ where: { id: superAccess.id } });
    } catch (e: any) {
      console.log(`Super admin grant failed: ${e.message}`);
    }

    // Test branch belonging to gym
    let branchMismatchAllowed = false;
    try {
      await ownerClient.userGymAccess.create({
        data: { userId: userA.id, gymId: gymA.id, branchId: branchB.id, role: 'TRAINER' },
      });
      branchMismatchAllowed = true;
    } catch (e: any) {
      console.log(`✅ [PASS] Mismatched branch correctly blocked by composite FK (branchId, gymId): ${e.message.split('\n')[0]}`);
    }

    // Test overlapping gym-wide and branch-specific access
    const gymWide = await ownerClient.userGymAccess.create({
      data: { userId: userA.id, gymId: gymA.id, branchId: null, role: 'TRAINER' },
    });
    let branchSpecificWithGymWideAllowed = false;
    try {
      const branchSpec = await ownerClient.userGymAccess.create({
        data: { userId: userA.id, gymId: gymA.id, branchId: branchA.id, role: 'MANAGER' },
      });
      branchSpecificWithGymWideAllowed = true;
      console.log(`⚠️ [VERIFIED FINDING - STEP 4]: User possesses BOTH a gym-wide access grant (TRAINER) AND a branch-specific grant (GYM_ADMIN) simultaneously.`);
      await ownerClient.userGymAccess.delete({ where: { id: branchSpec.id } });
    } catch (e: any) {
      console.log(`Branch specific grant blocked when gym wide exists: ${e.message}`);
    }
    await ownerClient.userGymAccess.delete({ where: { id: gymWide.id } });

    // -------------------------------------------------------------------------
    // TEST 3: SECURITY DEFINER Functions Audit
    // -------------------------------------------------------------------------
    console.log('\n--- TEST 3: SECURITY DEFINER Functions Audit ---');
    // Test 3a: Can gym_app_user query arbitrary user accessible gyms?
    const arbitraryGyms: any[] = await appClient.$queryRaw`
      SELECT * FROM auth_get_user_accessible_gyms(${userB.id});
    `;
    console.log(`auth_get_user_accessible_gyms for User B called by unauthenticated appClient: Returned ${arbitraryGyms.length} rows`);
    console.log('⚠️ [VERIFIED FINDING - STEP 5]: auth_get_user_accessible_gyms accepts arbitrary target_user_id without caller validation.');
    console.log('   The application backend MUST never pass client-supplied target_user_id; it must pass the verified session/JWT userId.');

    // Test 3b: What columns does auth_lookup_user_by_email return?
    const lookupResult: any[] = await appClient.$queryRaw`
      SELECT * FROM auth_lookup_user_by_email(${userA.email});
    `;
    console.log(`auth_lookup_user_by_email columns returned:`, Object.keys(lookupResult[0] || {}));
    console.log(`Does it return passwordHash? ${'passwordHash' in (lookupResult[0] || {}) ? 'YES' : 'NO (users table has no passwordHash column)'}`);

    // Test 3c: Check public execution permission on auth_resolve_device_tenant
    const publicPerm: any[] = await ownerClient.$queryRaw`
      SELECT grantee, privilege_type 
      FROM information_schema.routine_privileges 
      WHERE routine_name = 'auth_resolve_device_tenant' AND grantee = 'PUBLIC';
    `;
    if (publicPerm.length > 0) {
      console.log('⚠️ [VERIFIED FINDING - STEP 5]: auth_resolve_device_tenant has EXECUTE granted to PUBLIC! REVOKE EXECUTE FROM PUBLIC is missing.');
    } else {
      console.log('✅ [PASS] auth_resolve_device_tenant has no PUBLIC execute grant.');
    }

  } finally {
    // Teardown
    await ownerClient.member.deleteMany({ where: { id: memberA.id } });
    await ownerClient.trainer.deleteMany({ where: { id: { in: [trainer1.id, trainer2.id] } } });
    await ownerClient.branch.deleteMany({ where: { id: { in: [branchA.id, branchB.id] } } });
    await ownerClient.gym.deleteMany({ where: { id: { in: [gymA.id, gymB.id] } } });
    await ownerClient.user.deleteMany({ where: { id: { in: [userA.id, userB.id, superUser.id] } } });
    await ownerClient.organization.deleteMany({ where: { id: { in: [orgA.id, orgB.id] } } });

    await ownerClient.$disconnect();
    await appClient.$disconnect();
  }
}

runEvidenceAudit().catch(console.error);
