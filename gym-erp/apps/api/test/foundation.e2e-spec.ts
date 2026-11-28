import {
  Controller,
  INestApplication,
  Post,
  Query,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@gym-erp/database';
import { AddressInfo } from 'node:net';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthModule } from '../src/auth/auth.module';
import { AuthenticatedTenantContext } from '../src/auth/auth-provider.interface';
import { TenantGuard } from '../src/auth/tenant.guard';
import { CurrentTenant } from '../src/common/decorators/auth.decorators';
import { PgExceptionFilter } from '../src/common/filters/pg-exception.filter';
import { DatabaseModule } from '../src/database/database.module';
import { PrismaService } from '../src/database/prisma.service';
import { HealthModule } from '../src/health/health.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

/**
 * Test-only controller verifying PgExceptionFilter maps real PostgreSQL errors
 * (executed as gym_app_user inside withTenant) without leaking SQL details.
 */
@Controller('test-pg-errors')
class TestPgErrorsController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('trigger')
  async triggerPgError(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query('kind') kind: string,
    @Query('foreignBranchId') foreignBranchId?: string,
    @Query('validMemberId') validMemberId?: string,
    @Query('otherGymId') otherGymId?: string,
    @Query('existingMemberCode') existingMemberCode?: string,
  ) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        switch (kind) {
          case 'unique':
            await tx.$executeRawUnsafe(
              `INSERT INTO members (id, "gymId", "branchId", "memberCode", "firstName", "lastName", "updatedAt")
               VALUES ('mem_dup_${Date.now()}', '${tenant.gymId}', NULL, '${existingMemberCode}', 'Dup', 'Code', (now() AT TIME ZONE 'UTC'));`,
            );
            break;
          case 'fk':
            await tx.$executeRawUnsafe(
              `INSERT INTO members (id, "gymId", "branchId", "memberCode", "firstName", "lastName", "updatedAt")
               VALUES ('mem_fk_${Date.now()}', '${tenant.gymId}', '${foreignBranchId}', 'FK-${Date.now()}', 'Cross', 'Br', (now() AT TIME ZONE 'UTC'));`,
            );
            break;
          case 'check':
            await tx.$executeRawUnsafe(
              `INSERT INTO member_invoices (id, "gymId", "memberId", "invoiceNumber", subtotal, "taxAmount", "discountAmount", "totalAmount", currency, "dueDate", status, "updatedAt")
               VALUES ('minv_chk_${Date.now()}', '${tenant.gymId}', '${validMemberId}', 'INV-BAD-${Date.now()}', 100, 18, 0, 999, 'INR', (now() AT TIME ZONE 'UTC'), 'PENDING', (now() AT TIME ZONE 'UTC'));`,
            );
            break;
          case 'immutable':
            await tx.$executeRawUnsafe(
              `UPDATE members SET "gymId" = '${otherGymId}' WHERE id = '${validMemberId}';`,
            );
            break;
          case 'rls':
            await tx.$executeRawUnsafe(
              `INSERT INTO members (id, "gymId", "memberCode", "firstName", "lastName", "updatedAt")
               VALUES ('mem_rls_${Date.now()}', '${otherGymId}', 'RLS-${Date.now()}', 'Leak', 'Test', (now() AT TIME ZONE 'UTC'));`,
            );
            break;
          case 'notfound':
            await tx.member.findUniqueOrThrow({ where: { id: 'non_existent_member_id' } });
            break;
          default:
            break;
        }
        return { unexpected: true };
      },
    );
  }
}

