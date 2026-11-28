import { INestApplication, NotFoundException, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@gym-erp/database';
import { AddressInfo } from 'node:net';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthModule } from '../src/auth/auth.module';
import { GoogleTokenVerifierService } from '../src/auth/google-token-verifier.service';
import { TenantGuard } from '../src/auth/tenant.guard';
import { PgExceptionFilter } from '../src/common/filters/pg-exception.filter';
import { DatabaseModule } from '../src/database/database.module';
import { AuditLogsModule } from '../src/modules/audit-logs/audit-logs.module';
import { AuditLogsService } from '../src/modules/audit-logs/audit-logs.service';
import { BranchesModule } from '../src/modules/branches/branches.module';
import { OnboardingModule } from '../src/modules/onboarding/onboarding.module';
import { isDevOnboardingAllowed, OnboardingService } from '../src/modules/onboarding/onboarding.service';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

const JWT_SECRET = 'test_onboarding_jwt_secret_at_least_32_characters';

describe('Step 9 Backend Onboarding: Self-Register, Status, Rollback, Rate Limit & Dev Guard', () => {
  const ts = Date.now();
  let app: INestApplication;
  let baseUrl: string;
  let devApp: INestApplication;
  let devBaseUrl: string;
  let adminClient: PrismaClient;
  let auditLogsService: AuditLogsService;

  const createdEmails: string[] = [];
  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;
  let origAuthMode: string | undefined;
  let origJwtSecret: string | undefined;

  async function buildTestApp(opts: {
    authMode: 'jwt' | 'dev';
    devAuth: boolean;
    nodeEnv?: string;
  }) {
    const emailOwner1 = `onb-own1-${ts}@test.com`;
    const emailOwner2 = `onb-own2-${ts}@test.com`;
    const emailRollback = `onb-rollback-${ts}@test.com`;
    const emailUnverified = `onb-unverified-${ts}@test.com`;

    const mockVerifier: Pick<GoogleTokenVerifierService, 'verifyIdToken'> = {
      async verifyIdToken(idToken: string) {
        if (idToken === 'token-owner-1') {
          return { email: emailOwner1, name: 'Google Default Owner', avatarUrl: null };
        }
        if (idToken === 'token-owner-2') {
          return { email: emailOwner2, name: 'Second Owner', avatarUrl: null };
        }
        if (idToken === 'token-rollback') {
          return { email: emailRollback, name: 'Rollback Owner', avatarUrl: null };
        }
        if (idToken === 'token-unverified') {
          throw new UnauthorizedException('Google account email is not verified.');
        }
        throw new UnauthorizedException('Invalid Google ID token.');
      },
    };

    const modRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              NODE_ENV: opts.nodeEnv ?? 'test',
              AUTH_MODE: opts.authMode,
              DEV_AUTH: String(opts.devAuth),
              ...(opts.authMode === 'jwt' ? { AUTH_JWT_SECRET: JWT_SECRET } : {}),
              GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
              DATABASE_URL: STAGING_RUNTIME_URL,
              ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
            }),
          ],
        }),
        DatabaseModule,
        AuthModule,
        AuditLogsModule,
        BranchesModule,
        OnboardingModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: PgExceptionFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
      ],
    })
      .overrideProvider(GoogleTokenVerifierService)
      .useValue(mockVerifier)
      .compile();

    const nestApp = modRef.createNestApplication();
    nestApp.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    nestApp.setGlobalPrefix('api/v1');
    await nestApp.init();
    await nestApp.listen(0, '127.0.0.1');
    const addr = nestApp.getHttpServer().address() as AddressInfo;
    return {
      modRef,
      nestApp,
      url: `http://127.0.0.1:${addr.port}/api/v1`,
      emailOwner1,
      emailOwner2,
      emailRollback,
      emailUnverified,
    };
  }

  beforeAll(async () => {
    origDatabaseUrl = process.env.DATABASE_URL;
    origAdminDatabaseUrl = process.env.ADMIN_DATABASE_URL;
    origDevAuth = process.env.DEV_AUTH;
    origAuthMode = process.env.AUTH_MODE;
    origJwtSecret = process.env.AUTH_JWT_SECRET;

    process.env.DATABASE_URL = STAGING_RUNTIME_URL;
    process.env.ADMIN_DATABASE_URL = STAGING_ADMIN_URL;
    delete process.env.DEV_AUTH;
    delete process.env.AUTH_MODE;
    delete process.env.AUTH_JWT_SECRET;

    adminClient = new PrismaClient({ datasourceUrl: STAGING_ADMIN_URL });
    await adminClient.$connect();

    // Primary test app runs in dev auth mode for direct x-user-id checks on /auth/me & /onboarding/status,
    // while Google id_token verification still runs through GoogleTokenVerifierService on POST /onboarding/register.
    const primary = await buildTestApp({ authMode: 'dev', devAuth: true });
    devApp = primary.nestApp;
    devBaseUrl = primary.url;
    auditLogsService = primary.modRef.get(AuditLogsService);

    const jwtMode = await buildTestApp({ authMode: 'jwt', devAuth: false });
    app = jwtMode.nestApp;
    baseUrl = jwtMode.url;
  });

  afterAll(async () => {
    if (origDatabaseUrl !== undefined) process.env.DATABASE_URL = origDatabaseUrl;
    else delete process.env.DATABASE_URL;
    if (origAdminDatabaseUrl !== undefined) process.env.ADMIN_DATABASE_URL = origAdminDatabaseUrl;
    else delete process.env.ADMIN_DATABASE_URL;
    if (origDevAuth !== undefined) process.env.DEV_AUTH = origDevAuth;
    else delete process.env.DEV_AUTH;
    if (origAuthMode !== undefined) process.env.AUTH_MODE = origAuthMode;
    else delete process.env.AUTH_MODE;
    if (origJwtSecret !== undefined) process.env.AUTH_JWT_SECRET = origJwtSecret;
    else delete process.env.AUTH_JWT_SECRET;

    if (app) await app.close();
    if (devApp) await devApp.close();

    if (adminClient && createdEmails.length > 0) {
      const users = await adminClient.user.findMany({
        where: { email: { in: createdEmails } },
        select: { id: true, organizationId: true },
      });
      const userIds = users.map((u) => u.id);
      const orgIds = users.map((u) => u.organizationId).filter((v): v is string => Boolean(v));
      const gyms =
        orgIds.length > 0
          ? await adminClient.gym.findMany({
              where: { organizationId: { in: orgIds } },
              select: { id: true },
            })
          : [];
      const gymIds = gyms.map((g) => g.id);

      await adminClient.$executeRawUnsafe(
        'ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;',
      );
      try {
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
        if (gymIds.length > 0) {
          await adminClient.attendanceRecord.deleteMany({ where: { gymId: { in: gymIds } } });
          await adminClient.member.deleteMany({ where: { gymId: { in: gymIds } } });
          await adminClient.membershipPlanVersion.deleteMany({ where: { plan: { gymId: { in: gymIds } } } });
          await adminClient.membershipPlan.deleteMany({ where: { gymId: { in: gymIds } } });
          await adminClient.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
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
      } finally {
        await adminClient.$executeRawUnsafe(
          'ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;',
        );
      }
      await adminClient.$disconnect();
    } else if (adminClient) {
      await adminClient.$disconnect();
    }
  });

  it('Success path, Google default name, slug collision suffix, existing email 409, and /auth/me + /onboarding/status checks', async () => {
    const email1 = `onb-own1-${ts}@test.com`;
    const email2 = `onb-own2-${ts}@test.com`;
    createdEmails.push(email1, email2);

    // 1. Register first owner with default ownerName (from Google) + default timezone/currency/branch name
    const reg1 = await fetch(`${devBaseUrl}/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id_token: 'token-owner-1',
        gymName: `Iron Temple ${ts}`,
        phone: '+919876543210',
        address: '42 Residency Rd',
        city: 'Bengaluru',
      }),
    });
    expect(reg1.status).toBe(201);
    const reg1Body = (await reg1.json()) as Record<string, unknown>;
    expect(Object.keys(reg1Body)).toEqual(['userId']);
    const owner1Id = reg1Body.userId as string;

    // Verify new owner sees 1 TRIAL gym and 1 Main branch via /auth/me and /branches
    const meRes = await fetch(`${devBaseUrl}/auth/me`, {
      headers: { 'x-user-id': owner1Id },
    });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as {
      user: { name: string; email: string };
      accessibleGyms: Array<{ gymId: string; gymName: string; gymSlug: string; branchId: string | null; role: string }>;
    };
    expect(meBody.user.name).toBe('Google Default Owner');
    expect(meBody.user.email).toBe(email1);
    expect(meBody.accessibleGyms).toHaveLength(1);
    expect(meBody.accessibleGyms[0].role).toBe('OWNER');
    expect(meBody.accessibleGyms[0].branchId).toBeNull();
    const gym1Id = meBody.accessibleGyms[0].gymId;

    const gymRow = await adminClient.gym.findUniqueOrThrow({ where: { id: gym1Id } });
    expect(gymRow.status).toBe('TRIAL');
    expect(gymRow.timezone).toBe('Asia/Kolkata');
    expect(gymRow.currency).toBe('INR');

    const seqRow = await adminClient.memberInvoiceSequence.findUnique({ where: { gymId: gym1Id } });
    expect(seqRow).not.toBeNull();

    const branchesRes = await fetch(`${devBaseUrl}/branches`, {
      headers: { 'x-user-id': owner1Id, 'x-gym-id': gym1Id },
    });
    expect(branchesRes.status).toBe(200);
    const branches = (await branchesRes.json()) as Array<{ name: string }>;
    expect(branches).toHaveLength(1);
    expect(branches[0].name).toBe('Main branch');

    const statusRes = await fetch(`${devBaseUrl}/onboarding/status`, {
      headers: { 'x-user-id': owner1Id },
    });
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({
      hasOwnerGym: true,
      gymId: gym1Id,
      checklist: {
        hasMember: false,
        hasPlan: false,
        hasStaff: false,
        hasCheckIn: false,
      },
    });

    // Verify hasCheckIn flips true once a check-in is recorded in the gym
    const branchId = (branches[0] as unknown as { id: string }).id;
    const tempMember = await adminClient.member.create({
      data: {
        gymId: gym1Id,
        branchId,
        memberCode: `CHK-${ts}`,
        firstName: 'First',
        lastName: 'Checkin',
        status: 'ACTIVE',
      },
    });
    const tempAttendance = await adminClient.attendanceRecord.create({
      data: {
        gymId: gym1Id,
        branchId,
        memberId: tempMember.id,
        checkInTime: new Date(),
        method: 'MANUAL',
      },
    });
    const statusAfterCheckIn = await fetch(`${devBaseUrl}/onboarding/status`, {
      headers: { 'x-user-id': owner1Id },
    });
    expect(statusAfterCheckIn.status).toBe(200);
    expect(await statusAfterCheckIn.json()).toEqual({
      hasOwnerGym: true,
      gymId: gym1Id,
      checklist: {
        hasMember: true,
        hasPlan: false,
        hasStaff: false,
        hasCheckIn: true,
      },
    });
    await adminClient.attendanceRecord.delete({ where: { id: tempAttendance.id } });
    await adminClient.member.delete({ where: { id: tempMember.id } });

    // 2. Duplicate email -> 409 friendly message
    const dupRes = await fetch(`${devBaseUrl}/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id_token: 'token-owner-1',
        gymName: `Another Gym ${ts}`,
        phone: '+919876543211',
        address: '10 MG Rd',
        city: 'Bengaluru',
      }),
    });
    expect(dupRes.status).toBe(409);
    const dupBody = (await dupRes.json()) as { message: string };
    expect(dupBody.message).toBe('This email already has an account. Please sign in instead.');

    // 3. Slug collision -> registering another owner with the SAME gymName succeeds with numeric suffix
    const reg2 = await fetch(`${devBaseUrl}/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id_token: 'token-owner-2',
        gymName: `Iron Temple ${ts}`,
        ownerName: 'Second Owner Custom',
        phone: '+919876543212',
        address: '99 Indiranagar',
        city: 'Bengaluru',
      }),
    });
    expect(reg2.status).toBe(201);
    const reg2Body = (await reg2.json()) as { userId: string };
    const me2 = await fetch(`${devBaseUrl}/auth/me`, {
      headers: { 'x-user-id': reg2Body.userId },
    });
    const me2Body = (await me2.json()) as { accessibleGyms: Array<{ gymSlug: string }> };
    expect(me2Body.accessibleGyms[0].gymSlug).toBe(`iron-temple-${ts}-2`);
  });

  it('Rejects unverified Google emails (401), invalid bodies (400), and extra whitelisted fields (400)', async () => {
    const unverifiedRes = await fetch(`${baseUrl}/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id_token: 'token-unverified',
        gymName: `Unverified Gym ${ts}`,
        phone: '+919876543210',
        address: '12 Main St',
        city: 'Pune',
      }),
    });
    expect(unverifiedRes.status).toBe(401);

    const invalidBodyRes = await fetch(`${baseUrl}/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id_token: 'token-owner-2',
        gymName: '   ',
        phone: '12',
        address: '12 Main St',
        city: 'Pune',
        currency: 'inr',
      }),
    });
    expect(invalidBodyRes.status).toBe(400);

    const extraFieldRes = await fetch(`${baseUrl}/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id_token: 'token-owner-2',
        gymName: 'Extra Field Gym',
        phone: '+919876543210',
        address: '12 Main St',
        city: 'Pune',
        platformRole: 'SUPER_ADMIN',
      }),
    });
    expect(extraFieldRes.status).toBe(400);
  });

  it('Rolls back cleanly when any step inside the transaction fails (no partial rows left)', async () => {
    const emailRollback = `onb-rollback-${ts}@test.com`;
    createdEmails.push(emailRollback);

    const spy = jest.spyOn(auditLogsService, 'logInTx').mockRejectedValueOnce(
      new Error('Simulated audit log failure'),
    );

    const failRes = await fetch(`${devBaseUrl}/onboarding/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id_token: 'token-rollback',
        gymName: `Rollback Gym ${ts}`,
        phone: '+919876543219',
        address: '55 MG Rd',
        city: 'Chennai',
      }),
    });
    spy.mockRestore();
    expect(failRes.status).toBeGreaterThanOrEqual(500);

    const [userRow, orgRow, gymRow] = await Promise.all([
      adminClient.user.findUnique({ where: { email: emailRollback } }),
      adminClient.organization.findUnique({ where: { email: emailRollback } }),
      adminClient.gym.findFirst({ where: { name: `Rollback Gym ${ts}` } }),
    ]);
    expect(userRow).toBeNull();
    expect(orgRow).toBeNull();
    expect(gymRow).toBeNull();
  });

  it('Blocks dev-register with 404 when NODE_ENV=production or AUTH_MODE=jwt, and allows dev-register in dev mode', async () => {
    // 1. Live AUTH_MODE=jwt app returns 404
    const jwtBlocked = await fetch(`${baseUrl}/onboarding/dev-register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `onb-blocked-${ts}@test.com`,
        ownerName: 'Blocked User',
        gymName: `Blocked Gym ${ts}`,
        phone: '+919876543210',
        address: '12 Main',
        city: 'Delhi',
      }),
    });
    expect(jwtBlocked.status).toBe(404);

    // 2. Startup safety refuses AUTH_MODE=dev when NODE_ENV=production, and defense-in-depth route guard also returns 404
    const prodBlockedEmail = `onb-prod-blocked-${ts}@test.com`;
    createdEmails.push(prodBlockedEmail);
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(
        buildTestApp({ authMode: 'dev', devAuth: true, nodeEnv: 'production' }),
      ).rejects.toThrow('Refusing startup: AUTH_MODE=dev is strictly forbidden when NODE_ENV=production.');

      const prodRouteBlocked = await fetch(`${devBaseUrl}/onboarding/dev-register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: prodBlockedEmail,
          ownerName: 'Blocked Prod User',
          gymName: `Blocked Prod Gym ${ts}`,
          phone: '+919876543210',
          address: '12 Main',
          city: 'Delhi',
        }),
      });
      expect(prodRouteBlocked.status).toBe(404);
    } finally {
      if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
      else delete process.env.NODE_ENV;
    }

    expect(
      isDevOnboardingAllowed(
        {
          get: <T = string>(key: string): T | undefined => {
            if (key === 'NODE_ENV') return 'production' as T;
            if (key === 'DATABASE_URL') return STAGING_RUNTIME_URL as T;
            return undefined;
          },
        },
        { authMode: 'dev', devAuthEnabled: true },
      ),
    ).toBe(false);

    // Verify controller throws NotFoundException on jwtApp service directly too
    const jwtSvc = app.get(OnboardingService);
    await expect(
      jwtSvc.registerForDev({
        email: `onb-blocked-${ts}@test.com`,
        ownerName: 'Blocked',
        gymName: 'Blocked',
        phone: '+919876543210',
        address: '12 Main',
        city: 'Delhi',
      }),
    ).rejects.toThrow(NotFoundException);

    // 3. Dev app succeeds on /onboarding/dev-register
    const devEmail = `onb-dev-${ts}@test.com`;
    createdEmails.push(devEmail);
    const devOk = await fetch(`${devBaseUrl}/onboarding/dev-register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: devEmail,
        ownerName: 'Dev Owner',
        gymName: `Dev Gym ${ts}`,
        phone: '+919876543255',
        address: '1 Dev Street',
        city: 'Mumbai',
      }),
    });
    expect(devOk.status).toBe(201);
    const devBody = (await devOk.json()) as { userId: string };
    expect(typeof devBody.userId).toBe('string');
  });

  it('Enforces 5 requests/hour per IP rate limit on POST /onboarding/register', async () => {
    const isolated = await buildTestApp({ authMode: 'jwt', devAuth: false });
    try {
      for (let i = 0; i < 5; i += 1) {
        const res = await fetch(`${isolated.url}/onboarding/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            id_token: 'invalid-token',
            gymName: `Rate Limit Gym ${i}`,
            phone: '+919876543210',
            address: '10 Main St',
            city: 'Jaipur',
          }),
        });
        expect(res.status).toBe(401);
      }

      const throttled = await fetch(`${isolated.url}/onboarding/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id_token: 'invalid-token',
          gymName: 'Rate Limit Gym Blocked',
          phone: '+919876543210',
          address: '10 Main St',
          city: 'Jaipur',
        }),
      });
      expect(throttled.status).toBe(429);
    } finally {
      await isolated.nestApp.close();
    }
  });
});
