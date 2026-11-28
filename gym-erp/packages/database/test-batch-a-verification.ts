import { PrismaClient } from '@prisma/client';

const OWNER_URL = 'postgresql://abdul-razack-a@localhost/gym_erp_central?host=/var/run/postgresql';
const ownerClient = new PrismaClient({ datasourceUrl: OWNER_URL });

async function verifyBatchA() {
  console.log('================================================================');
  console.log('BATCH A POST-MIGRATION CATALOG & INTEGRITY TEST SUITE');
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

  // 1. Verify inv_valid_calc Remediation in Catalog
  console.log('--- 1. Verify inv_valid_calc Remediation ---');
  const invRows: any[] = await ownerClient.$queryRaw`
    SELECT id, "invoiceNumber", "billingPeriodStart", "billingPeriodEnd" 
    FROM invoices 
    WHERE id = 'inv_valid_calc';
  `;
  const inv = invRows[0];
  const start = new Date(inv.billingPeriodStart).getTime();
  const end = new Date(inv.billingPeriodEnd).getTime();
  assertTest(end > start, `inv_valid_calc billingPeriodEnd is strictly greater than start (+1 month)`, `End: ${inv.billingPeriodEnd}, Start: ${inv.billingPeriodStart}`);

  // Setup test fixtures
  const org = await ownerClient.organization.create({ data: { name: 'BatchA Org', slug: `ba-org-${ts}`, email: `ba-${ts}@example.com` } });
  const gym = await ownerClient.gym.create({ data: { name: 'BatchA Gym', slug: `ba-gym-${ts}`, organizationId: org.id, currency: 'INR' } });
  const branch = await ownerClient.branch.create({ data: { gymId: gym.id, name: 'BatchA Branch', slug: `ba-br-${ts}` } });
  const member = await ownerClient.member.create({ data: { gymId: gym.id, organizationId: org.id, branchId: branch.id, memberCode: `BA-M-${ts}`, firstName: 'Alice', lastName: 'BatchA' } });
  const trainer1 = await ownerClient.trainer.create({ data: { gymId: gym.id, organizationId: org.id, trainerCode: `BA-T1-${ts}`, firstName: 'Trainer', lastName: 'One' } });
  const trainer2 = await ownerClient.trainer.create({ data: { gymId: gym.id, organizationId: org.id, trainerCode: `BA-T2-${ts}`, firstName: 'Trainer', lastName: 'Two' } });

  try {
    // 2. Verify branches.slug NOT NULL constraint
    console.log('\n--- 2. Verify branches.slug NOT NULL ---');
    let nullSlugFailed = false;
    let nullSlugErr = '';
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO branches (id, "gymId", name, slug, status, "createdAt", "updatedAt")
        VALUES ('br-null-${ts}', '${gym.id}', 'Null Branch', NULL, 'ACTIVE', NOW(), NOW());
      `);
    } catch (e: any) {
      nullSlugFailed = true;
      nullSlugErr = e.message;
    }
    assertTest(nullSlugFailed, 'branches.slug rejects NULL values with not-null constraint', nullSlugErr);

    // 3. Verify trainer_assignments Option B Partial Unique Index
    console.log('\n--- 3. Verify Trainer Assignment Option B Partial Unique Index ---');
    // Assign Trainer 1 to Member (ACTIVE)
    const asgn1 = await ownerClient.trainerAssignment.create({
      data: { gymId: gym.id, trainerId: trainer1.id, memberId: member.id, startDate: new Date(), status: 'ACTIVE' },
    });

    // Assign Trainer 2 to Member (ACTIVE) -> Must SUCCEED (Option B multi-coach permitted)
    let multiCoachSucceeded = false;
    let asgn2Id: string | null = null;
    try {
      const a2 = await ownerClient.trainerAssignment.create({
        data: { gymId: gym.id, trainerId: trainer2.id, memberId: member.id, startDate: new Date(), status: 'ACTIVE' },
      });
      multiCoachSucceeded = true;
      asgn2Id = a2.id;
    } catch (e: any) {
      multiCoachSucceeded = false;
    }
    assertTest(multiCoachSucceeded, 'Option B allows multi-coach: Member can have multiple different active trainers');

    // Attempt duplicate active assignment of Trainer 1 to Member -> Must FAIL
    let duplicateActiveFailed = false;
    let dupErr = '';
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO trainer_assignments (id, "gymId", "trainerId", "memberId", "startDate", status, "assignedAt", "createdAt", "updatedAt")
        VALUES ('asgn-dup-${ts}', '${gym.id}', '${trainer1.id}', '${member.id}', NOW(), 'ACTIVE', NOW(), NOW(), NOW());
      `);
    } catch (e: any) {
      duplicateActiveFailed = true;
      dupErr = e.message;
    }
    assertTest(duplicateActiveFailed, 'Option B prevents duplicate active assignment of the same trainer to the same member', dupErr);

    if (asgn2Id) {
      await ownerClient.trainerAssignment.delete({ where: { id: asgn2Id } });
    }
    await ownerClient.trainerAssignment.delete({ where: { id: asgn1.id } });

    // 4. Verify trainer_assignments Date Check (endDate >= startDate)
    console.log('\n--- 4. Verify trainer_assignments Date Check (endDate >= startDate) ---');
    let invalidAsgnDateFailed = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO trainer_assignments (id, "gymId", "trainerId", "memberId", "startDate", "endDate", status, "assignedAt", "createdAt", "updatedAt")
        VALUES ('asgn-bad-date-${ts}', '${gym.id}', '${trainer1.id}', '${member.id}', NOW(), NOW() - INTERVAL '1 day', 'ACTIVE', NOW(), NOW(), NOW());
      `);
    } catch (e: any) {
      invalidAsgnDateFailed = e.message.includes('chk_trainer_assignment_dates');
    }
    assertTest(invalidAsgnDateFailed, 'trainer_assignments rejects endDate < startDate via chk_trainer_assignment_dates');

    // 5. Verify trainer_certifications Date Check (expiresAt > issuedAt)
    console.log('\n--- 5. Verify trainer_certifications Date Check (expiresAt > issuedAt) ---');
    let invalidCertDateFailed = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO trainer_certifications (id, "trainerId", "certificationName", "issuedAt", "expiresAt", "createdAt")
        VALUES ('cert-bad-${ts}', '${trainer1.id}', 'Cert Bad', NOW(), NOW() - INTERVAL '1 day', NOW());
      `);
    } catch (e: any) {
      invalidCertDateFailed = e.message.includes('chk_cert_dates');
    }
    assertTest(invalidCertDateFailed, 'trainer_certifications rejects expiresAt <= issuedAt via chk_cert_dates');

    // 6. Verify audit_logs Hierarchy Check (gymId requires organizationId)
    console.log('\n--- 6. Verify audit_logs Hierarchy Check (gymId requires organizationId) ---');
    let invalidAuditHierarchyFailed = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO audit_logs (id, "gymId", "organizationId", action, "resourceType", "resourceId", "createdAt")
        VALUES ('aud-bad-${ts}', '${gym.id}', NULL, 'TEST', 'Test', '1', NOW());
      `);
    } catch (e: any) {
      invalidAuditHierarchyFailed = e.message.includes('chk_audit_log_hierarchy');
    }
    assertTest(invalidAuditHierarchyFailed, 'audit_logs rejects gymId IS NOT NULL when organizationId IS NULL via chk_audit_log_hierarchy');

    // 7. Verify invoices Date Checks
    console.log('\n--- 7. Verify invoices Date Checks ---');
    let invalidPeriodFailed = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO invoices (id, "organizationId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd", "baseSubscription", "neonUsageCost", "sanityUsageCost", "maintenanceCost", "markupRate", "totalAmount", currency, status, "dueDate", "createdAt", "updatedAt")
        VALUES ('inv-bad-p-${ts}', '${org.id}', 'INV-BAD-P-${ts}', NOW(), NOW() - INTERVAL '1 day', 100, 0, 0, 0, 0, 100, 'INR', 'PENDING', NOW() + INTERVAL '10 days', NOW(), NOW());
      `);
    } catch (e: any) {
      invalidPeriodFailed = e.message.includes('chk_invoice_billing_period');
    }
    assertTest(invalidPeriodFailed, 'invoices rejects billingPeriodEnd <= billingPeriodStart via chk_invoice_billing_period');

    let invalidDueDateFailed = false;
    try {
      await ownerClient.$executeRawUnsafe(`
        INSERT INTO invoices (id, "organizationId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd", "baseSubscription", "neonUsageCost", "sanityUsageCost", "maintenanceCost", "markupRate", "totalAmount", currency, status, "dueDate", "createdAt", "updatedAt")
        VALUES ('inv-bad-due-${ts}', '${org.id}', 'INV-BAD-DUE-${ts}', NOW(), NOW() + INTERVAL '30 days', 100, 0, 0, 0, 0, 100, 'INR', 'PENDING', NOW() - INTERVAL '1 day', NOW(), NOW());
      `);
    } catch (e: any) {
      invalidDueDateFailed = e.message.includes('chk_invoice_due_date');
    }
    assertTest(invalidDueDateFailed, 'invoices rejects dueDate < billingPeriodStart via chk_invoice_due_date');

    // 8. Verify Security Privilege Hardening on auth_resolve_device_tenant
    console.log('\n--- 8. Verify auth_resolve_device_tenant Privileges ---');
    const publicGrants: any[] = await ownerClient.$queryRaw`
      SELECT grantee, privilege_type 
      FROM information_schema.routine_privileges 
      WHERE routine_name = 'auth_resolve_device_tenant' AND grantee = 'PUBLIC';
    `;
    assertTest(publicGrants.length === 0, 'auth_resolve_device_tenant has zero PUBLIC execution grants (REVOKED)');

    const appGrant: any[] = await ownerClient.$queryRaw`
      SELECT grantee, privilege_type 
      FROM information_schema.routine_privileges 
      WHERE routine_name = 'auth_resolve_device_tenant' AND grantee = 'gym_app_user';
    `;
    assertTest(appGrant.length > 0, 'auth_resolve_device_tenant explicitly granted to gym_app_user');

    const adminGrant: any[] = await ownerClient.$queryRaw`
      SELECT grantee, privilege_type 
      FROM information_schema.routine_privileges 
      WHERE routine_name = 'auth_resolve_device_tenant' AND grantee = 'gym_admin_user';
    `;
    assertTest(adminGrant.length > 0, 'auth_resolve_device_tenant explicitly granted to gym_admin_user');

    // 9. Verify Target Unique Constraints
    console.log('\n--- 9. Verify Target Unique Constraints Exist in Catalog ---');
    const uqConstraints: any[] = await ownerClient.$queryRaw`
      SELECT constraint_name, table_name 
      FROM information_schema.table_constraints 
      WHERE constraint_name IN (
        'users_id_organizationId_key',
        'member_subscriptions_id_memberId_gymId_key',
        'invoices_id_currency_key',
        'member_invoices_id_gymId_currency_key'
      );
    `;
    assertTest(uqConstraints.length === 4, 'All 4 target composite candidate keys exist in catalog');

  } finally {
    // Teardown
    await ownerClient.trainerAssignment.deleteMany({ where: { gymId: gym.id } });
    await ownerClient.member.deleteMany({ where: { id: member.id } });
    await ownerClient.trainer.deleteMany({ where: { id: { in: [trainer1.id, trainer2.id] } } });
    await ownerClient.branch.deleteMany({ where: { id: branch.id } });
    await ownerClient.gym.deleteMany({ where: { id: gym.id } });
    await ownerClient.organization.deleteMany({ where: { id: org.id } });
    await ownerClient.$disconnect();
  }

  console.log('\n================================================================');
  console.log(`BATCH A VERIFICATION TEST SUMMARY: TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('================================================================');
}

verifyBatchA().catch(console.error);