describe('Foundation E2E (gym_app_user + DEV_AUTH + TenantGuard + PgExceptionFilter)', () => {
  let app: INestApplication;
  let disabledAuthApp: INestApplication;
  let baseUrl: string;
  let disabledAuthUrl: string;
  let adminClient: PrismaClient;

  const ts = Date.now();
  let orgAId: string;
  let orgBId: string;
  let gymAId: string;
  let gymBId: string;
  let branchBId: string;
  let activeUserId: string;
  let suspendedUserId: string;
  let memberAId: string;
  const memberACode = `FND-MA-${ts}`;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;

  beforeAll(async () => {
    origDatabaseUrl = process.env.DATABASE_URL;
    origAdminDatabaseUrl = process.env.ADMIN_DATABASE_URL;
    origDevAuth = process.env.DEV_AUTH;

    // Neutralize packages/database/.env dotenv side-effect from importing/connecting @prisma/client
    process.env.DATABASE_URL = STAGING_RUNTIME_URL;
    process.env.ADMIN_DATABASE_URL = STAGING_ADMIN_URL;
    delete process.env.DEV_AUTH;

    adminClient = new PrismaClient({ datasourceUrl: STAGING_ADMIN_URL });
    await adminClient.$connect();

    const orgA = await adminClient.organization.create({
      data: { name: 'Foundation Org A', slug: `fnd-org-a-${ts}`, email: `fnd-a-${ts}@test.com` },
    });
    const orgB = await adminClient.organization.create({
      data: { name: 'Foundation Org B', slug: `fnd-org-b-${ts}`, email: `fnd-b-${ts}@test.com` },
    });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const gymA = await adminClient.gym.create({
      data: { name: 'Foundation Gym A', slug: `fnd-gym-a-${ts}`, organizationId: orgAId },
    });
    const gymB = await adminClient.gym.create({
      data: { name: 'Foundation Gym B', slug: `fnd-gym-b-${ts}`, organizationId: orgBId },
    });
    gymAId = gymA.id;
    gymBId = gymB.id;

    const branchA = await adminClient.branch.create({
      data: { gymId: gymAId, name: 'Foundation Br A', slug: `fnd-br-a-${ts}` },
    });
    const branchB = await adminClient.branch.create({
      data: { gymId: gymBId, name: 'Foundation Br B', slug: `fnd-br-b-${ts}` },
    });
    branchBId = branchB.id;

    const activeUser = await adminClient.user.create({
      data: { organizationId: orgAId, email: `active-${ts}@test.com`, name: 'Active Owner', status: 'ACTIVE' },
    });
    const suspendedUser = await adminClient.user.create({
      data: { organizationId: orgAId, email: `suspended-${ts}@test.com`, name: 'Suspended Staff', status: 'SUSPENDED' },
    });
    activeUserId = activeUser.id;
    suspendedUserId = suspendedUser.id;

    await adminClient.userGymAccess.create({
      data: { userId: activeUserId, gymId: gymAId, role: 'OWNER' },
    });

    const memberA = await adminClient.member.create({
      data: { gymId: gymAId, branchId: branchA.id, memberCode: memberACode, firstName: 'Fnd', lastName: 'Member' },
    });
    memberAId = memberA.id;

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
      ],
      controllers: [TestPgErrorsController],
      providers: [
        { provide: APP_FILTER, useClass: PgExceptionFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
      ],
    }).compile();

    app = modRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.setGlobalPrefix('api/v1');
    await app.init();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    // Second app instance with DEV_AUTH=false to prove x-user-id is rejected fail-closed
    const disabledRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              DEV_AUTH: 'false',
              DATABASE_URL: STAGING_RUNTIME_URL,
            }),
          ],
        }),
        DatabaseModule,
        AuthModule,
        HealthModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: PgExceptionFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
      ],
    }).compile();

    disabledAuthApp = disabledRef.createNestApplication();
    disabledAuthApp.setGlobalPrefix('api/v1');
    await disabledAuthApp.init();
    await disabledAuthApp.listen(0, '127.0.0.1');
    const dAddr = disabledAuthApp.getHttpServer().address() as AddressInfo;
    disabledAuthUrl = `http://127.0.0.1:${dAddr.port}/api/v1`;
  });

  afterAll(async () => {
    if (origDatabaseUrl !== undefined) process.env.DATABASE_URL = origDatabaseUrl;
    else delete process.env.DATABASE_URL;
    if (origAdminDatabaseUrl !== undefined) process.env.ADMIN_DATABASE_URL = origAdminDatabaseUrl;
    else delete process.env.ADMIN_DATABASE_URL;
    if (origDevAuth !== undefined) process.env.DEV_AUTH = origDevAuth;
    else delete process.env.DEV_AUTH;

    if (app) await app.close();
    if (disabledAuthApp) await disabledAuthApp.close();

    if (adminClient) {
      await adminClient.member.deleteMany({ where: { id: memberAId } });
      await adminClient.userGymAccess.deleteMany({ where: { userId: { in: [activeUserId, suspendedUserId] } } });
      await adminClient.user.deleteMany({ where: { id: { in: [activeUserId, suspendedUserId] } } });
      await adminClient.branch.deleteMany({ where: { gymId: { in: [gymAId, gymBId] } } });
      await adminClient.gym.deleteMany({ where: { id: { in: [gymAId, gymBId] } } });
      await adminClient.organization.deleteMany({ where: { id: { in: [orgAId, orgBId] } } });
      await adminClient.$disconnect();
    }
  });

  it('GET /health returns ok, UTC timezone, and dbRole=gym_app_user without auth', async () => {
    const res = await fetch(`${baseUrl}/health`);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      status: 'ok',
      database: 'connected',
      dbRole: 'gym_app_user',
      timezone: 'UTC',
      devAuth: true,
    });
  });

  it('AuthGuard rejects missing/unknown x-user-id (401), suspended users (403), and disabled DEV_AUTH (401)', async () => {
    const missingRes = await fetch(`${baseUrl}/auth/me`);
    expect(missingRes.status).toBe(401);

    const unknownRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { 'x-user-id': 'nonexistent_user_123' },
    });
    expect(unknownRes.status).toBe(401);

    const suspendedRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { 'x-user-id': suspendedUserId },
    });
    expect(suspendedRes.status).toBe(403);

    const disabledRes = await fetch(`${disabledAuthUrl}/auth/me`, {
      headers: { 'x-user-id': activeUserId },
    });
    expect(disabledRes.status).toBe(401);
  });

  it('GET /auth/me resolves active user and accessible gyms via SECURITY DEFINER RPCs', async () => {
    const res = await fetch(`${baseUrl}/auth/me`, {
      headers: { 'x-user-id': activeUserId },
    });
    const body = (await res.json()) as {
      authProvider: string;
      user: { id: string };
      accessibleGyms: Array<{ gymId: string; role: string }>;
    };
    expect(res.status).toBe(200);
    expect(body.authProvider).toBe('DEV_HEADER');
    expect(body.user.id).toBe(activeUserId);
    expect(body.accessibleGyms).toHaveLength(1);
    expect(body.accessibleGyms[0].gymId).toBe(gymAId);
    expect(body.accessibleGyms[0].role).toBe('OWNER');
  });

  it('TenantGuard enforces x-gym-id via auth_get_user_accessible_gyms and sets withTenant RLS as gym_app_user', async () => {
    const noGymRes = await fetch(`${baseUrl}/auth/tenant-context`, {
      headers: { 'x-user-id': activeUserId },
    });
    expect(noGymRes.status).toBe(400);

    const crossGymRes = await fetch(`${baseUrl}/auth/tenant-context`, {
      headers: { 'x-user-id': activeUserId, 'x-gym-id': gymBId },
    });
    expect(crossGymRes.status).toBe(403);

    const okRes = await fetch(`${baseUrl}/auth/tenant-context`, {
      headers: { 'x-user-id': activeUserId, 'x-gym-id': gymAId },
    });
    const body = (await okRes.json()) as {
      tenant: Record<string, unknown>;
      rlsCheck: Record<string, unknown>;
    };
    expect(okRes.status).toBe(200);
    expect(body.tenant).toEqual({
      userId: activeUserId,
      organizationId: orgAId,
      gymId: gymAId,
      branchId: null,
      isBranchScoped: false,
      role: 'OWNER',
    });
    expect(body.rlsCheck).toMatchObject({
      dbSession: {
        currentGymId: gymAId,
        currentOrgId: orgAId,
        dbRole: 'gym_app_user',
      },
      visibleGymsCount: 1,
      gym: { id: gymAId, organizationId: orgAId },
    });
  });

  it('PgExceptionFilter maps PG 23505, 23503, 23514, 23001, 42501, and P2025 to clean HTTP responses without SQL leakage', async () => {
    const cases = [
      { kind: 'unique', expectedStatus: 409, expectedCode: '23505' },
      { kind: 'fk', expectedStatus: 422, expectedCode: '23503' },
      { kind: 'check', expectedStatus: 422, expectedCode: '23514' },
      { kind: 'immutable', expectedStatus: 403, expectedCode: '23001' },
      { kind: 'rls', expectedStatus: 403, expectedCode: '42501' },
      { kind: 'notfound', expectedStatus: 404, expectedCode: 'P2025' },
    ];

    for (const c of cases) {
      const qs = new URLSearchParams({
        kind: c.kind,
        foreignBranchId: branchBId,
        validMemberId: memberAId,
        otherGymId: gymBId,
        existingMemberCode: memberACode,
      });
      const res = await fetch(`${baseUrl}/test-pg-errors/trigger?${qs.toString()}`, {
        method: 'POST',
        headers: { 'x-user-id': activeUserId, 'x-gym-id': gymAId },
      });
      const body = (await res.json()) as { code?: string };
      expect(res.status).toBe(c.expectedStatus);
      expect(body.code).toBe(c.expectedCode);
      expect(JSON.stringify(body)).not.toMatch(/SELECT |INSERT |UPDATE |DELETE |pg_catalog/i);
    }
  });
});
