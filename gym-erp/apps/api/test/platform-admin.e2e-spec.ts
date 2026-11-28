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
import { HealthModule } from '../src/health/health.module';
import { AttendanceModule } from '../src/modules/attendance/attendance.module';
import { AuditLogsModule } from '../src/modules/audit-logs/audit-logs.module';
import { BranchesModule } from '../src/modules/branches/branches.module';
import { GymAccessModule } from '../src/modules/gym-access/gym-access.module';
import { GymsModule } from '../src/modules/gyms/gyms.module';
import { MembersModule } from '../src/modules/members/members.module';
import { OrganizationsModule } from '../src/modules/organizations/organizations.module';
import { PlatformModule } from '../src/modules/platform/platform.module';
import { ProvidersModule } from '../src/modules/providers/providers.module';
import { SaasBillingModule } from '../src/modules/saas-billing/saas-billing.module';
import { UsersModule } from '../src/modules/users/users.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 10 Platform Super Admin Endpoints (RLS + Overview + Status + Providers + Audit)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let adminClient: PrismaClient;

  let origDb: string | undefined;
  let origAdminDb: string | undefined;
  let origDevAuth: string | undefined;
  let origEncKey: string | undefined;

  const ts = Date.now();
  let superAdminId: string;
  let org1Id: string;
  let org2Id: string;
  let owner1Id: string;
  let owner2Id: string;
  let gym1Id: string;
  let gym2Id: string;
  let branch1Id: string;
  let member1Id: string;
  let provider1Id: string;
  let invoice1Id: string;
  let invoice2Id: string;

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
    return {
      status: res.status,
      raw: text,
      body: text ? (JSON.parse(text) as any) : null,
    };
  }

  beforeAll(async () => {
    origDb = process.env.DATABASE_URL;
    origAdminDb = process.env.ADMIN_DATABASE_URL;
    origDevAuth = process.env.DEV_AUTH;
    origEncKey = process.env.PROVIDER_ENCRYPTION_KEY;

    const testKey = '0123456789abcdef'.repeat(4);
    process.env.DATABASE_URL = STAGING_RUNTIME_URL;
    process.env.ADMIN_DATABASE_URL = STAGING_ADMIN_URL;
    process.env.PROVIDER_ENCRYPTION_KEY = testKey;
    delete process.env.DEV_AUTH;

    adminClient = new PrismaClient({ datasourceUrl: STAGING_ADMIN_URL });
    await adminClient.$connect();

    const sa = await adminClient.user.create({
      data: {
        email: `sa-s10-${ts}@test.com`,
        name: 'Platform Admin',
        platformRole: 'SUPER_ADMIN',
        organizationId: null,
      },
    });
    superAdminId = sa.id;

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
              PROVIDER_ENCRYPTION_KEY: testKey,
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
        AttendanceModule,
        ProvidersModule,
        SaasBillingModule,
        PlatformModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: PgExceptionFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
      ],
    }).compile();

    app = modRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    app.setGlobalPrefix('api/v1');
    await app.init();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    // Seed Org 1, Org 2, Owners, Gyms, Branch, Member, Attendance, Provider, SaaS Invoices
    const o1 = await api('POST', '/organizations', {
      userId: superAdminId,
      body: { name: `Atlas Fitness Group ${ts}`, slug: `s10-org1-${ts}`, email: `org1-${ts}@test.com` },
    });
    org1Id = o1.body.id;

    const o2 = await api('POST', '/organizations', {
      userId: superAdminId,
      body: { name: `Zenith Barbell ${ts}`, slug: `s10-org2-${ts}`, email: `org2-${ts}@test.com` },
    });
    org2Id = o2.body.id;

    const u1 = await api('POST', '/users/platform', {
      userId: superAdminId,
      body: { organizationId: org1Id, email: `own1-s10-${ts}@test.com`, name: 'Kavya Owner' },
    });
    owner1Id = u1.body.id;

    const u2 = await api('POST', '/users/platform', {
      userId: superAdminId,
      body: { organizationId: org2Id, email: `own2-s10-${ts}@test.com`, name: 'Vikram Owner' },
    });
    owner2Id = u2.body.id;

    const g1 = await api('POST', '/gyms', {
      userId: superAdminId,
      body: {
        organizationId: org1Id,
        name: `Atlas Indiranagar ${ts}`,
        slug: `atlas-ind-${ts}`,
        ownerUserId: owner1Id,
      },
    });
    gym1Id = g1.body.id;
    await api('PATCH', `/gyms/${gym1Id}/status`, {
      userId: superAdminId,
      body: { status: 'ACTIVE' },
    });

    const g2 = await api('POST', '/gyms', {
      userId: superAdminId,
      body: {
        organizationId: org2Id,
        name: `Zenith Trial Club ${ts}`,
        slug: `zenith-trial-${ts}`,
        ownerUserId: owner2Id,
      },
    });
    gym2Id = g2.body.id;

    const b1 = await api('POST', '/branches', {
      userId: owner1Id,
      gymId: gym1Id,
      body: { name: 'Main Floor', slug: `main-s10-${ts}` },
    });
    branch1Id = b1.body.id;

    const m1 = await adminClient.member.create({
      data: {
        gymId: gym1Id,
        branchId: branch1Id,
        memberCode: `S10-M1-${ts}`,
        firstName: 'Ananya',
        lastName: 'Rao',
        status: 'ACTIVE',
      },
    });
    member1Id = m1.id;

    await adminClient.attendanceRecord.create({
      data: {
        gymId: gym1Id,
        branchId: branch1Id,
        memberId: member1Id,
        checkInTime: new Date(),
        method: 'MANUAL',
      },
    });

    const p1 = await api('POST', '/providers', {
      userId: owner1Id,
      gymId: gym1Id,
      body: {
        providerType: 'NEON',
        apiKey: `napi_super_secret_token_do_not_leak_${ts}`,
        projectRef: 'calm-pond-998877',
      },
    });
    provider1Id = p1.body.id;
    // Inject a realistic ERROR message containing a URL/token to verify sanitization
    await adminClient.providerConnection.update({
      where: { id: provider1Id },
      data: {
        status: 'ERROR',
        lastErrorAt: new Date(),
        lastErrorMessage: `Request failed against https://console.neon.tech/api with napi_super_secret_token_do_not_leak_${ts}`,
      },
    });

    const todayIso = new Date().toISOString();
    const inv1 = await api('POST', '/saas-billing/invoices', {
      userId: superAdminId,
      body: {
        organizationId: org1Id,
        gymId: gym1Id,
        billingPeriodStart: '2026-11-01T00:00:00.000Z',
        billingPeriodEnd: '2026-11-30T23:59:59.000Z',
        baseSubscription: 5000,
        neonUsageCost: 500,
        sanityUsageCost: 200,
        maintenanceCost: 300,
        markupRate: 0.1,
        isGst: true,
        gstRate: 18,
        supplierGstin: '29PLATF1234G1Z9',
        customerGstin: '29ABCDE1234F1Z5',
        placeOfSupply: '29',
        dueDate: todayIso,
      },
    });
    invoice1Id = inv1.body.id;
    await api('POST', `/saas-billing/invoices/${invoice1Id}/issue`, { userId: superAdminId });
    await api('POST', `/saas-billing/invoices/${invoice1Id}/mark-overdue`, { userId: superAdminId });

    const inv2 = await api('POST', '/saas-billing/invoices', {
      userId: superAdminId,
      body: {
        organizationId: org2Id,
        gymId: gym2Id,
        billingPeriodStart: '2026-11-01T00:00:00.000Z',
        billingPeriodEnd: '2026-11-30T23:59:59.000Z',
        baseSubscription: 2000,
        dueDate: todayIso,
      },
    });
    invoice2Id = inv2.body.id;
    await api('POST', `/saas-billing/invoices/${invoice2Id}/issue`, { userId: superAdminId });
    await api('POST', '/saas-billing/payments', {
      userId: superAdminId,
      body: { invoiceId: invoice2Id, amount: 2000, gateway: 'MANUAL' },
    });
  });

  afterAll(async () => {
    if (origDb !== undefined) process.env.DATABASE_URL = origDb;
    else delete process.env.DATABASE_URL;
    if (origAdminDb !== undefined) process.env.ADMIN_DATABASE_URL = origAdminDb;
    else delete process.env.ADMIN_DATABASE_URL;
    if (origDevAuth !== undefined) process.env.DEV_AUTH = origDevAuth;
    else delete process.env.DEV_AUTH;
    if (origEncKey !== undefined) process.env.PROVIDER_ENCRYPTION_KEY = origEncKey;
    else delete process.env.PROVIDER_ENCRYPTION_KEY;

    if (app) await app.close();

    if (adminClient) {
      const orgIds = [org1Id, org2Id].filter(Boolean);
      const gymIds = [gym1Id, gym2Id].filter(Boolean);
      const invIds = [invoice1Id, invoice2Id].filter(Boolean);
      const userIds = [owner1Id, owner2Id, superAdminId].filter(Boolean);

      await adminClient.$executeRawUnsafe(
        'ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;',
      );
      try {
        if (orgIds.length || gymIds.length || userIds.length) {
          await adminClient.auditLog.deleteMany({
            where: {
              OR: [
                ...(orgIds.length ? [{ organizationId: { in: orgIds } }] : []),
                ...(gymIds.length ? [{ gymId: { in: gymIds } }] : []),
                ...(userIds.length ? [{ userId: { in: userIds } }] : []),
              ],
            },
          });
        }
        if (invIds.length) {
          await adminClient.paymentTransaction.deleteMany({
            where: { invoiceId: { in: invIds } },
          });
          await adminClient.invoice.deleteMany({
            where: { id: { in: invIds } },
          });
        }
        if (gymIds.length) {
          await adminClient.providerConnection.deleteMany({
            where: { gymId: { in: gymIds } },
          });
          await adminClient.attendanceRecord.deleteMany({
            where: { gymId: { in: gymIds } },
          });
          await adminClient.member.deleteMany({
            where: { gymId: { in: gymIds } },
          });
          await adminClient.memberInvoiceSequence.deleteMany({
            where: { gymId: { in: gymIds } },
          });
          await adminClient.userGymAccess.deleteMany({
            where: { gymId: { in: gymIds } },
          });
          await adminClient.branch.deleteMany({
            where: { gymId: { in: gymIds } },
          });
          await adminClient.gym.deleteMany({
            where: { id: { in: gymIds } },
          });
        }
        if (userIds.length) {
          await adminClient.user.deleteMany({
            where: { id: { in: userIds } },
          });
        }
        if (orgIds.length) {
          await adminClient.organization.deleteMany({
            where: { id: { in: orgIds } },
          });
        }
      } finally {
        await adminClient.$executeRawUnsafe(
          'ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;',
        );
      }
      await adminClient.$disconnect();
    }
  });

  it('GET /gyms & GET /organizations return SUPER_ADMIN search, filters, owner info, counts, and activity dates', async () => {
    const gymsRes = await api('GET', `/gyms?search=${encodeURIComponent(`own1-s10-${ts}@test.com`)}`, {
      userId: superAdminId,
    });
    expect(gymsRes.status).toBe(200);
    expect(gymsRes.body.total).toBe(1);
    const gym1Row = gymsRes.body.items[0];
    expect(gym1Row.id).toBe(gym1Id);
    expect(gym1Row.organizationName).toBe(`Atlas Fitness Group ${ts}`);
    expect(gym1Row.ownerName).toBe('Kavya Owner');
    expect(gym1Row.ownerEmail).toBe(`own1-s10-${ts}@test.com`);
    expect(gym1Row.branchCount).toBe(1);
    expect(gym1Row.memberCount).toBe(1);
    expect(gym1Row.status).toBe('ACTIVE');
    expect(gym1Row.lastActivityAt).not.toBeNull();

    const trialFilter = await api('GET', `/gyms?status=TRIAL&search=${encodeURIComponent(`Zenith Trial Club ${ts}`)}`, {
      userId: superAdminId,
    });
    expect(trialFilter.status).toBe(200);
    expect(trialFilter.body.total).toBe(1);
    expect(trialFilter.body.items[0].id).toBe(gym2Id);

    const orgsRes = await api('GET', `/organizations?search=${encodeURIComponent(`Atlas Fitness Group ${ts}`)}`, {
      userId: superAdminId,
    });
    expect(orgsRes.status).toBe(200);
    expect(orgsRes.body.total).toBe(1);
    expect(orgsRes.body.items[0]).toMatchObject({
      id: org1Id,
      gymCount: 1,
      ownerEmail: `own1-s10-${ts}@test.com`,
      status: 'ACTIVE',
    });
  });

  it('GET /platform/overview returns totals and SaaS billing breakdown for SUPER_ADMIN only', async () => {
    const forbidden = await api('GET', '/platform/overview', { userId: owner1Id });
    expect(forbidden.status).toBe(403);

    const overview = await api('GET', '/platform/overview', { userId: superAdminId });
    expect(overview.status).toBe(200);
    expect(overview.body.totalOrganizations).toBeGreaterThanOrEqual(2);
    expect(overview.body.totalGyms).toBeGreaterThanOrEqual(2);
    expect(overview.body.gymsByStatus.ACTIVE).toBeGreaterThanOrEqual(1);
    expect(overview.body.gymsByStatus.TRIAL).toBeGreaterThanOrEqual(1);
    expect(overview.body.totalBranches).toBeGreaterThanOrEqual(1);
    expect(overview.body.totalMembers).toBeGreaterThanOrEqual(1);
    expect(overview.body.checkInsToday).toBeGreaterThanOrEqual(1);
    expect(Number(overview.body.saasBilling.billedThisMonth)).toBeGreaterThanOrEqual(2000);
    expect(Number(overview.body.saasBilling.collectedThisMonth)).toBeGreaterThanOrEqual(2000);
    expect(overview.body.saasBilling.overdueCount).toBeGreaterThanOrEqual(1);
    expect(overview.body.attention.overdueInvoices.some((i: any) => i.id === invoice1Id)).toBe(true);
    expect(overview.body.attention.errorProviders.some((p: any) => p.id === provider1Id)).toBe(true);
  });

  it('PATCH /gyms/:gymId/status requires reason, validates transitions, writes audit log, and blocks/restores access', async () => {
    const noReason = await api('PATCH', `/gyms/${gym1Id}/status`, {
      userId: superAdminId,
      body: { status: 'SUSPENDED' },
    });
    expect(noReason.status).toBe(400);

    const suspended = await api('PATCH', `/gyms/${gym1Id}/status`, {
      userId: superAdminId,
      body: { status: 'SUSPENDED', reason: 'Overdue SaaS balance check' },
    });
    expect(suspended.status).toBe(200);
    expect(suspended.body.status).toBe('SUSPENDED');

    const blocked = await api('GET', '/members', { userId: owner1Id, gymId: gym1Id });
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toBe('This gym is suspended. Please contact support.');

    const backToTrial = await api('PATCH', `/gyms/${gym1Id}/status`, {
      userId: superAdminId,
      body: { status: 'TRIAL' },
    });
    expect(backToTrial.status).toBe(422);

    const reactivated = await api('PATCH', `/gyms/${gym1Id}/status`, {
      userId: superAdminId,
      body: { status: 'ACTIVE', reason: 'Balance settled' },
    });
    expect(reactivated.status).toBe(200);

    const restored = await api('GET', '/members', { userId: owner1Id, gymId: gym1Id });
    expect(restored.status).toBe(200);

    const cancelled = await api('PATCH', `/gyms/${gym2Id}/status`, {
      userId: superAdminId,
      body: { status: 'CANCELLED', reason: 'Owner closed studio' },
    });
    expect(cancelled.status).toBe(200);

    const cannotReactivate = await api('PATCH', `/gyms/${gym2Id}/status`, {
      userId: superAdminId,
      body: { status: 'ACTIVE' },
    });
    expect(cannotReactivate.status).toBe(422);
    expect(cannotReactivate.body.message).toContain('Cancelled gyms cannot return to Active');
  });

  it('PATCH /organizations/:id/status requires reason, suspends all its gyms in TenantGuard, and recovers cleanly', async () => {
    const noReason = await api('PATCH', `/organizations/${org1Id}/status`, {
      userId: superAdminId,
      body: { status: 'SUSPENDED' },
    });
    expect(noReason.status).toBe(400);

    const orgSuspended = await api('PATCH', `/organizations/${org1Id}/status`, {
      userId: superAdminId,
      body: { status: 'SUSPENDED', reason: 'Account compliance hold' },
    });
    expect(orgSuspended.status).toBe(200);
    expect(orgSuspended.body.status).toBe('SUSPENDED');

    const gymBlocked = await api('GET', '/members', { userId: owner1Id, gymId: gym1Id });
    expect(gymBlocked.status).toBe(403);
    expect(gymBlocked.body.message).toBe('This gym is suspended. Please contact support.');

    const orgRestored = await api('PATCH', `/organizations/${org1Id}/status`, {
      userId: superAdminId,
      body: { status: 'ACTIVE', reason: 'Compliance cleared' },
    });
    expect(orgRestored.status).toBe(200);

    const gymOk = await api('GET', '/members', { userId: owner1Id, gymId: gym1Id });
    expect(gymOk.status).toBe(200);
  });

  it('GET /providers/admin never leaks encryptedConfig or tokens and sanitizes errors', async () => {
    const forbidden = await api('GET', '/providers/admin', { userId: owner1Id, gymId: gym1Id });
    expect(forbidden.status).toBe(403);

    const res = await api('GET', `/providers/admin?gymId=${gym1Id}`, { userId: superAdminId });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    const item = res.body.items[0];
    expect(item.gymName).toBe(`Atlas Indiranagar ${ts}`);
    expect(item.hasEncryptedConfig).toBe(true);
    expect(item.encryptedConfig).toBeUndefined();
    expect(item.lastErrorMessage).not.toContain('https://');
    expect(item.lastErrorMessage).not.toContain('napi_super_secret');
    expect(res.raw).not.toContain('encryptedConfig');
    expect(res.raw).not.toContain(`napi_super_secret_token_do_not_leak_${ts}`);
  });

  it('GET /audit-logs/platform filters across gyms/orgs/users and exposes plain details & suspend reasons', async () => {
    const forbidden = await api('GET', '/audit-logs/platform', { userId: owner1Id, gymId: gym1Id });
    expect(forbidden.status).toBe(403);

    const res = await api(
      'GET',
      `/audit-logs/platform?action=GYM_STATUS_UPDATED&gymId=${gym1Id}&organizationId=${org1Id}`,
      { userId: superAdminId },
    );
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(2);
    const suspendEntry = res.body.items.find(
      (entry: any) => entry.details?.status === 'SUSPENDED',
    );
    expect(suspendEntry).toBeDefined();
    expect(suspendEntry.gymName).toBe(`Atlas Indiranagar ${ts}`);
    expect(suspendEntry.organizationName).toBe(`Atlas Fitness Group ${ts}`);
    expect(suspendEntry.userName).toBe('Platform Admin');
    expect(suspendEntry.details.reason).toBe('Overdue SaaS balance check');
  });
});
