import { INestApplication, ValidationPipe } from '@nestjs/common';
import { PrismaClient } from '@gym-erp/database';
import { createHmac, randomBytes } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Deep API Audit: Full AppModule Security, Boundaries, RBAC & Concurrency Stress', () => {
  let app: INestApplication;
  let baseUrl: string;
  let adminClient: PrismaClient;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;
  let origNodeEnv: string | undefined;
  let origProviderKey: string | undefined;

  const ts = Date.now();
  const providerKey = randomBytes(32).toString('hex');
  const observedErrors: Array<{ path: string; status: number; raw: string }> = [];

  let superAdminId: string;
  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let ownerBId: string;
  let branchManagerA1Id: string;
  let frontDeskA1Id: string;
  let trainerUserAId: string;
  let memberUserAId: string;

  let gymAId: string;
  let gymBId: string;
  let branchA1Id: string;
  let branchA2Id: string;
  let branchB1Id: string;

  let memberA1Id: string;
  let planAId: string;
  let planVerAId: string;
  let trainerA1Id: string;
  let deviceA1Id: string;
  let deviceA1Path: string;
  let deviceA1Secret: string;

  async function rawRequest(
    method: string,
    path: string,
    opts?: { headers?: Record<string, string>; body?: string },
  ) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: opts?.headers,
      body: opts?.body,
    });
    const raw = await res.text();
    if (res.status >= 400) {
      observedErrors.push({ path: `${method} ${path}`, status: res.status, raw });
    }
    let json: any = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      json = raw;
    }
    return { status: res.status, body: json, raw };
  }

  function api(
    method: string,
    path: string,
    opts?: { userId?: string; gymId?: string; branchId?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = {};
    if (opts?.userId) headers['x-user-id'] = opts.userId;
    if (opts?.gymId) headers['x-gym-id'] = opts.gymId;
    if (opts?.branchId) headers['x-branch-id'] = opts.branchId;
    if (opts?.body !== undefined) headers['content-type'] = 'application/json';
    return rawRequest(method, path, {
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  }

  beforeAll(async () => {
    origDatabaseUrl = process.env.DATABASE_URL;
    origAdminDatabaseUrl = process.env.ADMIN_DATABASE_URL;
    origDevAuth = process.env.DEV_AUTH;
    origNodeEnv = process.env.NODE_ENV;
    origProviderKey = process.env.PROVIDER_ENCRYPTION_KEY;

    process.env.NODE_ENV = 'test';
    process.env.DEV_AUTH = 'true';
    process.env.DATABASE_URL = STAGING_RUNTIME_URL;
    process.env.ADMIN_DATABASE_URL = STAGING_ADMIN_URL;
    process.env.PROVIDER_ENCRYPTION_KEY = providerKey;

    adminClient = new PrismaClient({ datasourceUrl: STAGING_ADMIN_URL });
    await adminClient.$connect();

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modRef.createNestApplication({ rawBody: true });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    app.setGlobalPrefix('api/v1');
    await app.init();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    // Seed isolated tenants and complete RBAC actor matrix
    const superAdmin = await adminClient.user.create({
      data: {
        email: `deep-sa-${ts}@test.com`,
        name: 'Deep SuperAdmin',
        platformRole: 'SUPER_ADMIN',
        organizationId: null,
      },
    });
    superAdminId = superAdmin.id;

    const [orgA, orgB] = await Promise.all([
      adminClient.organization.create({
        data: { name: 'Deep Org A', slug: `deep-org-a-${ts}`, email: `deep-a-${ts}@test.com` },
      }),
      adminClient.organization.create({
        data: { name: 'Deep Org B', slug: `deep-org-b-${ts}`, email: `deep-b-${ts}@test.com` },
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;

    const [ownerA, ownerB, brMgrA1, fdA1, trUserA, memUserA] = await Promise.all([
      adminClient.user.create({
        data: { organizationId: orgAId, email: `d-own-a-${ts}@test.com`, name: 'Deep Owner A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgBId, email: `d-own-b-${ts}@test.com`, name: 'Deep Owner B' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `d-bmgr-${ts}@test.com`, name: 'Branch Mgr A1' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `d-fd-${ts}@test.com`, name: 'Front Desk A1' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `d-trn-${ts}@test.com`, name: 'Trainer User A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `d-mem-${ts}@test.com`, name: 'Member User A' },
      }),
    ]);
    ownerAId = ownerA.id;
    ownerBId = ownerB.id;
    branchManagerA1Id = brMgrA1.id;
    frontDeskA1Id = fdA1.id;
    trainerUserAId = trUserA.id;
    memberUserAId = memUserA.id;

    const [gymA, gymB] = await Promise.all([
      adminClient.gym.create({
        data: {
          organizationId: orgAId,
          name: 'Deep Gym A',
          slug: `deep-gym-a-${ts}`,
          status: 'ACTIVE',
          gstEnabled: true,
          gstin: '29ABCDE1234F1Z5',
          gstStateCode: '29',
          defaultGstRate: 18,
          defaultSacCode: '999722',
        },
      }),
      adminClient.gym.create({
        data: { organizationId: orgBId, name: 'Deep Gym B', slug: `deep-gym-b-${ts}`, status: 'ACTIVE' },
      }),
    ]);
    gymAId = gymA.id;
    gymBId = gymB.id;

    const [bA1, bA2, bB1] = await Promise.all([
      adminClient.branch.create({ data: { gymId: gymAId, name: 'Deep Branch A1', slug: `dba1-${ts}` } }),
      adminClient.branch.create({ data: { gymId: gymAId, name: 'Deep Branch A2', slug: `dba2-${ts}` } }),
      adminClient.branch.create({ data: { gymId: gymBId, name: 'Deep Branch B1', slug: `dbb1-${ts}` } }),
    ]);
    branchA1Id = bA1.id;
    branchA2Id = bA2.id;
    branchB1Id = bB1.id;

    await adminClient.userGymAccess.createMany({
      data: [
        { userId: ownerAId, gymId: gymAId, role: 'OWNER' },
        { userId: ownerBId, gymId: gymBId, role: 'OWNER' },
        { userId: branchManagerA1Id, gymId: gymAId, branchId: branchA1Id, role: 'MANAGER' },
        { userId: frontDeskA1Id, gymId: gymAId, branchId: branchA1Id, role: 'FRONT_DESK' },
        { userId: trainerUserAId, gymId: gymAId, role: 'TRAINER' },
        { userId: memberUserAId, gymId: gymAId, role: 'MEMBER' },
      ],
    });

    const mA1 = await adminClient.member.create({
      data: {
        gymId: gymAId,
        branchId: branchA1Id,
        userId: memberUserAId,
        memberCode: `DM-A1-${ts}`,
        firstName: 'Siddharth',
        lastName: 'Rao',
      },
    });
    memberA1Id = mA1.id;

    const plan = await adminClient.membershipPlan.create({
      data: { gymId: gymAId, code: `DEEP-P-${ts}`, name: 'Deep Plan' },
    });
    planAId = plan.id;

    const planVer = await adminClient.membershipPlanVersion.create({
      data: {
        planId: planAId,
        version: 1,
        name: 'Deep v1',
        durationDays: 30,
        price: 1000,
        currency: 'INR',
        maxFreezeDays: 10,
      },
    });
    planVerAId = planVer.id;

    const trainer = await adminClient.trainer.create({
      data: {
        gymId: gymAId,
        userId: trainerUserAId,
        trainerCode: `DTR-${ts}`,
        firstName: 'Karan',
        lastName: 'Mehta',
      },
    });
    trainerA1Id = trainer.id;

    const devRes = await api('POST', '/devices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        name: 'Deep Gate 1',
        deviceType: 'BIOMETRIC_GATE',
        identifier: `DGT-${ts}`,
        webhookPath: `dgate-${ts}`,
      },
    });
    expect(devRes.status).toBe(201);
    deviceA1Id = devRes.body.id;
    deviceA1Path = devRes.body.webhookPath;
    deviceA1Secret = devRes.body.webhookSecret;
  });

  afterAll(async () => {
    if (origDatabaseUrl !== undefined) process.env.DATABASE_URL = origDatabaseUrl;
    else delete process.env.DATABASE_URL;
    if (origAdminDatabaseUrl !== undefined) process.env.ADMIN_DATABASE_URL = origAdminDatabaseUrl;
    else delete process.env.ADMIN_DATABASE_URL;
    if (origDevAuth !== undefined) process.env.DEV_AUTH = origDevAuth;
    else delete process.env.DEV_AUTH;
    if (origNodeEnv !== undefined) process.env.NODE_ENV = origNodeEnv;
    else delete process.env.NODE_ENV;
    if (origProviderKey !== undefined) process.env.PROVIDER_ENCRYPTION_KEY = origProviderKey;
    else delete process.env.PROVIDER_ENCRYPTION_KEY;

    if (app) await app.close();

    if (adminClient) {
      const orgIds = [orgAId, orgBId].filter(Boolean);
      const gymIds = [gymAId, gymBId].filter(Boolean);
      const userIds = [
        superAdminId,
        ownerAId,
        ownerBId,
        branchManagerA1Id,
        frontDeskA1Id,
        trainerUserAId,
        memberUserAId,
      ].filter(Boolean);

      await adminClient.$executeRawUnsafe(`ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;`);
      await adminClient.auditLog.deleteMany({
        where: {
          OR: [
            ...(orgIds.length > 0 ? [{ organizationId: { in: orgIds } }] : []),
            ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
          ],
        },
      });
      await adminClient.$executeRawUnsafe(`ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;`);

      if (orgIds.length > 0) {
        await adminClient.paymentTransaction.deleteMany({
          where: { invoices: { organizationId: { in: orgIds } } },
        });
        await adminClient.invoice.deleteMany({ where: { organizationId: { in: orgIds } } });
      }
      if (gymIds.length > 0) {
        await adminClient.providerConnection.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.memberPayment.deleteMany({ where: { invoice: { gymId: { in: gymIds } } } });
        await adminClient.memberInvoice.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.attendanceRecord.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.attendanceDevice.deleteMany({ where: { branch: { gymId: { in: gymIds } } } });
        await adminClient.subscriptionFreeze.deleteMany({
          where: { subscription: { member: { gymId: { in: gymIds } } } },
        });
        await adminClient.memberSubscription.deleteMany({ where: { member: { gymId: { in: gymIds } } } });
        await adminClient.membershipPlanVersion.deleteMany({ where: { plan: { gymId: { in: gymIds } } } });
        await adminClient.membershipPlan.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.trainerAssignment.deleteMany({ where: { trainer: { gymId: { in: gymIds } } } });
        await adminClient.trainer.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.member.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.branch.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.gym.deleteMany({ where: { id: { in: gymIds } } });
      }
      if (userIds.length > 0) {
        await adminClient.user.deleteMany({ where: { id: { in: userIds } } });
      }
      if (orgIds.length > 0) {
        await adminClient.organization.deleteMany({ where: { id: { in: orgIds } } });
      }
      await adminClient.$disconnect();
    }
  });

  it('Auth & TenantGuard: blocks spoofed x-branch-id, branch-scoped escalation, and invalid payloads without 500s', async () => {
    // 1. OWNER spoofing cross-gym x-branch-id blocked cleanly by TenantGuard (403)
    const spoofedBranch = await api('GET', '/members', {
      userId: ownerAId,
      gymId: gymAId,
      branchId: branchB1Id,
    });
    expect(spoofedBranch.status).toBe(403);

    // 2. Branch-scoped MANAGER (assigned to branchA1 only) blocked from gym-wide mutations & branchA2
    const brMgrCreateBranch = await api('POST', '/branches', {
      userId: branchManagerA1Id,
      gymId: gymAId,
      body: { name: 'Rogue Branch', slug: `rogue-${ts}` },
    });
    expect(brMgrCreateBranch.status).toBe(403);

    const brMgrReadForeignBranch = await api('GET', `/branches/${branchA2Id}`, {
      userId: branchManagerA1Id,
      gymId: gymAId,
    });
    expect(brMgrReadForeignBranch.status).toBe(403);

    const brMgrEditGym = await api('PATCH', `/gyms/${gymAId}`, {
      userId: branchManagerA1Id,
      gymId: gymAId,
      body: { name: 'Hijacked Gym' },
    });
    expect(brMgrEditGym.status).toBe(403);

    const brMgrAuditLogs = await api('GET', '/audit-logs', {
      userId: branchManagerA1Id,
      gymId: gymAId,
    });
    expect(brMgrAuditLogs.status).toBe(403);

    const brMgrCreatePlan = await api('POST', '/plans', {
      userId: branchManagerA1Id,
      gymId: gymAId,
      body: { code: 'ROGUE', name: 'Rogue' },
    });
    expect(brMgrCreatePlan.status).toBe(403);

    const brMgrCreateTrainer = await api('POST', '/trainers', {
      userId: branchManagerA1Id,
      gymId: gymAId,
      body: { trainerCode: 'ROGUE', firstName: 'R', lastName: 'T' },
    });
    expect(brMgrCreateTrainer.status).toBe(403);

    // Branch-scoped MANAGER CAN list branches scoped ONLY to branchA1
    const brMgrBranches = await api('GET', '/branches', {
      userId: branchManagerA1Id,
      gymId: gymAId,
    });
    expect(brMgrBranches.status).toBe(200);
    expect(brMgrBranches.body.map((b: any) => b.id)).toEqual([branchA1Id]);

    // 3. Malformed JSON syntax returns 400 Bad Request, never 500
    const badJson = await rawRequest('POST', '/members', {
      headers: {
        'x-user-id': ownerAId,
        'x-gym-id': gymAId,
        'content-type': 'application/json',
      },
      body: '{"broken": ',
    });
    expect(badJson.status).toBe(400);

    // 4. Invalid pagination & enum query strings rejected (400) across list endpoints
    const badQueries = [
      '/members?limit=-1',
      '/members?limit=500',
      '/members?offset=-5',
      '/plans?isActive=maybe',
      '/subscriptions?status=INVALID_ENUM',
      '/attendance?openOnly=notbool',
      '/member-invoices?status=FAKE',
      '/providers?providerType=AWS',
      '/audit-logs?limit=0',
    ];
    for (const q of badQueries) {
      const res = await api('GET', q, { userId: ownerAId, gymId: gymAId });
      expect(res.status).toBe(400);
    }

    // 5. SQL injection string in parameterized search is harmless (200 empty array)
    const sqli = await api(
      'GET',
      `/members?search=${encodeURIComponent(`' OR 1=1; DROP TABLE members; --`)}`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(sqli.status).toBe(200);
    expect(sqli.body.items).toHaveLength(0);

    // 6. Nonexistent resource IDs cleanly return 404 across endpoints
    const notFoundIds = [
      `/branches/nonexistent_${ts}`,
      `/members/nonexistent_${ts}`,
      `/plans/nonexistent_${ts}`,
      `/subscriptions/nonexistent_${ts}`,
      `/trainers/nonexistent_${ts}`,
      `/trainer-assignments/nonexistent_${ts}`,
      `/devices/nonexistent_${ts}`,
      `/attendance/nonexistent_${ts}`,
      `/member-invoices/nonexistent_${ts}`,
      `/member-payments/nonexistent_${ts}`,
      `/providers/nonexistent_${ts}`,
    ];
    for (const nf of notFoundIds) {
      const res = await api('GET', nf, { userId: ownerAId, gymId: gymAId });
      expect(res.status).toBe(404);
    }
  });

  it('Billing Financial Edge Cases: half-paisa GST rounding, 100% discount, and PARTIALLY_PAID->PAID total reduction', async () => {
    // 1. Odd subtotal (999.99) with 5% GST -> equal split half-paisa rounding obeys DB reconciliation
    const oddGst = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 999.99,
        discountAmount: 0,
        isGst: true,
        gstRate: 5,
        dueDate: '2026-12-20T00:00:00.000Z',
      },
    });
    expect(oddGst.status).toBe(201);
    expect(oddGst.body.cgstAmount).toBe(oddGst.body.sgstAmount);
    expect(
      (
        Number(oddGst.body.cgstAmount) +
        Number(oddGst.body.sgstAmount) +
        Number(oddGst.body.igstAmount)
      ).toFixed(2),
    ).toBe(oddGst.body.taxAmount);

    // 2. Zero taxable balance (subtotal 500, discountAmount 500, isGst true) -> taxAmount = 0.00, total = 0.00
    const zeroTaxable = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 500,
        discountAmount: 500,
        isGst: true,
        dueDate: '2026-12-20T00:00:00.000Z',
      },
    });
    expect(zeroTaxable.status).toBe(201);
    expect(zeroTaxable.body.totalAmount).toBe('0.00');
    expect(zeroTaxable.body.taxAmount).toBe('0.00');

    // 3. PARTIALLY_PAID invoice discounted down to exact already-paid amount transitions atomically to PAID!
    const partInv = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 1000,
        isGst: false,
        dueDate: '2026-12-20T00:00:00.000Z',
      },
    });
    expect(partInv.status).toBe(201);

    const payPart = await api('POST', '/member-payments', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberInvoiceId: partInv.body.id, amount: 400 },
    });
    expect(payPart.status).toBe(201);
    expect(payPart.body.invoice.status).toBe('PARTIALLY_PAID');

    const settleByDiscount = await api('PATCH', `/member-invoices/${partInv.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { discountAmount: 600 },
    });
    expect(settleByDiscount.status).toBe(200);
    expect(settleByDiscount.body.totalAmount).toBe('400.00');
    expect(settleByDiscount.body.status).toBe('PAID');
    expect(settleByDiscount.body.paidAt).not.toBeNull();

    // 4. Reject invalid >2 decimals, discount > subtotal, non-zero gstRate with isGst: false
    const badDecimal = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, subtotal: 10.123, isGst: false, dueDate: '2026-12-20T00:00:00.000Z' },
    });
    expect(badDecimal.status).toBe(400);

    const badDiscount = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 100,
        discountAmount: 150,
        isGst: false,
        dueDate: '2026-12-20T00:00:00.000Z',
      },
    });
    expect(badDiscount.status).toBe(400);

    const badRateNonGst = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 100,
        isGst: false,
        gstRate: 18,
        dueDate: '2026-12-20T00:00:00.000Z',
      },
    });
    expect(badRateNonGst.status).toBe(400);
  });

  it('Full RBAC Matrix Sweep: blocks privilege escalation across all operational, billing, admin, and provider routes', async () => {
    const memberForbiddenCalls: Array<[string, string, unknown?]> = [
      ['POST', '/organizations', { name: 'X', slug: 'x', email: 'x@test.com' }],
      ['GET', '/users'],
      ['GET', '/gym-access'],
      ['GET', '/audit-logs'],
      ['GET', '/members'],
      ['POST', '/plans', { code: 'X', name: 'X' }],
      ['GET', '/subscriptions'],
      ['GET', '/trainer-assignments'],
      ['GET', '/devices'],
      ['GET', '/attendance'],
      ['GET', '/member-invoices'],
      ['GET', '/member-payments'],
      ['GET', '/saas-billing/invoices'],
      ['GET', '/providers'],
    ];

    for (const [m, p, b] of memberForbiddenCalls) {
      const res = await api(m, p, { userId: memberUserAId, gymId: gymAId, body: b });
      expect(res.status).toBe(403);
    }

    const trainerForbiddenCalls: Array<[string, string, unknown?]> = [
      ['POST', '/members', { memberCode: 'X', firstName: 'X', lastName: 'Y' }],
      ['POST', '/plans', { code: 'X', name: 'X' }],
      ['POST', '/devices', { branchId: branchA1Id, name: 'D', deviceType: 'QR', identifier: 'X' }],
      ['POST', '/member-invoices', { memberId: memberA1Id, subtotal: 100, dueDate: '2026-12-01T00:00:00.000Z' }],
      ['GET', '/providers'],
    ];
    for (const [m, p, b] of trainerForbiddenCalls) {
      const res = await api(m, p, { userId: trainerUserAId, gymId: gymAId, body: b });
      expect(res.status).toBe(403);
    }

    const fdForbiddenCalls: Array<[string, string, unknown?]> = [
      ['POST', '/users', { email: `x-${ts}@test.com`, name: 'X' }],
      ['DELETE', `/members/${memberA1Id}`],
      ['POST', '/devices', { branchId: branchA1Id, name: 'D', deviceType: 'QR', identifier: 'X' }],
      ['GET', '/providers'],
      ['GET', '/saas-billing/invoices'],
    ];
    for (const [m, p, b] of fdForbiddenCalls) {
      const res = await api(m, p, { userId: frontDeskA1Id, gymId: gymAId, body: b });
      expect(res.status).toBe(403);
    }
  });

  it('High-Concurrency Stampede: plan versions, invoice numbers, payments, check-ins, assignments & signed webhooks without deadlocks', async () => {
    // 1. 10 concurrent plan versions
    const verPromises = Array.from({ length: 10 }).map((_, idx) =>
      api('POST', `/plans/${planAId}/versions`, {
        userId: ownerAId,
        gymId: gymAId,
        body: { name: `Concurrent v${idx}`, durationDays: 30, price: 1000 + idx, currency: 'INR' },
      }),
    );
    const verRes = await Promise.all(verPromises);
    expect(verRes.every((r) => r.status === 201)).toBe(true);
    expect(new Set(verRes.map((r) => r.body.version)).size).toBe(10);

    // 2. 12 concurrent member invoices
    const invRes = await Promise.all(
      Array.from({ length: 12 }).map((_, idx) =>
        api('POST', '/member-invoices', {
          userId: ownerAId,
          gymId: gymAId,
          body: {
            memberId: memberA1Id,
            subtotal: 100 + idx,
            isGst: false,
            dueDate: '2026-12-20T00:00:00.000Z',
          },
        }),
      ),
    );
    expect(invRes.every((r) => r.status === 201)).toBe(true);
    expect(new Set(invRes.map((r) => r.body.invoiceNumber)).size).toBe(12);

    // 3. 10 concurrent payments of 100 on 500 invoice -> exact 5x 201, 5x 422, zero deadlocks
    const targetInv = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, subtotal: 500, isGst: false, dueDate: '2026-12-20T00:00:00.000Z' },
    });
    const concPays = await Promise.all(
      Array.from({ length: 10 }).map((_, idx) =>
        api('POST', '/member-payments', {
          userId: ownerAId,
          gymId: gymAId,
          body: {
            memberInvoiceId: targetInv.body.id,
            amount: 100,
            gateway: 'STRIPE',
            gatewayRef: `DEEP-CONC-${ts}-${idx}`,
          },
        }),
      ),
    );
    expect(concPays.filter((r) => r.status === 201)).toHaveLength(5);
    expect(concPays.filter((r) => r.status === 422)).toHaveLength(5);

    const settledInv = await api('GET', `/member-invoices/${targetInv.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(settledInv.body.status).toBe('PAID');

    // 4. 8 concurrent check-ins for 1 member -> exact 1x 201, 7x 409
    const concCheckIns = await Promise.all(
      Array.from({ length: 8 }).map(() =>
        api('POST', '/attendance/check-in', {
          userId: frontDeskA1Id,
          gymId: gymAId,
          body: { memberId: memberA1Id, branchId: branchA1Id },
        }),
      ),
    );
    expect(concCheckIns.filter((r) => r.status === 201)).toHaveLength(1);
    expect(concCheckIns.filter((r) => r.status === 409)).toHaveLength(7);

    await api('POST', '/attendance/check-out', {
      userId: frontDeskA1Id,
      gymId: gymAId,
      body: { memberId: memberA1Id },
    });

    // 5. 8 concurrent duplicate signed webhooks -> exact 1x 200, 7x 409 Replay detected
    const whBody = JSON.stringify({
      action: 'CHECK_IN',
      memberId: memberA1Id,
      method: 'BIOMETRIC',
    });
    const whTs = Math.floor(Date.now() / 1000).toString();
    const whSig = createHmac('sha256', deviceA1Secret).update(`${whTs}.${whBody}`).digest('hex');

    const concWh = await Promise.all(
      Array.from({ length: 8 }).map(() =>
        rawRequest('POST', `/webhooks/attendance/${deviceA1Path}`, {
          headers: {
            'content-type': 'application/json',
            'x-webhook-timestamp': whTs,
            'x-webhook-signature': whSig,
          },
          body: whBody,
        }),
      ),
    );
    expect(concWh.filter((r) => r.status === 200)).toHaveLength(1);
    expect(concWh.filter((r) => r.status === 409)).toHaveLength(7);

    // 6. 8 concurrent trainer assignments -> exact 1x 201, 7x 409
    const concAssign = await Promise.all(
      Array.from({ length: 8 }).map(() =>
        api('POST', '/trainer-assignments', {
          userId: ownerAId,
          gymId: gymAId,
          body: { trainerId: trainerA1Id, memberId: memberA1Id },
        }),
      ),
    );
    expect(concAssign.filter((r) => r.status === 201)).toHaveLength(1);
    expect(concAssign.filter((r) => r.status === 409)).toHaveLength(7);

    // 7. Error Leakage Audit across EVERY failed response collected during the entire test suite
    expect(observedErrors.length).toBeGreaterThan(20);
    for (const err of observedErrors) {
      expect(err.status).toBeLessThan(500);
      expect(err.raw).not.toMatch(/PostgresError|SELECT |INSERT |UPDATE |DELETE |webhookSecret|encryptedConfig|PROVIDER_ENCRYPTION_KEY/i);
      expect(err.raw).not.toContain(deviceA1Secret);
      expect(err.raw).not.toContain(providerKey);
    }
  });
});

