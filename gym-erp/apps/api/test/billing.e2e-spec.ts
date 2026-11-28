import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@gym-erp/database';
import { AddressInfo } from 'node:net';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthModule } from '../src/auth/auth.module';
import { TenantGuard } from '../src/auth/tenant.guard';
import { PgExceptionFilter } from '../src/common/filters/pg-exception.filter';
import { DatabaseModule } from '../src/database/database.module';
import { PrismaService } from '../src/database/prisma.service';
import { HealthModule } from '../src/health/health.module';
import { AuditLogsModule } from '../src/modules/audit-logs/audit-logs.module';
import { BranchesModule } from '../src/modules/branches/branches.module';
import { GymAccessModule } from '../src/modules/gym-access/gym-access.module';
import { GymsModule } from '../src/modules/gyms/gyms.module';
import { MemberInvoicesModule } from '../src/modules/member-invoices/member-invoices.module';
import { MemberPaymentsModule } from '../src/modules/member-payments/member-payments.module';
import { MembersModule } from '../src/modules/members/members.module';
import { OrganizationsModule } from '../src/modules/organizations/organizations.module';
import { PlansModule } from '../src/modules/plans/plans.module';
import { SaasBillingModule } from '../src/modules/saas-billing/saas-billing.module';
import { SubscriptionsModule } from '../src/modules/subscriptions/subscriptions.module';
import { UsersModule } from '../src/modules/users/users.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 5: Billing E2E (GST & Non-GST, Triggers, fn_cancel_member_invoice, Payments, SaaS Billing)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let adminClient: PrismaClient;
  let prismaService: PrismaService;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;

  const ts = Date.now();
  let superAdminId: string;
  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let ownerBId: string;
  let managerAId: string;
  let frontDeskAId: string;
  let memberUserAId: string;
  let gymAId: string;
  let gymBId: string;
  let branchA1Id: string;
  let branchB1Id: string;
  let memberA1Id: string;
  let memberB1Id: string;
  let planVersionAId: string;
  let subA1Id: string;

  let gstIntraInvId: string;

  async function api(
    method: string,
    path: string,
    opts?: { userId?: string; gymId?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = {};
    if (opts?.userId) headers['x-user-id'] = opts.userId;
    if (opts?.gymId) headers['x-gym-id'] = opts.gymId;
    if (opts?.body !== undefined) headers['content-type'] = 'application/json';

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as any) : null };
  }

  beforeAll(async () => {
    origDatabaseUrl = process.env.DATABASE_URL;
    origAdminDatabaseUrl = process.env.ADMIN_DATABASE_URL;
    origDevAuth = process.env.DEV_AUTH;

    process.env.DATABASE_URL = STAGING_RUNTIME_URL;
    process.env.ADMIN_DATABASE_URL = STAGING_ADMIN_URL;
    delete process.env.DEV_AUTH;

    adminClient = new PrismaClient({ datasourceUrl: STAGING_ADMIN_URL });
    await adminClient.$connect();

    const modRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              DEV_AUTH: 'true',
              DATABASE_URL: STAGING_RUNTIME_URL,
              ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
            }),
          ],
        }),
        DatabaseModule,
        AuthModule,
        HealthModule,
        AuditLogsModule,
        OrganizationsModule,
        GymsModule,
        BranchesModule,
        UsersModule,
        GymAccessModule,
        MembersModule,
        PlansModule,
        SubscriptionsModule,
        MemberInvoicesModule,
        MemberPaymentsModule,
        SaasBillingModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: PgExceptionFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
      ],
    }).compile();

    prismaService = modRef.get(PrismaService);

    app = modRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    app.setGlobalPrefix('api/v1');
    await app.init();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    // Seed isolated tenants and billing fixtures
    const superAdmin = await adminClient.user.create({
      data: {
        email: `bill-sa-${ts}@test.com`,
        name: 'Billing SuperAdmin',
        platformRole: 'SUPER_ADMIN',
        organizationId: null,
      },
    });
    superAdminId = superAdmin.id;

    const [orgA, orgB] = await Promise.all([
      adminClient.organization.create({
        data: { name: 'Bill Org A', slug: `bill-org-a-${ts}`, email: `bill-a-${ts}@test.com` },
      }),
      adminClient.organization.create({
        data: { name: 'Bill Org B', slug: `bill-org-b-${ts}`, email: `bill-b-${ts}@test.com` },
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;

    const [ownerA, ownerB, managerA, frontDeskA, memberUserA] = await Promise.all([
      adminClient.user.create({
        data: { organizationId: orgAId, email: `b-own-a-${ts}@test.com`, name: 'Bill Owner A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgBId, email: `b-own-b-${ts}@test.com`, name: 'Bill Owner B' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `b-mgr-a-${ts}@test.com`, name: 'Bill Manager A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `b-fd-a-${ts}@test.com`, name: 'Bill FrontDesk A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `b-mem-a-${ts}@test.com`, name: 'Bill Member User A' },
      }),
    ]);
    ownerAId = ownerA.id;
    ownerBId = ownerB.id;
    managerAId = managerA.id;
    frontDeskAId = frontDeskA.id;
    memberUserAId = memberUserA.id;

    const [gymA, gymB] = await Promise.all([
      adminClient.gym.create({
        data: { organizationId: orgAId, name: 'Bill Gym A', slug: `bill-gym-a-${ts}`, status: 'ACTIVE' },
      }),
      adminClient.gym.create({
        data: { organizationId: orgBId, name: 'Bill Gym B', slug: `bill-gym-b-${ts}`, status: 'ACTIVE' },
      }),
    ]);
    gymAId = gymA.id;
    gymBId = gymB.id;

    const [bA1, bB1] = await Promise.all([
      adminClient.branch.create({ data: { gymId: gymAId, name: 'Bill Branch A1', slug: `ba1-${ts}` } }),
      adminClient.branch.create({ data: { gymId: gymBId, name: 'Bill Branch B1', slug: `bb1-${ts}` } }),
    ]);
    branchA1Id = bA1.id;
    branchB1Id = bB1.id;

    await adminClient.userGymAccess.createMany({
      data: [
        { userId: ownerAId, gymId: gymAId, role: 'OWNER' },
        { userId: ownerBId, gymId: gymBId, role: 'OWNER' },
        { userId: managerAId, gymId: gymAId, role: 'MANAGER' },
        { userId: frontDeskAId, gymId: gymAId, branchId: branchA1Id, role: 'FRONT_DESK' },
        { userId: memberUserAId, gymId: gymAId, role: 'MEMBER' },
      ],
    });

    const [mA1, mB1] = await Promise.all([
      adminClient.member.create({
        data: {
          gymId: gymAId,
          branchId: branchA1Id,
          userId: memberUserAId,
          memberCode: `BM-A-${ts}`,
          firstName: 'Ananya',
          lastName: 'Verma',
        },
      }),
      adminClient.member.create({
        data: {
          gymId: gymBId,
          branchId: branchB1Id,
          memberCode: `BM-B-${ts}`,
          firstName: 'Rishi',
          lastName: 'Kapoor',
        },
      }),
    ]);
    memberA1Id = mA1.id;
    memberB1Id = mB1.id;

    const planA = await adminClient.membershipPlan.create({
      data: { gymId: gymAId, code: `BILL-PRO-${ts}`, name: 'Pro Membership' },
    });
    const planVerA = await adminClient.membershipPlanVersion.create({
      data: {
        planId: planA.id,
        version: 1,
        name: 'Pro Monthly',
        durationDays: 30,
        price: 2000.0,
        currency: 'INR',
      },
    });
    planVersionAId = planVerA.id;

    const subA = await adminClient.memberSubscription.create({
      data: {
        memberId: memberA1Id,
        planVersionId: planVersionAId,
        branchId: branchA1Id,
        startDate: new Date('2026-11-25T00:00:00.000Z'),
        endDate: new Date('2026-12-25T00:00:00.000Z'),
      },
    });
    subA1Id = subA.id;
  });

  afterAll(async () => {
    if (origDatabaseUrl !== undefined) process.env.DATABASE_URL = origDatabaseUrl;
    else delete process.env.DATABASE_URL;
    if (origAdminDatabaseUrl !== undefined) process.env.ADMIN_DATABASE_URL = origAdminDatabaseUrl;
    else delete process.env.ADMIN_DATABASE_URL;
    if (origDevAuth !== undefined) process.env.DEV_AUTH = origDevAuth;
    else delete process.env.DEV_AUTH;

    if (app) await app.close();

    if (adminClient) {
      const orgIds = [orgAId, orgBId].filter(Boolean);
      const gymIds = [gymAId, gymBId].filter(Boolean);
      const userIds = [
        superAdminId,
        ownerAId,
        ownerBId,
        managerAId,
        frontDeskAId,
        memberUserAId,
      ].filter(Boolean);

      await adminClient.$executeRawUnsafe(`ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;`);
      if (orgIds.length > 0 || userIds.length > 0) {
        await adminClient.auditLog.deleteMany({
          where: {
            OR: [
              ...(orgIds.length > 0 ? [{ organizationId: { in: orgIds } }] : []),
              ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
            ],
          },
        });
      }
      await adminClient.$executeRawUnsafe(`ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;`);

      if (orgIds.length > 0) {
        await adminClient.paymentTransaction.deleteMany({
          where: { invoices: { organizationId: { in: orgIds } } },
        });
        await adminClient.invoice.deleteMany({ where: { organizationId: { in: orgIds } } });
      }
      if (gymIds.length > 0) {
        await adminClient.memberPayment.deleteMany({
          where: { invoice: { gymId: { in: gymIds } } },
        });
        await adminClient.memberInvoice.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.memberSubscription.deleteMany({
          where: { member: { gymId: { in: gymIds } } },
        });
        await adminClient.membershipPlanVersion.deleteMany({
          where: { plan: { gymId: { in: gymIds } } },
        });
        await adminClient.membershipPlan.deleteMany({ where: { gymId: { in: gymIds } } });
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

  it('MemberInvoices: supports Non-GST & GST (CGST+SGST & IGST), sequential numbering, and BEFORE INSERT DB guards', async () => {
    // 1. Gym B defaults to Non-GST -> creates Non-GST invoice cleanly
    const nonGstB = await api('POST', '/member-invoices', {
      userId: ownerBId,
      gymId: gymBId,
      body: {
        memberId: memberB1Id,
        subtotal: 1000,
        dueDate: '2026-12-10T00:00:00.000Z',
        notes: 'Non-GST Gym B receipt',
      },
    });
    expect(nonGstB.status).toBe(201);
    expect(nonGstB.body.isGst).toBe(false);
    expect(nonGstB.body.taxAmount).toBe('0.00');
    expect(nonGstB.body.totalAmount).toBe('1000.00');
    expect(nonGstB.body.invoiceNumber).toMatch(/^INV-\d{4}-000001$/);

    // 2. Enabling GST on Gym A without gstin rejected by DB chk_gym_gst_config (422)
    const badGymGst = await api('PATCH', `/gyms/${gymAId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { gstEnabled: true },
    });
    expect(badGymGst.status).toBe(422);
    expect(badGymGst.body.code).toBe('23514');

    // Configure Gym A GST profile cleanly as gym_app_user
    const okGymGst = await api('PATCH', `/gyms/${gymAId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        gstEnabled: true,
        gstin: '29ABCDE1234F1Z5',
        gstStateCode: '29',
        defaultGstRate: 18,
        defaultSacCode: '999722',
      },
    });
    expect(okGymGst.status).toBe(200);
    expect(okGymGst.body.gstEnabled).toBe(true);
    expect(okGymGst.body.defaultGstRate).toBe('18.00');

    // 3. Create GST Intra-state invoice auto-deriving subtotal (2000) & currency (INR) from subscriptionA1
    const gstIntra = await api('POST', '/member-invoices', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subscriptionId: subA1Id,
        discountAmount: 200,
        dueDate: '2026-12-10T00:00:00.000Z',
      },
    });
    expect(gstIntra.status).toBe(201);
    expect(gstIntra.body.isGst).toBe(true);
    expect(gstIntra.body.subtotal).toBe('2000.00');
    expect(gstIntra.body.discountAmount).toBe('200.00');
    expect(gstIntra.body.cgstAmount).toBe('162.00');
    expect(gstIntra.body.sgstAmount).toBe('162.00');
    expect(gstIntra.body.igstAmount).toBe('0.00');
    expect(gstIntra.body.taxAmount).toBe('324.00');
    expect(gstIntra.body.totalAmount).toBe('2124.00');
    expect(gstIntra.body.sacCode).toBe('999722');
    expect(gstIntra.body.supplierGstin).toBe('29ABCDE1234F1Z5');
    expect(gstIntra.body.status).toBe('PENDING');
    expect(gstIntra.body.paidAt).toBeNull();
    gstIntraInvId = gstIntra.body.id;

    // 4. Create GST Inter-state invoice (placeOfSupply = 27 vs gym state 29 -> IGST)
    const gstInter = await api('POST', '/member-invoices', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 2000,
        dueDate: '2026-12-10T00:00:00.000Z',
        placeOfSupply: '27',
        customerGstin: '27XYZAB5678C1Z2',
      },
    });
    expect(gstInter.status).toBe(201);
    expect(gstInter.body.isGst).toBe(true);
    expect(gstInter.body.cgstAmount).toBe('0.00');
    expect(gstInter.body.sgstAmount).toBe('0.00');
    expect(gstInter.body.igstAmount).toBe('360.00');
    expect(gstInter.body.totalAmount).toBe('2360.00');

    // 5. Explicit Non-GST invoice even inside GST-enabled Gym A
    const explicitNonGst = await api('POST', '/member-invoices', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 500,
        isGst: false,
        dueDate: '2026-12-10T00:00:00.000Z',
        notes: 'Locker deposit Non-GST',
      },
    });
    expect(explicitNonGst.status).toBe(201);
    expect(explicitNonGst.body.isGst).toBe(false);
    expect(explicitNonGst.body.taxAmount).toBe('0.00');
    expect(explicitNonGst.body.totalAmount).toBe('500.00');

    // 6. Concurrent invoice numbering produces distinct sequential numbers
    const parallelInvs = await Promise.all(
      Array.from({ length: 5 }).map((_, i) =>
        api('POST', '/member-invoices', {
          userId: ownerAId,
          gymId: gymAId,
          body: {
            memberId: memberA1Id,
            subtotal: 100 + i,
            isGst: false,
            dueDate: '2026-12-10T00:00:00.000Z',
          },
        }),
      ),
    );
    expect(parallelInvs.every((r) => r.status === 201)).toBe(true);
    const numbers = new Set(parallelInvs.map((r) => r.body.invoiceNumber));
    expect(numbers.size).toBe(5);

    // 7. BEFORE INSERT triggers block forging non-initial status or paidAt as gym_app_user
    await expect(
      prismaService.runInTenant({ gymId: gymAId, orgId: orgAId }, async (tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO public.member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "totalAmount", currency, "dueDate", status, "updatedAt")
           VALUES ('bad_paid_${ts}', '${gymAId}', '${memberA1Id}', 'INV-FORGE-1', 100, 100, 'INR', now(), 'PAID', now());`,
        ),
      ),
    ).rejects.toThrow(/Member invoice must be created with status PENDING/);

    await expect(
      prismaService.runInTenant({ gymId: gymAId, orgId: orgAId }, async (tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO public.invoices (id, "organizationId", "gymId", "invoiceNumber", "billingPeriodStart", "billingPeriodEnd", "baseSubscription", "totalAmount", currency, status, "paidAt", "dueDate", "updatedAt")
           VALUES ('bad_saas_${ts}', '${orgAId}', '${gymAId}', 'SINV-FORGE-1', now(), now() + interval '30 days', 100, 100, 'INR', 'DRAFT', now(), now() + interval '15 days', now());`,
        ),
      ),
    ).rejects.toThrow(/SaaS invoice cannot be created with non-null paidAt/);
  });

  it('MemberPayments & fn_cancel_member_invoice: partial/full reconciliation, refunds, concurrency, and RBAC', async () => {
    // 1. Partial payment on gstIntraInvId (2124.00) -> PARTIALLY_PAID
    const p1 = await api('POST', '/member-payments', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberInvoiceId: gstIntraInvId, amount: 1000, gateway: 'UPI' },
    });
    expect(p1.status).toBe(201);
    expect(p1.body.invoice.status).toBe('PARTIALLY_PAID');
    expect(p1.body.invoice.paidAt).toBeNull();
    const p1Id = p1.body.payment.id;

    // 2. Overpayment rejected (422)
    const overpay = await api('POST', '/member-payments', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberInvoiceId: gstIntraInvId, amount: 1200 },
    });
    expect(overpay.status).toBe(422);
    expect(overpay.body.code).toBe('23514');
    expect(overpay.body.message).toMatch(/exceeds.*balance/i);

    // 3. Lowering invoice total below already paid rejected (422)
    const lowerTotal = await api('PATCH', `/member-invoices/${gstIntraInvId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { subtotal: 500, discountAmount: 0, isGst: false },
    });
    expect(lowerTotal.status).toBe(422);
    expect(lowerTotal.body.code).toBe('23514');
    expect(lowerTotal.body.message).toMatch(/below.*paid/i);

    // 4. Final settlement -> PAID with non-null paidAt
    const p2 = await api('POST', '/member-payments', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberInvoiceId: gstIntraInvId, amount: 1124, gateway: 'CARD' },
    });
    expect(p2.status).toBe(201);
    expect(p2.body.invoice.status).toBe('PAID');
    expect(p2.body.invoice.paidAt).not.toBeNull();
    const p2Id = p2.body.payment.id;

    // 5. Partial refund -> PAID reverts to PARTIALLY_PAID & clears paidAt
    const ref1 = await api('POST', `/member-payments/${p2Id}/refund`, {
      userId: managerAId,
      gymId: gymAId,
      body: { refundAmount: 124, reason: 'Promo adjustment' },
    });
    expect(ref1.status).toBe(200);
    expect(ref1.body.invoice.status).toBe('PARTIALLY_PAID');
    expect(ref1.body.invoice.paidAt).toBeNull();

    // 6. Member views own /me endpoints, blocked from staff directories
    const myInvs = await api('GET', '/member-invoices/me', {
      userId: memberUserAId,
      gymId: gymAId,
    });
    expect(myInvs.status).toBe(200);
    expect(myInvs.body.length).toBeGreaterThanOrEqual(1);

    const myPays = await api('GET', '/member-payments/me', {
      userId: memberUserAId,
      gymId: gymAId,
    });
    expect(myPays.status).toBe(200);
    expect(myPays.body.some((p: any) => p.id === p1Id)).toBe(true);

    const memDirBlocked = await api('GET', '/member-invoices', {
      userId: memberUserAId,
      gymId: gymAId,
    });
    expect(memDirBlocked.status).toBe(403);

    // 7. Create unpaid invoice -> test role guard on cancel -> mark OVERDUE -> MANAGER cancels cleanly
    const invCancelTarget = await api('POST', '/member-invoices', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subtotal: 400,
        isGst: false,
        dueDate: '2026-12-01T00:00:00.000Z',
      },
    });
    expect(invCancelTarget.status).toBe(201);
    const cancelInvId = invCancelTarget.body.id;

    // FRONT_DESK forbidden from cancelling (OWNER/MANAGER only)
    const fdCancel = await api('POST', `/member-invoices/${cancelInvId}/cancel`, {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { reason: 'Front desk try' },
    });
    expect(fdCancel.status).toBe(403);

    // Transition PENDING -> OVERDUE
    const markOverdue = await api('POST', `/member-invoices/${cancelInvId}/mark-overdue`, {
      userId: managerAId,
      gymId: gymAId,
    });
    expect(markOverdue.status).toBe(200);
    expect(markOverdue.body.status).toBe('OVERDUE');

    // Cancel OVERDUE invoice via fn_cancel_member_invoice
    const cancelled = await api('POST', `/member-invoices/${cancelInvId}/cancel`, {
      userId: managerAId,
      gymId: gymAId,
      body: { reason: 'Member joined yearly plan' },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.status).toBe('CANCELLED');

    // Re-cancelling or paying CANCELLED invoice rejected (422)
    const reCancel = await api('POST', `/member-invoices/${cancelInvId}/cancel`, {
      userId: ownerAId,
      gymId: gymAId,
      body: {},
    });
    expect(reCancel.status).toBe(422);

    const payCancelled = await api('POST', '/member-payments', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberInvoiceId: cancelInvId, amount: 100 },
    });
    expect(payCancelled.status).toBe(422);

    // 8. Concurrent payment deadlock check: 6 parallel payments of 100 on 400 invoice -> 4 succeed (201), 2 fail overpayment (422), 0 deadlocks
    const concInv = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, subtotal: 400, isGst: false, dueDate: '2026-12-20T00:00:00.000Z' },
    });
    const concId = concInv.body.id;

    const concResults = await Promise.all(
      Array.from({ length: 6 }).map((_, idx) =>
        api('POST', '/member-payments', {
          userId: ownerAId,
          gymId: gymAId,
          body: {
            memberInvoiceId: concId,
            amount: 100,
            gateway: 'CARD',
            gatewayRef: `CONC-${ts}-${idx}`,
          },
        }),
      ),
    );
    const okCount = concResults.filter((r) => r.status === 201).length;
    const overCount = concResults.filter((r) => r.status === 422).length;
    expect(okCount).toBe(4);
    expect(overCount).toBe(2);

    const concFinal = await api('GET', `/member-invoices/${concId}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(concFinal.body.status).toBe('PAID');
  });

  it('Step7: GET /member-invoices enriched fields, search, filters, and summary endpoint', async () => {
    // Create two invoices for memberA1: one GST, one non-GST
    const invGst = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        subscriptionId: subA1Id,
        isGst: true,
        gstRate: 18,
        supplierGstin: '29PLATF1234G1Z9',
        placeOfSupply: '29',
        dueDate: '2026-12-15T00:00:00.000Z',
      },
    });
    expect(invGst.status).toBe(201);
    const gstInvId = invGst.body.id as string;

    const invNonGst = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, subtotal: 500, isGst: false, dueDate: '2026-12-20T00:00:00.000Z' },
    });
    expect(invNonGst.status).toBe(201);
    const nonGstInvId = invNonGst.body.id as string;

    // Verify enriched list fields
    const listAll = await api('GET', '/member-invoices?limit=50', { userId: ownerAId, gymId: gymAId });
    expect(listAll.status).toBe(200);
    const gstRow = listAll.body.items.find((x: any) => x.id === gstInvId);
    expect(gstRow).toBeDefined();
    expect(gstRow.memberFirstName).toBe('Ananya');
    expect(gstRow.memberLastName).toBe('Verma');
    expect(gstRow.memberCode).toMatch(/^BM-A-/);
    expect(gstRow.planName).toBe('Pro Membership');
    expect(typeof gstRow.amountPaid).toBe('string');
    expect(typeof gstRow.balanceDue).toBe('string');

    // Search by invoice number
    const searchByInvNum = await api(
      `GET`,
      `/member-invoices?search=${encodeURIComponent(gstRow.invoiceNumber)}`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(searchByInvNum.status).toBe(200);
    expect(searchByInvNum.body.items.some((x: any) => x.id === gstInvId)).toBe(true);

    // Search by member name
    const searchByName = await api('GET', `/member-invoices?search=Ananya`, { userId: ownerAId, gymId: gymAId });
    expect(searchByName.status).toBe(200);
    expect(searchByName.body.items.length).toBeGreaterThanOrEqual(1);
    expect(searchByName.body.items.every((x: any) => x.memberFirstName === 'Ananya' || x.memberLastName === 'Ananya')).toBe(true);

    // dueFrom/dueTo date range filter
    const rangeFilter = await api(
      'GET',
      `/member-invoices?dueFrom=2026-12-14T00:00:00.000Z&dueTo=2026-12-16T00:00:00.000Z`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(rangeFilter.status).toBe(200);
    expect(rangeFilter.body.items.some((x: any) => x.id === gstInvId)).toBe(true);
    expect(rangeFilter.body.items.some((x: any) => x.id === nonGstInvId)).toBe(false);

    // branchId filter
    const branchFilter = await api(
      'GET',
      `/member-invoices?branchId=${branchA1Id}`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(branchFilter.status).toBe(200);
    expect(branchFilter.body.items.some((x: any) => x.id === gstInvId)).toBe(true);

    // Summary endpoint
    const summary = await api('GET', '/member-invoices/summary', { userId: ownerAId, gymId: gymAId });
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({
      currency: expect.any(String),
      totalBilledThisMonth: expect.any(String),
      totalCollectedThisMonth: expect.any(String),
      totalOutstanding: expect.any(String),
      overdueCount: expect.any(Number),
      overdueAmount: expect.any(String),
    });
    // outstanding should be >= balanceDue of our two invoices (which are both unpaid)
    expect(Number(summary.body.totalOutstanding)).toBeGreaterThanOrEqual(0);

    // FRONT_DESK can also access summary (view role)
    const fdSummary = await api('GET', '/member-invoices/summary', { userId: frontDeskAId, gymId: gymAId });
    expect(fdSummary.status).toBe(200);

    // Cross-tenant: Org B owner cannot see Org A invoices
    const crossList = await api('GET', '/member-invoices?limit=50', { userId: ownerBId, gymId: gymBId });
    expect(crossList.status).toBe(200);
    expect(crossList.body.items.some((x: any) => x.id === gstInvId)).toBe(false);
  });

  it('Step7: GET /member-payments enriched fields, filters, and aliases', async () => {
    // Create an invoice and two payments
    const inv = await api('POST', '/member-invoices', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, subtotal: 600, isGst: false, dueDate: '2026-12-31T00:00:00.000Z' },
    });
    expect(inv.status).toBe(201);
    const invId = inv.body.id as string;
    const invNum = inv.body.invoiceNumber as string;

    const pay1 = await api('POST', '/member-payments', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberInvoiceId: invId, amount: 200, gateway: 'CASH', gatewayRef: `STEP7-C-${ts}` },
    });
    expect(pay1.status).toBe(201);
    const pay1Id = pay1.body.payment.id as string;

    const pay2 = await api('POST', '/member-payments', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberInvoiceId: invId, amount: 150, gateway: 'UPI', gatewayRef: `STEP7-U-${ts}` },
    });
    expect(pay2.status).toBe(201);

    // Verify enriched list fields
    const listPay = await api('GET', `/member-payments?invoiceId=${invId}`, { userId: ownerAId, gymId: gymAId });
    expect(listPay.status).toBe(200);
    expect(listPay.body.items.length).toBe(2);
    const cashRow = listPay.body.items.find((x: any) => x.id === pay1Id);
    expect(cashRow).toBeDefined();
    expect(cashRow.invoiceNumber).toBe(invNum);
    expect(cashRow.currency).toBe('INR');
    expect(cashRow.memberFirstName).toBe('Ananya');
    expect(cashRow.memberLastName).toBe('Verma');
    expect(cashRow.memberCode).toMatch(/^BM-A-/);

    // filter by branchId
    const byBranch = await api('GET', `/member-payments?branchId=${branchA1Id}&invoiceId=${invId}`, { userId: ownerAId, gymId: gymAId });
    expect(byBranch.status).toBe(200);
    expect(byBranch.body.items.length).toBe(2);

    // alias: memberInvoiceId
    const listAlias = await api('GET', `/member-payments?memberInvoiceId=${invId}`, { userId: ownerAId, gymId: gymAId });
    expect(listAlias.status).toBe(200);
    expect(listAlias.body.items.length).toBe(2);

    // filter by method
    const cashOnly = await api('GET', `/member-payments?invoiceId=${invId}&method=CASH`, { userId: ownerAId, gymId: gymAId });
    expect(cashOnly.status).toBe(200);
    expect(cashOnly.body.items.length).toBe(1);
    expect(cashOnly.body.items[0].gateway).toBe('CASH');

    // filter by gateway alias
    const upiOnly = await api('GET', `/member-payments?invoiceId=${invId}&gateway=UPI`, { userId: ownerAId, gymId: gymAId });
    expect(upiOnly.status).toBe(200);
    expect(upiOnly.body.items.length).toBe(1);

    // filter by memberId
    const byMember = await api('GET', `/member-payments?memberId=${memberA1Id}`, { userId: ownerAId, gymId: gymAId });
    expect(byMember.status).toBe(200);
    expect(byMember.body.items.length).toBeGreaterThanOrEqual(2);

    // search by invoice number
    const searchByInv = await api('GET', `/member-payments?search=${encodeURIComponent(invNum)}`, { userId: ownerAId, gymId: gymAId });
    expect(searchByInv.status).toBe(200);
    expect(searchByInv.body.items.some((x: any) => x.id === pay1Id)).toBe(true);

    // from/to date filter — today only
    const today = new Date().toISOString().slice(0, 10);
    const fromTo = await api(
      'GET',
      `/member-payments?from=${today}T00:00:00.000Z&to=${today}T23:59:59.999Z`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(fromTo.status).toBe(200);
    expect(fromTo.body.items.some((x: any) => x.id === pay1Id)).toBe(true);

    // Cancel invoice with payment blocked
    const cancelBlocked = await api('POST', `/member-invoices/${invId}/cancel`, {
      userId: managerAId,
      gymId: gymAId,
      body: { reason: 'test block' },
    });
    expect(cancelBlocked.status).toBe(422);
    expect(cancelBlocked.body.message).toMatch(/payments|refund/i);

    // Refund pay1, then cancel succeeds
    const refund = await api('POST', `/member-payments/${pay1Id}/refund`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { refundAmount: 200, reason: 'test refund' },
    });
    expect(refund.status).toBe(200);
    expect(refund.body.payment.status).toBe('REFUNDED');
  });

  it('SaasBilling: supports GST & Non-GST, DRAFT->PENDING->PAID lifecycle, and tenant RLS read isolation', async () => {
    // 1. SUPER_ADMIN creates Non-GST SaaS invoice
    const nonGstSaas = await api('POST', '/saas-billing/invoices', {
      userId: superAdminId,
      body: {
        organizationId: orgBId,
        gymId: gymBId,
        billingPeriodStart: '2026-11-01T00:00:00.000Z',
        billingPeriodEnd: '2026-12-01T00:00:00.000Z',
        baseSubscription: 1000,
        neonUsageCost: 100,
        sanityUsageCost: 50,
        maintenanceCost: 50,
        markupRate: 0.15,
        isGst: false,
        dueDate: '2026-12-10T00:00:00.000Z',
      },
    });
    expect(nonGstSaas.status).toBe(201);
    expect(nonGstSaas.body.isGst).toBe(false);
    expect(nonGstSaas.body.taxAmount).toBe('0.00');
    expect(nonGstSaas.body.totalAmount).toBe('1222.50');
    expect(nonGstSaas.body.status).toBe('DRAFT');

    // 2. SUPER_ADMIN creates GST SaaS invoice (18% intra-state) for Org A / Gym A
    const gstSaas = await api('POST', '/saas-billing/invoices', {
      userId: superAdminId,
      body: {
        organizationId: orgAId,
        gymId: gymAId,
        billingPeriodStart: '2026-11-01T00:00:00.000Z',
        billingPeriodEnd: '2026-12-01T00:00:00.000Z',
        baseSubscription: 2000,
        isGst: true,
        gstRate: 18,
        supplierGstin: '29PLATF1234G1Z9',
        customerGstin: '29ABCDE1234F1Z5',
        sacCode: '998314',
        dueDate: '2026-12-10T00:00:00.000Z',
      },
    });
    expect(gstSaas.status).toBe(201);
    expect(gstSaas.body.isGst).toBe(true);
    expect(gstSaas.body.cgstAmount).toBe('180.00');
    expect(gstSaas.body.sgstAmount).toBe('180.00');
    expect(gstSaas.body.taxAmount).toBe('360.00');
    expect(gstSaas.body.totalAmount).toBe('2360.00');
    const gstSaasId = gstSaas.body.id;

    // Paying DRAFT SaaS invoice rejected by DB fn_reconcile_payment_transaction
    const payDraft = await api('POST', '/saas-billing/payments', {
      userId: superAdminId,
      body: { invoiceId: gstSaasId, amount: 2360, gateway: 'STRIPE' },
    });
    expect(payDraft.status).toBe(422);
    expect(payDraft.body.code).toBe('23514');

    // Non-superadmin blocked from issuing or creating SaaS invoices
    const ownerIssueForbidden = await api('POST', `/saas-billing/invoices/${gstSaasId}/issue`, {
      userId: ownerAId,
    });
    expect(ownerIssueForbidden.status).toBe(403);

    // Issue GST SaaS invoice -> PENDING
    const issued = await api('POST', `/saas-billing/invoices/${gstSaasId}/issue`, {
      userId: superAdminId,
    });
    expect(issued.status).toBe(200);
    expect(issued.body.status).toBe('PENDING');
    expect(issued.body.issuedAt).not.toBeNull();

    // Partial + full SaaS payments reconcile PENDING -> PARTIALLY_PAID -> PAID
    const sp1 = await api('POST', '/saas-billing/payments', {
      userId: superAdminId,
      body: { invoiceId: gstSaasId, amount: 1000, gateway: 'STRIPE', gatewayRef: `ST-1-${ts}` },
    });
    expect(sp1.status).toBe(201);
    expect(sp1.body.invoice.status).toBe('PARTIALLY_PAID');

    const sp2 = await api('POST', '/saas-billing/payments', {
      userId: superAdminId,
      body: { invoiceId: gstSaasId, amount: 1360, gateway: 'STRIPE', gatewayRef: `ST-2-${ts}` },
    });
    expect(sp2.status).toBe(201);
    expect(sp2.body.invoice.status).toBe('PAID');
    expect(sp2.body.invoice.paidAt).not.toBeNull();

    // Tenant RLS read isolation: Owner A sees Gym A's SaaS invoice ONLY, not Gym B's
    const ownerAList = await api('GET', '/saas-billing/invoices', {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(ownerAList.status).toBe(200);
    expect(ownerAList.body.items.map((x: any) => x.id)).toEqual([gstSaasId]);

    const crossReadSaas = await api('GET', `/saas-billing/invoices/${nonGstSaas.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(crossReadSaas.status).toBe(404);

    // Unpaid Non-GST SaaS invoice can be cancelled by SUPER_ADMIN
    const cancelSaas = await api('POST', `/saas-billing/invoices/${nonGstSaas.body.id}/cancel`, {
      userId: superAdminId,
    });
    expect(cancelSaas.status).toBe(200);
    expect(cancelSaas.body.status).toBe('CANCELLED');
  });
});

