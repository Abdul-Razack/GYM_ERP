import { PrismaClient } from '@prisma/client';
import { withTenant } from './src/tenant.ts';

// Configuration URLs
const OWNER_URL = 'postgresql://abdul-razack-a@localhost/gym_erp_central?host=/var/run/postgresql';
const RUNTIME_URL = 'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central';
const ADMIN_URL = 'postgresql://gym_admin_user:gym_admin_password_local@127.0.0.1:5432/gym_erp_central';

// Separate clients
const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });
const appClient = new PrismaClient({ datasourceUrl: RUNTIME_URL });
const adminClient = new PrismaClient({ datasourceUrl: ADMIN_URL });

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, failureDetail?: string) {
  if (condition) {
    console.log(`✅ [PASS] ${testName}`);
    passed++;
  } else {
    console.error(`❌ [FAIL] ${testName}${failureDetail ? ` -> ${failureDetail}` : ''}`);
    failed++;
    process.exitCode = 1;
  }
}

async function main() {
  console.log('================================================================');
  console.log('GYMERP V2.3 MIGRATION 1 & 1b: ROLES, RLS & SECURITY HARDENING');
  console.log('Connecting as: gym_app_user (strictly unprivileged non-owner)');
  console.log('================================================================\n');

  try {
    // ----------------------------------------------------------------
    // 0. FIXTURE SETUP (via Owner Client ONLY)
    // ----------------------------------------------------------------
    console.log('--- 0. Setup Fixtures (via Owner Client) ---');
    const slugA = `org-rls-a-${Date.now()}`;
    const slugB = `org-rls-b-${Date.now()}`;

    const orgA = await ownerClient.organization.create({
      data: { name: 'RLS Org Alpha', slug: slugA, email: `${slugA}@example.com` },
    });
    const orgB = await ownerClient.organization.create({
      data: { name: 'RLS Org Beta', slug: slugB, email: `${slugB}@example.com` },
    });

    const gymA = await ownerClient.gym.create({
      data: { name: 'Iron Gym Alpha', slug: `iron-a-${Date.now()}`, organizationId: orgA.id, currency: 'INR' },
    });
    const gymB = await ownerClient.gym.create({
      data: { name: 'Titan Gym Beta', slug: `titan-b-${Date.now()}`, organizationId: orgB.id, currency: 'INR' },
    });

    const branchA = await ownerClient.branch.create({
      data: { gymId: gymA.id, name: 'Alpha Main', slug: `alpha-main-${Date.now()}` },
    });
    const branchB = await ownerClient.branch.create({
      data: { gymId: gymB.id, name: 'Beta Downtown', slug: `beta-downtown-${Date.now()}` },
    });

    const userAlice = await ownerClient.user.create({
      data: { name: 'Alice Alpha', email: `alice-${Date.now()}@example.com`, organizationId: orgA.id },
    });

    const userBob = await ownerClient.user.create({
      data: { name: 'Bob Beta', email: `bob-${Date.now()}@example.com`, organizationId: orgB.id },
    });

    await ownerClient.userGymAccess.create({
      data: { userId: userAlice.id, gymId: gymA.id, role: 'MANAGER' },
    });

    const memberA = await ownerClient.member.create({
      data: {
        gymId: gymA.id,
        organizationId: orgA.id,
        branchId: branchA.id,
        memberCode: `MEM-A-${Date.now()}`,
        firstName: 'Alice',
        lastName: 'Member',
      },
    });

    const memberB = await ownerClient.member.create({
      data: {
        gymId: gymB.id,
        organizationId: orgB.id,
        branchId: branchB.id,
        memberCode: `MEM-B-${Date.now()}`,
        firstName: 'Bob',
        lastName: 'Titan',
      },
    });

    const trainerA = await ownerClient.trainer.create({
      data: {
        gymId: gymA.id,
        organizationId: orgA.id,
        trainerCode: `TRN-A-${Date.now()}`,
        firstName: 'John',
        lastName: 'Trainer',
      },
    });

    const certA = await ownerClient.trainerCertification.create({
      data: {
        trainerId: trainerA.id,
        certificationName: 'NASM-CPT',
        issuingOrganization: 'NASM',
        issuedAt: new Date('2025-01-01'),
        expiresAt: new Date('2027-01-01'),
      },
    });

    const deviceWebhookPath = `wh-device-a-${Date.now()}`;
    const deviceA = await ownerClient.attendanceDevice.create({
      data: {
        gymId: gymA.id,
        branchId: branchA.id,
        name: 'Main Scanner A',
        identifier: `DEV-A-${Date.now()}`,
        deviceType: 'BIOMETRIC',
        isActive: true,
        webhookPath: deviceWebhookPath,
      },
    });

    console.log('✅ Fixtures created cleanly in isolated namespaces.\n');

    // ----------------------------------------------------------------
    // 1. DIRECT CONNECTION IDENTITY
    // ----------------------------------------------------------------
    console.log('--- 1. Connection Role & Privileges Identity ---');
    const roleCheck: any[] = await appClient.$queryRaw`SELECT current_user, session_user, rolsuper FROM pg_roles WHERE rolname = current_user;`;
    assert(
      roleCheck.length > 0 && roleCheck[0].current_user === 'gym_app_user' && !roleCheck[0].rolsuper,
      'appClient is authenticated directly as non-superuser gym_app_user',
      JSON.stringify(roleCheck)
    );

    const rlsBypassCheck: any[] = await appClient.$queryRaw`SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user;`;
    assert(
      rlsBypassCheck.length > 0 && rlsBypassCheck[0].rolbypassrls === false,
      'gym_app_user has rolbypassrls = false (RLS is strictly non-bypassable)',
      JSON.stringify(rlsBypassCheck)
    );

    // ----------------------------------------------------------------
    // 2. PRIVILEGE MATRIX ENFORCEMENT
    // ----------------------------------------------------------------
    console.log('\n--- 2. Privilege Matrix Restrictions ---');

    // Attempt TRUNCATE on members -> MUST fail
    let truncateFailed = false;
    try {
      await appClient.$executeRawUnsafe('TRUNCATE TABLE members;');
    } catch (e: any) {
      truncateFailed = e.message.includes('permission denied');
    }
    assert(truncateFailed, 'TRUNCATE on members is denied to gym_app_user');

    // Attempt DELETE on invoices -> MUST fail
    let deleteInvoiceFailed = false;
    try {
      await appClient.$executeRawUnsafe('DELETE FROM invoices;');
    } catch (e: any) {
      deleteInvoiceFailed = e.message.includes('permission denied');
    }
    assert(deleteInvoiceFailed, 'DELETE on invoices is denied to gym_app_user');

    // Attempt UPDATE on audit_logs -> MUST fail
    let updateAuditFailed = false;
    try {
      await appClient.$executeRawUnsafe("UPDATE audit_logs SET action = 'HACKED';");
    } catch (e: any) {
      updateAuditFailed = e.message.includes('permission denied');
    }
    assert(updateAuditFailed, 'UPDATE on audit_logs is denied to gym_app_user');

    // Attempt SELECT on _prisma_migrations -> MUST fail
    let selectMigrationsFailed = false;
    try {
      await appClient.$executeRawUnsafe('SELECT * FROM _prisma_migrations;');
    } catch (e: any) {
      selectMigrationsFailed = e.message.includes('permission denied');
    }
    assert(selectMigrationsFailed, 'SELECT on _prisma_migrations is denied to gym_app_user');

    // ----------------------------------------------------------------
    // 3. AUTH BOOTSTRAP FUNCTIONS (SECURITY DEFINER)
    // ----------------------------------------------------------------
    console.log('\n--- 3. Auth Bootstrap Functions (Security Definer) ---');

    // Verify owner of auth functions is gym_auth_definer
    const funcOwnerCheck: any[] = await appClient.$queryRaw`
      SELECT proname, proowner::regrole::text as owner 
      FROM pg_proc 
      WHERE proname IN ('auth_lookup_user_by_email', 'auth_get_user_accessible_gyms', 'auth_resolve_device_tenant');
    `;
    const allOwnedByAuthDefiner = funcOwnerCheck.length === 3 && funcOwnerCheck.every((f) => f.owner === 'gym_auth_definer');
    assert(
      allOwnedByAuthDefiner,
      'Auth bootstrap functions are owned by dedicated minimal role gym_auth_definer',
      JSON.stringify(funcOwnerCheck)
    );

    // Lookup user by email without tenant context
    const lookupResult: any[] = await appClient.$queryRaw`
      SELECT * FROM public.auth_lookup_user_by_email(${userAlice.email});
    `;
    assert(
      lookupResult.length === 1 && lookupResult[0].id === userAlice.id && !lookupResult[0].passwordHash,
      'auth_lookup_user_by_email successfully resolves user without pre-existing tenant context',
      JSON.stringify(lookupResult)
    );

    // Lookup user accessible gyms without tenant context
    const gymsResult: any[] = await appClient.$queryRaw`
      SELECT * FROM public.auth_get_user_accessible_gyms(${userAlice.id});
    `;
    assert(
      gymsResult.length === 1 && gymsResult[0].gymId === gymA.id && gymsResult[0].role === 'MANAGER',
      'auth_get_user_accessible_gyms returns user gym grants without pre-existing tenant context',
      JSON.stringify(gymsResult)
    );

    // ----------------------------------------------------------------
    // 4. FAIL-CLOSED RLS (WHEN NO TENANT CONTEXT IS SET)
    // ----------------------------------------------------------------
    console.log('\n--- 4. Fail-Closed RLS Behavior ---');

    // Direct query without context must return 0 rows
    const membersWithoutContext: any[] = await appClient.$queryRaw`SELECT id FROM members;`;
    assert(
      membersWithoutContext.length === 0,
      'SELECT from members without app.current_gym_id returns 0 rows (fail-closed)',
      `Returned ${membersWithoutContext.length} rows`
    );

    const trainersWithoutContext: any[] = await appClient.$queryRaw`SELECT id FROM trainers;`;
    assert(
      trainersWithoutContext.length === 0,
      'SELECT from trainers without app.current_gym_id returns 0 rows (fail-closed)',
      `Returned ${trainersWithoutContext.length} rows`
    );

    // INSERT without context must fail RLS WITH CHECK
    let insertWithoutContextFailed = false;
    try {
      await appClient.$executeRaw`
        INSERT INTO members (id, "gymId", "organizationId", "branchId", "memberCode", "firstName", "lastName", status, "joinedAt", "createdAt", "updatedAt")
        VALUES ('mem-leak-test', ${gymA.id}, ${orgA.id}, ${branchA.id}, 'LEAK-1', 'Leak', 'Test', 'ACTIVE'::"MemberStatus", NOW(), NOW(), NOW());
      `;
    } catch (e: any) {
      insertWithoutContextFailed = e.message.includes('row-level security policy') || e.message.includes('violates');
    }
    assert(
      insertWithoutContextFailed,
      'INSERT into members without app.current_gym_id is rejected by RLS WITH CHECK'
    );

    // ----------------------------------------------------------------
    // 5. TENANT ISOLATION VIA withTenant HELPER
    // ----------------------------------------------------------------
    console.log('\n--- 5. Parameterized withTenant Transaction Isolation ---');

    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      // 5.1 Query isolation: Gym A context sees only Member A, NOT Member B
      const visibleMembers: any[] = await tx.$queryRaw`SELECT id, "gymId" FROM members;`;
      const hasMemberA = visibleMembers.some((m) => m.id === memberA.id);
      const hasMemberB = visibleMembers.some((m) => m.id === memberB.id);

      assert(
        hasMemberA && !hasMemberB,
        'withTenant(gymA) sees Member A and strictly isolates Member B (Gym B)',
        `Visible IDs: ${JSON.stringify(visibleMembers)}`
      );

      // 5.2 Cross-tenant UPDATE: attempt to update Member B while in Gym A context
      const updateResult = await tx.$executeRaw`
        UPDATE members SET "firstName" = 'HACKED' WHERE id = ${memberB.id};
      `;
      assert(
        updateResult === 0,
        'Cross-tenant UPDATE on Gym B record returns 0 rows affected'
      );

      // Control check: Member B must remain unchanged in DB
      const controlMemberB = await ownerClient.member.findUnique({ where: { id: memberB.id } });
      assert(
        controlMemberB?.firstName === 'Bob',
        'Control assertion: Member B was not modified in the physical database'
      );

      // 5.3 Cross-tenant DELETE: attempt to delete Member B while in Gym A context
      const deleteResult = await tx.$executeRaw`
        DELETE FROM members WHERE id = ${memberB.id};
      `;
      assert(
        deleteResult === 0,
        'Cross-tenant DELETE on Gym B record returns 0 rows affected'
      );

      // Control check: Member B must still exist in DB
      const controlMemberBExists = await ownerClient.member.findUnique({ where: { id: memberB.id } });
      assert(
        controlMemberBExists !== null,
        'Control assertion: Member B still exists in the physical database'
      );

      // 5.4 Cross-tenant INSERT rejection: attempt to insert record with Gym B id while in Gym A context
      let crossInsertFailed = false;
      try {
        await tx.$executeRaw`
          INSERT INTO members (id, "gymId", "organizationId", "branchId", "memberCode", "firstName", "lastName", status, "joinedAt", "createdAt", "updatedAt")
          VALUES ('mem-cross-leak', ${gymB.id}, ${orgB.id}, ${branchB.id}, 'CROSS-1', 'Cross', 'Hacker', 'ACTIVE'::"MemberStatus", NOW(), NOW(), NOW());
        `;
      } catch (e: any) {
        crossInsertFailed = e.message.includes('row-level security policy') || e.message.includes('violates');
      }
      assert(
        crossInsertFailed,
        'Cross-tenant INSERT into Gym B while scoped to Gym A is rejected by WITH CHECK policy'
      );
    });

    // ----------------------------------------------------------------
    // 6. LEGACY app.bypass_rls BYPASS ELIMINATION
    // ----------------------------------------------------------------
    console.log('\n--- 6. Elimination of app.bypass_rls Escape Hatch ---');

    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      // Attempt to spoof bypass_rls
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true);`;

      const visibleWithSpoof: any[] = await tx.$queryRaw`SELECT id, "gymId" FROM members;`;
      const leaked = visibleWithSpoof.some((m) => m.id === memberB.id);
      assert(
        !leaked,
        'Setting app.bypass_rls = on has ZERO effect; Gym B records remain strictly unexposed',
        `Visible: ${JSON.stringify(visibleWithSpoof)}`
      );
    });

    // ----------------------------------------------------------------
    // 7. JOIN-BASED RLS (TRAINER_CERTIFICATIONS)
    // ----------------------------------------------------------------
    console.log('\n--- 7. Join-Based RLS on Child Tables (Certifications) ---');

    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const visibleCerts: any[] = await tx.$queryRaw`
        SELECT id, "trainerId", "certificationName" FROM trainer_certifications;
      `;
      assert(
        visibleCerts.some((c) => c.id === certA.id),
        'Gym A context successfully accesses certifications for Gym A trainer via join-based policy',
        JSON.stringify(visibleCerts)
      );
    });

    await withTenant(appClient, { gymId: gymB.id, orgId: orgB.id }, async (tx) => {
      const visibleCertsFromB: any[] = await tx.$queryRaw`
        SELECT id, "trainerId", "certificationName" FROM trainer_certifications;
      `;
      assert(
        !visibleCertsFromB.some((c) => c.id === certA.id),
        'Gym B context CANNOT see certifications belonging to Gym A trainer',
        JSON.stringify(visibleCertsFromB)
      );
    });

    // ----------------------------------------------------------------
    // 8. AUDIT LOG IMMUTABILITY & AUDIT RECORD CREATION
    // ----------------------------------------------------------------
    console.log('\n--- 8. Audit Log Append-Only Guarantees ---');

    const auditId = `aud-${Date.now()}`;
    await appClient.$executeRaw`
      INSERT INTO audit_logs (id, "organizationId", "gymId", "userId", action, "resourceType", "resourceId", "createdAt")
      VALUES (${auditId}, NULL, NULL, NULL, 'SYSTEM_AUDIT_PING', 'System', 'sys-test-1', NOW());
    `;
    const auditCreated = await ownerClient.auditLog.findUnique({ where: { id: auditId } });
    assert(
      auditCreated !== null && auditCreated.action === 'SYSTEM_AUDIT_PING',
      'gym_app_user can successfully append to audit_logs'
    );

    // ----------------------------------------------------------------
    // 9. ADMIN BYPASSRLS ROLE VERIFICATION
    // ----------------------------------------------------------------
    console.log('\n--- 9. Platform Admin Client (gym_admin_user with BYPASSRLS) ---');

    const adminMembers: any[] = await adminClient.$queryRaw`SELECT id FROM members;`;
    const hasA = adminMembers.some((m) => m.id === memberA.id);
    const hasB = adminMembers.some((m) => m.id === memberB.id);
    assert(
      hasA && hasB,
      'gym_admin_user (BYPASSRLS) can view all tenant records without tenant context',
      `Count: ${adminMembers.length}`
    );

    // ----------------------------------------------------------------
    // 10. MIGRATION 1b: COLUMN-LEVEL PRIVILEGE RESTRICTIONS
    // ----------------------------------------------------------------
    console.log('\n--- 10. Migration 1b: Column-Level Privilege Restrictions ---');

    // 10.1 Permitted profile update on users
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$executeRaw`
        UPDATE users SET name = 'Alice Updated Name', "avatarUrl" = 'https://example.com/avatar.png'
        WHERE id = ${userAlice.id};
      `;
    });
    const updatedUser = await ownerClient.user.findUnique({ where: { id: userAlice.id } });
    assert(
      updatedUser?.name === 'Alice Updated Name' && updatedUser?.avatarUrl === 'https://example.com/avatar.png',
      'gym_app_user can UPDATE permitted user profile columns (name, avatarUrl)',
      `Actual: name=${updatedUser?.name}, avatarUrl=${updatedUser?.avatarUrl}`
    );

    // 10.2 Denied non-profile update on users (platformRole)
    let updatePlatformRoleFailed = false;
    try {
      await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
        await tx.$executeRaw`
          UPDATE users SET "platformRole" = 'SUPER_ADMIN'::"PlatformRole"
          WHERE id = ${userAlice.id};
        `;
      });
    } catch (e: any) {
      updatePlatformRoleFailed = e.message.includes('permission denied for table users') || e.message.includes('permission denied');
    }
    assert(updatePlatformRoleFailed, 'gym_app_user CANNOT UPDATE platformRole on users (permission denied)');

    // 10.3 Denied non-profile update on users (organizationId)
    let updateOrgIdFailed = false;
    try {
      await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
        await tx.$executeRaw`
          UPDATE users SET "organizationId" = ${orgB.id}
          WHERE id = ${userAlice.id};
        `;
      });
    } catch (e: any) {
      updateOrgIdFailed = e.message.includes('permission denied for table users') || e.message.includes('permission denied');
    }
    assert(updateOrgIdFailed, 'gym_app_user CANNOT UPDATE organizationId on users (permission denied)');

    // 10.4 Denied non-profile update on users (email)
    let updateEmailFailed = false;
    try {
      await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
        await tx.$executeRaw`
          UPDATE users SET email = 'hacked@example.com'
          WHERE id = ${userAlice.id};
        `;
      });
    } catch (e: any) {
      updateEmailFailed = e.message.includes('permission denied for table users') || e.message.includes('permission denied');
    }
    assert(updateEmailFailed, 'gym_app_user CANNOT UPDATE email on users (permission denied)');

    // 10.5 Permitted profile update on gyms
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      await tx.$executeRaw`
        UPDATE gyms SET description = 'Updated Alpha Description', address = '456 Iron Way'
        WHERE id = ${gymA.id};
      `;
    });
    const updatedGym = await ownerClient.gym.findUnique({ where: { id: gymA.id } });
    assert(
      updatedGym?.description === 'Updated Alpha Description' && updatedGym?.address === '456 Iron Way',
      'gym_app_user can UPDATE permitted gym profile columns (description, address)',
      `Actual: description=${updatedGym?.description}, address=${updatedGym?.address}`
    );

    // 10.6 Denied system update on gyms (currency / organizationId)
    let updateGymOrgFailed = false;
    try {
      await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
        await tx.$executeRaw`
          UPDATE gyms SET "organizationId" = ${orgB.id}
          WHERE id = ${gymA.id};
        `;
      });
    } catch (e: any) {
      updateGymOrgFailed = e.message.includes('permission denied for table gyms') || e.message.includes('permission denied');
    }
    assert(updateGymOrgFailed, 'gym_app_user CANNOT UPDATE organizationId on gyms (permission denied)');

    // 10.7 Denied INSERT on gyms
    let insertGymFailed = false;
    try {
      await appClient.$executeRaw`
        INSERT INTO gyms (id, "organizationId", name, slug, currency, status, "createdAt", "updatedAt")
        VALUES ('gym-hacked', ${orgA.id}, 'Hacked Gym', 'hacked-gym', 'INR', 'ACTIVE'::"GymStatus", NOW(), NOW());
      `;
    } catch (e: any) {
      insertGymFailed = e.message.includes('permission denied for table gyms') || e.message.includes('permission denied');
    }
    assert(insertGymFailed, 'gym_app_user CANNOT INSERT into gyms (permission denied)');

    // ----------------------------------------------------------------
    // 11. MIGRATION 1b: USERS TABLE RLS ISOLATION
    // ----------------------------------------------------------------
    console.log('\n--- 11. Migration 1b: Users Table RLS Isolation ---');

    // Fail-closed without context
    const usersWithoutContext: any[] = await appClient.$queryRaw`SELECT id FROM users;`;
    assert(
      usersWithoutContext.length === 0,
      'SELECT from users without app.current_org_id returns 0 rows (fail-closed)'
    );

    // Scoped to Org A sees User Alice, NOT User Bob (Org B)
    await withTenant(appClient, { gymId: gymA.id, orgId: orgA.id }, async (tx) => {
      const visibleUsers: any[] = await tx.$queryRaw`SELECT id, name FROM users;`;
      const seesAlice = visibleUsers.some((u) => u.id === userAlice.id);
      const seesBob = visibleUsers.some((u) => u.id === userBob.id);
      assert(
        seesAlice && !seesBob,
        'withTenant(orgA) sees User Alice and strictly isolates User Bob (Org B)',
        `Visible users: ${JSON.stringify(visibleUsers)}`
      );
    });

    // ----------------------------------------------------------------
    // 12. MIGRATION 1b: MISMATCHED GYM AND ORG REJECTION
    // ----------------------------------------------------------------
    console.log('\n--- 12. Migration 1b: Mismatched Gym and Organization Hardening ---');

    // Attempt withTenant with Gym A (belongs to Org A), but passing Org B
    await withTenant(appClient, { gymId: gymA.id, orgId: orgB.id }, async (tx) => {
      const mismatchedGyms: any[] = await tx.$queryRaw`SELECT id FROM gyms WHERE id = ${gymA.id};`;
      assert(
        mismatchedGyms.length === 0,
        'Mismatched context (gymA with orgB) returns 0 rows from gyms (strict cross-tenant block)',
        `Returned: ${JSON.stringify(mismatchedGyms)}`
      );
    });

    // ----------------------------------------------------------------
    // 13. MIGRATION 1b: NARROW WEBHOOK TENANT RESOLUTION
    // ----------------------------------------------------------------
    console.log('\n--- 13. Migration 1b: Narrow Webhook Tenant Resolution ---');

    // Resolve valid device webhook path without tenant context
    const resolvedDevice: any[] = await appClient.$queryRaw`
      SELECT * FROM public.auth_resolve_device_tenant(${deviceWebhookPath});
    `;
    assert(
      resolvedDevice.length === 1 &&
      resolvedDevice[0].deviceId === deviceA.id &&
      resolvedDevice[0].gymId === gymA.id &&
      resolvedDevice[0].organizationId === orgA.id,
      'auth_resolve_device_tenant resolves valid device path to correct gym and org without pre-existing context',
      JSON.stringify(resolvedDevice)
    );

    // Non-existent webhook path returns 0 rows
    const nonExistentDevice: any[] = await appClient.$queryRaw`
      SELECT * FROM public.auth_resolve_device_tenant('invalid_path_fake_123');
    `;
    assert(
      nonExistentDevice.length === 0,
      'auth_resolve_device_tenant returns 0 rows for unverified or invalid path'
    );

    // ----------------------------------------------------------------
    // CLEANUP
    // ----------------------------------------------------------------
    console.log('\n--- Cleanup Test Fixtures ---');
    await ownerClient.attendanceDevice.deleteMany({ where: { id: deviceA.id } });
    await ownerClient.trainerCertification.deleteMany({ where: { id: certA.id } });
    await ownerClient.trainer.deleteMany({ where: { id: trainerA.id } });
    await ownerClient.member.deleteMany({ where: { id: { in: [memberA.id, memberB.id] } } });
    await ownerClient.userGymAccess.deleteMany({ where: { userId: userAlice.id } });
    await ownerClient.user.deleteMany({ where: { id: { in: [userAlice.id, userBob.id] } } });
    await ownerClient.branch.deleteMany({ where: { id: { in: [branchA.id, branchB.id] } } });
    await ownerClient.gym.deleteMany({ where: { id: { in: [gymA.id, gymB.id] } } });
    await ownerClient.organization.deleteMany({ where: { id: { in: [orgA.id, orgB.id] } } });
    console.log('✅ Fixtures cleaned up.\n');

  } finally {
    await ownerClient.$disconnect();
    await appClient.$disconnect();
    await adminClient.$disconnect();
  }

  console.log('================================================================');
  console.log(`FINAL RESULT: ${passed} PASSED | ${failed} FAILED`);
  console.log('================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
