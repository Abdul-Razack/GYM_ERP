import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ConnectionStatus, GymRole, PlatformRole, PrismaClient, ProviderType } from '@gym-erp/database';
import { AnnouncementTarget, CONTENT_ERROR_MESSAGES, WorkoutDifficulty } from '@gym-erp/shared';
import { randomBytes } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthModule } from '../src/auth/auth.module';
import { TenantGuard } from '../src/auth/tenant.guard';
import { PgExceptionFilter } from '../src/common/filters/pg-exception.filter';
import { DatabaseModule } from '../src/database/database.module';
import { HealthModule } from '../src/health/health.module';
import { AuditLogsModule } from '../src/modules/audit-logs/audit-logs.module';
import { ContentModule } from '../src/modules/content/content.module';
import { InMemoryFakeContentStore } from '../src/modules/content/in-memory-fake-content.store';
import { ProviderCryptoService } from '../src/modules/providers/provider-crypto.service';
import { ProvidersModule } from '../src/modules/providers/providers.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 11: Content Module E2E (Exercises, Workout Plans, Announcements, Isolation, Roles)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let adminClient: PrismaClient;
  let fakeStore: InMemoryFakeContentStore;
  let cryptoService: ProviderCryptoService;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;
  let origAuthMode: string | undefined;
  let origFakeContentStore: string | undefined;

  const encryptionKeyHex = randomBytes(32).toString('hex');
  const ts = Date.now();

  let orgId: string;
  let superAdminId: string;
  let ownerId: string;
  let managerGymWideId: string;
  let managerBranch1Id: string;
  let trainerId: string;
  let frontDeskId: string;
  let memberUserId: string;
  let ownerBId: string;

  let gymAId: string;
  let gymBId: string;
  let gymNoConnId: string;
  let gymUpstreamFailId: string;

  let branchA1Id: string;
  let branchA2Id: string;
  let branchB1Id: string;

  let sanityConnAId: string;
  let sanityConnFailId: string;
  let neonConnAId: string;

  const secretTokenA = `sk_content_secret_a_${ts}_xyz`;
  const secretTokenB = `sk_content_secret_b_${ts}_xyz`;
  const projectA = `s11-proj-a-${ts}`;
  const projectB = `s11-proj-b-${ts}`;
  const datasetA = `ds_gym_a_${ts}`;

  async function api(
    method: string,
    path: string,
    opts?: { userId?: string; gymId?: string; branchId?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = {};
    if (opts?.userId) headers['x-user-id'] = opts.userId;
    if (opts?.gymId) headers['x-gym-id'] = opts.gymId;
    if (opts?.branchId) headers['x-branch-id'] = opts.branchId;
    if (opts?.body !== undefined) headers['content-type'] = 'application/json';

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, text, body: text ? (JSON.parse(text) as any) : null };
  }

  beforeAll(async () => {
    origDatabaseUrl = process.env.DATABASE_URL;
    origAdminDatabaseUrl = process.env.ADMIN_DATABASE_URL;
    origDevAuth = process.env.DEV_AUTH;
    origAuthMode = process.env.AUTH_MODE;
    origFakeContentStore = process.env.FAKE_CONTENT_STORE;

    process.env.DATABASE_URL = STAGING_RUNTIME_URL;
    process.env.ADMIN_DATABASE_URL = STAGING_ADMIN_URL;
    process.env.DEV_AUTH = 'true';
    process.env.AUTH_MODE = 'dev';
    process.env.FAKE_CONTENT_STORE = 'true';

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
              AUTH_MODE: 'dev',
              DEV_AUTH: 'true',
              FAKE_CONTENT_STORE: 'true',
              DATABASE_URL: STAGING_RUNTIME_URL,
              ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
              PROVIDER_ENCRYPTION_KEY: encryptionKeyHex,
            }),
          ],
        }),
        DatabaseModule,
        AuthModule,
        HealthModule,
        AuditLogsModule,
        ProvidersModule,
        ContentModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: PgExceptionFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
      ],
    }).compile();

    app = modRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.setGlobalPrefix('api/v1');
    await app.init();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    fakeStore = modRef.get(InMemoryFakeContentStore);
    cryptoService = modRef.get(ProviderCryptoService);

    const org = await adminClient.organization.create({
      data: {
        name: `Step11 Content Org ${ts}`,
        slug: `s11-org-${ts}`,
        email: `s11-org-${ts}@test.com`,
      },
    });
    orgId = org.id;

    const [
      superAdmin,
      owner,
      managerWide,
      managerB1,
      trainer,
      frontDesk,
      memberUser,
      ownerB,
    ] = await Promise.all([
      adminClient.user.create({
        data: {
          name: 'S11 SuperAdmin',
          email: `s11-sa-${ts}@test.com`,
          platformRole: PlatformRole.SUPER_ADMIN,
        },
      }),
      adminClient.user.create({
        data: { organizationId: org.id, name: 'S11 Owner', email: `s11-own-${ts}@test.com` },
      }),
      adminClient.user.create({
        data: { organizationId: org.id, name: 'S11 Manager', email: `s11-mgr-${ts}@test.com` },
      }),
      adminClient.user.create({
        data: { organizationId: org.id, name: 'S11 BranchMgr', email: `s11-bmgr-${ts}@test.com` },
      }),
      adminClient.user.create({
        data: { organizationId: org.id, name: 'S11 Trainer', email: `s11-trn-${ts}@test.com` },
      }),
      adminClient.user.create({
        data: { organizationId: org.id, name: 'S11 FrontDesk', email: `s11-fd-${ts}@test.com` },
      }),
      adminClient.user.create({
        data: { organizationId: org.id, name: 'S11 Member', email: `s11-mem-${ts}@test.com` },
      }),
      adminClient.user.create({
        data: { organizationId: org.id, name: 'S11 Owner B', email: `s11-ownb-${ts}@test.com` },
      }),
    ]);

    superAdminId = superAdmin.id;
    ownerId = owner.id;
    managerGymWideId = managerWide.id;
    managerBranch1Id = managerB1.id;
    trainerId = trainer.id;
    frontDeskId = frontDesk.id;
    memberUserId = memberUser.id;
    ownerBId = ownerB.id;

    const [gA, gB, gNoConn, gFail] = await Promise.all([
      adminClient.gym.create({
        data: {
          organizationId: org.id,
          name: `Content Gym A ${ts}`,
          slug: `s11-gyma-${ts}`,
          status: 'ACTIVE',
        },
      }),
      adminClient.gym.create({
        data: {
          organizationId: org.id,
          name: `Content Gym B ${ts}`,
          slug: `s11-gymb-${ts}`,
          status: 'ACTIVE',
        },
      }),
      adminClient.gym.create({
        data: {
          organizationId: org.id,
          name: `No Conn Gym ${ts}`,
          slug: `s11-noconn-${ts}`,
          status: 'ACTIVE',
        },
      }),
      adminClient.gym.create({
        data: {
          organizationId: org.id,
          name: `Fail Upstream Gym ${ts}`,
          slug: `s11-fail-${ts}`,
          status: 'ACTIVE',
        },
      }),
    ]);
    gymAId = gA.id;
    gymBId = gB.id;
    gymNoConnId = gNoConn.id;
    gymUpstreamFailId = gFail.id;

    const [bA1, bA2, bB1] = await Promise.all([
      adminClient.branch.create({
        data: { gymId: gymAId, name: 'Indiranagar', slug: `s11-ba1-${ts}` },
      }),
      adminClient.branch.create({
        data: { gymId: gymAId, name: 'Koramangala', slug: `s11-ba2-${ts}` },
      }),
      adminClient.branch.create({
        data: { gymId: gymBId, name: 'HSR', slug: `s11-bb1-${ts}` },
      }),
    ]);
    branchA1Id = bA1.id;
    branchA2Id = bA2.id;
    branchB1Id = bB1.id;

    await adminClient.userGymAccess.createMany({
      data: [
        { userId: ownerId, gymId: gymAId, branchId: null, role: GymRole.OWNER },
        { userId: ownerId, gymId: gymNoConnId, branchId: null, role: GymRole.OWNER },
        { userId: ownerId, gymId: gymUpstreamFailId, branchId: null, role: GymRole.OWNER },
        { userId: managerGymWideId, gymId: gymAId, branchId: null, role: GymRole.MANAGER },
        { userId: managerBranch1Id, gymId: gymAId, branchId: branchA1Id, role: GymRole.MANAGER },
        { userId: trainerId, gymId: gymAId, branchId: branchA1Id, role: GymRole.TRAINER },
        { userId: frontDeskId, gymId: gymAId, branchId: branchA1Id, role: GymRole.FRONT_DESK },
        { userId: memberUserId, gymId: gymAId, branchId: null, role: GymRole.MEMBER },
        { userId: ownerBId, gymId: gymBId, branchId: null, role: GymRole.OWNER },
      ],
    });

    const [connA, , connFail, neonA] = await Promise.all([
      adminClient.providerConnection.create({
        data: {
          gymId: gymAId,
          providerType: ProviderType.SANITY,
          status: ConnectionStatus.CONNECTED,
          projectRef: projectA,
          encryptedConfig: cryptoService.encrypt(
            { apiKey: secretTokenA, dataset: datasetA },
            `${gymAId}:SANITY`,
          ),
        },
      }),
      adminClient.providerConnection.create({
        data: {
          gymId: gymBId,
          providerType: ProviderType.SANITY,
          status: ConnectionStatus.CONNECTED,
          projectRef: projectB,
          encryptedConfig: cryptoService.encrypt(
            { apiKey: secretTokenB, dataset: 'production' },
            `${gymBId}:SANITY`,
          ),
        },
      }),
      adminClient.providerConnection.create({
        data: {
          gymId: gymUpstreamFailId,
          providerType: ProviderType.SANITY,
          status: ConnectionStatus.CONNECTED,
          projectRef: `fail-upstream-${ts}`,
          encryptedConfig: cryptoService.encrypt(
            { apiKey: `sk_fail-upstream_${ts}`, dataset: 'production' },
            `${gymUpstreamFailId}:SANITY`,
          ),
        },
      }),
      adminClient.providerConnection.create({
        data: {
          gymId: gymAId,
          providerType: ProviderType.NEON,
          status: ConnectionStatus.CONNECTED,
          projectRef: `neon-proj-${ts}`,
          encryptedConfig: cryptoService.encrypt(
            { apiKey: `napi_secret_${ts}` },
            `${gymAId}:NEON`,
          ),
        },
      }),
    ]);

    sanityConnAId = connA.id;
    sanityConnFailId = connFail.id;
    neonConnAId = neonA.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (adminClient) {
      const gymIds = [gymAId, gymBId, gymNoConnId, gymUpstreamFailId].filter(Boolean);
      const userIds = [
        superAdminId,
        ownerId,
        managerGymWideId,
        managerBranch1Id,
        trainerId,
        frontDeskId,
        memberUserId,
        ownerBId,
      ].filter(Boolean);

      await adminClient.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          'ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;',
        );
        try {
          await tx.auditLog.deleteMany({ where: { gymId: { in: gymIds } } });
          await tx.auditLog.deleteMany({ where: { organizationId: orgId } });
        } finally {
          await tx.$executeRawUnsafe(
            'ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;',
          );
        }
      });
      await adminClient.providerConnection.deleteMany({ where: { gymId: { in: gymIds } } });
      await adminClient.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
      await adminClient.branch.deleteMany({ where: { id: { in: [branchA1Id, branchA2Id, branchB1Id] } } });
      await adminClient.gym.deleteMany({ where: { id: { in: gymIds } } });
      await adminClient.user.deleteMany({ where: { id: { in: userIds } } });
      await adminClient.organization.deleteMany({ where: { id: orgId } });
      await adminClient.$disconnect();
    }

    process.env.DATABASE_URL = origDatabaseUrl;
    process.env.ADMIN_DATABASE_URL = origAdminDatabaseUrl;
    process.env.DEV_AUTH = origDevAuth;
    process.env.AUTH_MODE = origAuthMode;
    process.env.FAKE_CONTENT_STORE = origFakeContentStore;
  });

  function assertNoSecrets(text: string) {
    expect(text).not.toContain(secretTokenA);
    expect(text).not.toContain(secretTokenB);
    expect(text).not.toContain(projectA);
    expect(text).not.toContain(projectB);
    expect(text).not.toContain(datasetA);
  }

  it('missing Sanity connection returns 422 "not set up" cleanly (never 500) and upstream failure returns 502', async () => {
    for (const path of ['/exercises', '/workout-plans', '/announcements']) {
      const noConn = await api('GET', path, { userId: ownerId, gymId: gymNoConnId });
      expect(noConn.status).toBe(422);
      expect(noConn.body.message).toBe(CONTENT_ERROR_MESSAGES.NOT_SETUP);
      assertNoSecrets(noConn.text);

      const failRes = await api('GET', path, { userId: ownerId, gymId: gymUpstreamFailId });
      expect(failRes.status).toBe(502);
      expect(failRes.body.message).toBe(CONTENT_ERROR_MESSAGES.UPSTREAM_UNAVAILABLE);
      assertNoSecrets(failRes.text);
    }

    const currentUnconfigured = await api('GET', '/announcements?current=true&page=1&limit=3', {
      userId: ownerId,
      gymId: gymNoConnId,
    });
    expect(currentUnconfigured.status).toBe(200);
    expect(currentUnconfigured.body).toEqual({ items: [], total: 0, page: 1, limit: 3 });
  });

  it('exercises CRUD, validation, duplicate name 409, filters, pagination, isolation, and roles', async () => {
    // Validation checks
    const badVideo = await api('POST', '/exercises', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        name: 'Bad Video Curl',
        muscleGroup: 'ARMS',
        difficulty: WorkoutDifficulty.BEGINNER,
        videoUrl: 'http://youtube.com/watch?v=123',
      },
    });
    expect(badVideo.status).toBe(400);

    const extraField = await api('POST', '/exercises', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        name: 'Extra Field Press',
        muscleGroup: 'CHEST',
        difficulty: WorkoutDifficulty.BEGINNER,
        gymId: gymBId, // forbidden whitelisted field
      },
    });
    expect(extraField.status).toBe(400);

    // TRAINER can create and edit exercises
    const ex1 = await api('POST', '/exercises', {
      userId: trainerId,
      gymId: gymAId,
      branchId: branchA1Id,
      body: {
        name: 'Incline Dumbbell Press',
        description: 'Upper chest focus',
        muscleGroup: 'CHEST',
        equipment: 'Dumbbells',
        difficulty: WorkoutDifficulty.INTERMEDIATE,
        videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        instructions: '1. Set bench to 30 degrees\n2. Press smoothly',
      },
    });
    expect(ex1.status).toBe(201);
    expect(ex1.body.apiId).toMatch(/^exercise\./);
    expect(ex1.body.gymId).toBe(gymAId);
    assertNoSecrets(ex1.text);

    // Second exercise for pagination & filtering
    const ex2 = await api('POST', '/exercises', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        name: 'Goblet Squat',
        muscleGroup: 'LEGS',
        equipment: 'Kettlebell',
        difficulty: WorkoutDifficulty.BEGINNER,
        isActive: false,
      },
    });
    expect(ex2.status).toBe(201);

    // Duplicate name in same gym (case-insensitive) -> 409
    const dupEx = await api('POST', '/exercises', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        name: '  incline dumbbell press  ',
        muscleGroup: 'CHEST',
        difficulty: WorkoutDifficulty.BEGINNER,
      },
    });
    expect(dupEx.status).toBe(409);

    // Same name in Gym B succeeds cleanly & Gym B cannot see/read/update/delete Gym A's exercise
    const exB = await api('POST', '/exercises', {
      userId: ownerBId,
      gymId: gymBId,
      body: {
        name: 'Incline Dumbbell Press',
        muscleGroup: 'CHEST',
        difficulty: WorkoutDifficulty.BEGINNER,
      },
    });
    expect(exB.status).toBe(201);

    expect((await api('GET', `/exercises/${ex1.body.apiId}`, { userId: ownerBId, gymId: gymBId })).status).toBe(404);
    expect(
      (
        await api('PATCH', `/exercises/${ex1.body.apiId}`, {
          userId: ownerBId,
          gymId: gymBId,
          body: { name: 'Stolen' },
        })
      ).status,
    ).toBe(404);
    expect((await api('DELETE', `/exercises/${ex1.body.apiId}`, { userId: ownerBId, gymId: gymBId })).status).toBe(
      404,
    );

    // Filters & pagination
    const listFiltered = await api('GET', '/exercises?muscleGroup=CHEST&isActive=true&page=1&limit=1', {
      userId: frontDeskId,
      gymId: gymAId,
      branchId: branchA1Id,
    });
    expect(listFiltered.status).toBe(200);
    expect(listFiltered.body.total).toBe(1);
    expect(listFiltered.body.items[0].name).toBe('Incline Dumbbell Press');

    // FRONT_DESK read-only, MEMBER blocked everywhere, TRAINER cannot delete
    expect(
      (
        await api('POST', '/exercises', {
          userId: frontDeskId,
          gymId: gymAId,
          branchId: branchA1Id,
          body: { name: 'FD Forbidden', muscleGroup: 'CORE', difficulty: WorkoutDifficulty.BEGINNER },
        })
      ).status,
    ).toBe(403);
    expect((await api('GET', '/exercises', { userId: memberUserId, gymId: gymAId })).status).toBe(403);
    expect(
      (await api('DELETE', `/exercises/${ex2.body.apiId}`, { userId: trainerId, gymId: gymAId, branchId: branchA1Id }))
        .status,
    ).toBe(403);

    // MANAGER can update and delete unused exercise
    const upd = await api('PATCH', `/exercises/${ex1.body.apiId}`, {
      userId: trainerId,
      gymId: gymAId,
      branchId: branchA1Id,
      body: { equipment: 'Adjustable Dumbbells' },
    });
    expect(upd.status).toBe(200);
    expect(upd.body.equipment).toBe('Adjustable Dumbbells');

    const delUnused = await api('DELETE', `/exercises/${ex2.body.apiId}`, {
      userId: managerGymWideId,
      gymId: gymAId,
    });
    expect(delUnused.status).toBe(200);
  });

  it('workout plans CRUD, validation, deleted-exercise resolution, delete-in-use 409, duplicate, isolation, and roles', async () => {
    const exRes = await api('POST', '/exercises', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        name: 'Pull Up',
        muscleGroup: 'BACK',
        difficulty: WorkoutDifficulty.INTERMEDIATE,
      },
    });
    expect(exRes.status).toBe(201);
    const pullUpId = exRes.body.apiId as string;

    // Invalid sets / days validation
    const invalidPlan = await api('POST', '/workout-plans', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        name: 'Invalid Sets',
        goal: 'STRENGTH',
        difficulty: WorkoutDifficulty.BEGINNER,
        durationWeeks: 4,
        days: [{ label: 'Day 1', items: [{ exerciseApiId: pullUpId, sets: 99, reps: 10, restSeconds: 60 }] }],
      },
    });
    expect(invalidPlan.status).toBe(400);

    // TRAINER creates workout plan
    const createdPlan = await api('POST', '/workout-plans', {
      userId: trainerId,
      gymId: gymAId,
      branchId: branchA1Id,
      body: {
        name: 'Upper Lower Split',
        description: 'Balanced 4-week split',
        goal: 'HYPERTROPHY',
        difficulty: WorkoutDifficulty.INTERMEDIATE,
        durationWeeks: 4,
        days: [
          {
            label: 'Day 1 - Pull',
            items: [{ exerciseApiId: pullUpId, sets: 4, reps: 8, restSeconds: 90, notes: 'Controlled eccentric' }],
          },
        ],
      },
    });
    expect(createdPlan.status).toBe(201);
    const planId = createdPlan.body.apiId as string;
    expect(createdPlan.body.days[0].items[0].exerciseName).toBe('Pull Up');
    expect(createdPlan.body.days[0].items[0].exerciseDeleted).toBe(false);

    // Duplicate plan name -> 409
    const dupPlan = await api('POST', '/workout-plans', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        name: 'upper lower split',
        goal: 'STRENGTH',
        difficulty: WorkoutDifficulty.BEGINNER,
        durationWeeks: 4,
        days: [{ label: 'Day 1', items: [] }],
      },
    });
    expect(dupPlan.status).toBe(409);

    // Deleting an exercise used in a plan -> 409 with exact message
    const delUsed = await api('DELETE', `/exercises/${pullUpId}`, { userId: ownerId, gymId: gymAId });
    expect(delUsed.status).toBe(409);
    expect(delUsed.body.message).toBe(CONTENT_ERROR_MESSAGES.EXERCISE_IN_USE);

    // Duplicate endpoint copies plan with "<name> (copy)"
    const duplicated = await api('POST', `/workout-plans/${planId}/duplicate`, {
      userId: trainerId,
      gymId: gymAId,
      branchId: branchA1Id,
    });
    expect(duplicated.status).toBe(201);
    expect(duplicated.body.name).toBe('Upper Lower Split (copy)');

    // Isolation & Roles
    expect((await api('GET', `/workout-plans/${planId}`, { userId: ownerBId, gymId: gymBId })).status).toBe(404);
    expect(
      (await api('DELETE', `/workout-plans/${planId}`, { userId: trainerId, gymId: gymAId, branchId: branchA1Id }))
        .status,
    ).toBe(403);
    expect((await api('GET', '/workout-plans', { userId: memberUserId, gymId: gymAId })).status).toBe(403);
    expect(
      (
        await api('POST', `/workout-plans/${planId}/duplicate`, {
          userId: frontDeskId,
          gymId: gymAId,
          branchId: branchA1Id,
        })
      ).status,
    ).toBe(403);

    // If exercise is removed upstream, GET /workout-plans/:id resolves exerciseName: null & exerciseDeleted: true
    await fakeStore.delete(
      { projectId: projectA, dataset: datasetA, apiKey: secretTokenA },
      'exercise',
      gymAId,
      pullUpId,
    );
    const getWithDeletedEx = await api('GET', `/workout-plans/${planId}`, {
      userId: frontDeskId,
      gymId: gymAId,
      branchId: branchA1Id,
    });
    expect(getWithDeletedEx.status).toBe(200);
    expect(getWithDeletedEx.body.days[0].items[0].exerciseName).toBeNull();
    expect(getWithDeletedEx.body.days[0].items[0].exerciseDeleted).toBe(true);

    // Delete duplicated & original plan as MANAGER/OWNER
    expect((await api('DELETE', `/workout-plans/${duplicated.body.apiId}`, { userId: managerGymWideId, gymId: gymAId })).status).toBe(200);
    expect((await api('DELETE', `/workout-plans/${planId}`, { userId: ownerId, gymId: gymAId })).status).toBe(200);
  });

  it('announcements CRUD, ?current=true, branch-scoped manager restrictions, validation, audit logs, and admin content-check', async () => {
    const now = Date.now();
    const pastIso = new Date(now - 3_600_000).toISOString();
    const futureIso = new Date(now + 3_600_000).toISOString();
    const expiredStartIso = new Date(now - 7_200_000).toISOString();
    const expiredEndIso = new Date(now - 1_800_000).toISOString();

    // Validation: endsAt before startsAt
    const badWindow = await api('POST', '/announcements', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        title: 'Bad Dates',
        body: 'Test body',
        type: 'NOTICE',
        branchScope: 'ALL',
        startsAt: futureIso,
        endsAt: pastIso,
      },
    });
    expect(badWindow.status).toBe(400);

    // TRAINER cannot create announcements
    expect(
      (
        await api('POST', '/announcements', {
          userId: trainerId,
          gymId: gymAId,
          branchId: branchA1Id,
          body: {
            title: 'Trainer Forbidden',
            body: 'Nope',
            type: 'NOTICE',
            branchScope: branchA1Id,
            startsAt: pastIso,
            endsAt: futureIso,
          },
        })
      ).status,
    ).toBe(403);

    // Branch-scoped MANAGER cannot create ALL announcement or another branch announcement
    expect(
      (
        await api('POST', '/announcements', {
          userId: managerBranch1Id,
          gymId: gymAId,
          branchId: branchA1Id,
          body: {
            title: 'BranchMgr All Forbidden',
            body: 'Should fail',
            type: 'NOTICE',
            branchScope: 'ALL',
            startsAt: pastIso,
            endsAt: futureIso,
          },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api('POST', '/announcements', {
          userId: managerBranch1Id,
          gymId: gymAId,
          branchId: branchA1Id,
          body: {
            title: 'BranchMgr Other Branch Forbidden',
            body: 'Should fail',
            type: 'NOTICE',
            branchScope: branchA2Id,
            startsAt: pastIso,
            endsAt: futureIso,
          },
        })
      ).status,
    ).toBe(403);

    // Owner creates ALL live announcement, BranchMgr creates BranchA1 live announcement, Owner creates expired announcement
    const annAll = await api('POST', '/announcements', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        title: 'Gym-wide Holiday Notice',
        body: 'Club hours adjusted this Sunday.',
        type: 'NOTICE',
        target: AnnouncementTarget.ALL,
        branchScope: 'ALL',
        startsAt: pastIso,
        endsAt: futureIso,
        isPinned: true,
      },
    });
    expect(annAll.status).toBe(201);
    expect(annAll.body.branchName).toBeNull();

    const annB1 = await api('POST', '/announcements', {
      userId: managerBranch1Id,
      gymId: gymAId,
      branchId: branchA1Id,
      body: {
        title: 'Indiranagar New Turf',
        body: 'New sled turf opens today.',
        type: 'EVENT',
        branchScope: branchA1Id,
        startsAt: pastIso,
        endsAt: futureIso,
      },
    });
    expect(annB1.status).toBe(201);
    expect(annB1.body.branchName).toBe('Indiranagar');

    const annB2 = await api('POST', '/announcements', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        title: 'Koramangala Offer',
        body: 'Koramangala only PT offer.',
        type: 'OFFER',
        branchScope: branchA2Id,
        startsAt: pastIso,
        endsAt: futureIso,
      },
    });
    expect(annB2.status).toBe(201);

    const annExpired = await api('POST', '/announcements', {
      userId: ownerId,
      gymId: gymAId,
      body: {
        title: 'Expired Promo',
        body: 'Already ended.',
        type: 'OFFER',
        branchScope: 'ALL',
        startsAt: expiredStartIso,
        endsAt: expiredEndIso,
      },
    });
    expect(annExpired.status).toBe(201);

    // Branch-scoped MANAGER cannot edit/delete ALL announcement
    expect(
      (
        await api('PATCH', `/announcements/${annAll.body.apiId}`, {
          userId: managerBranch1Id,
          gymId: gymAId,
          branchId: branchA1Id,
          body: { title: 'Tampered' },
        })
      ).status,
    ).toBe(403);

    // ?current=true for branchA1 staff sees ALL + branchA1 (2 items), excludes expired & branchA2
    const currentB1 = await api('GET', '/announcements?current=true', {
      userId: frontDeskId,
      gymId: gymAId,
      branchId: branchA1Id,
    });
    expect(currentB1.status).toBe(200);
    const titlesB1 = (currentB1.body.items as Array<{ title: string }>).map((i) => i.title);
    expect(titlesB1).toContain('Gym-wide Holiday Notice');
    expect(titlesB1).toContain('Indiranagar New Turf');
    expect(titlesB1).not.toContain('Koramangala Offer');
    expect(titlesB1).not.toContain('Expired Promo');

    // Audit logs recorded create/update/delete for content resources
    const logs = await adminClient.auditLog.findMany({
      where: {
        gymId: gymAId,
        action: {
          in: [
            'EXERCISE_CREATED',
            'EXERCISE_UPDATED',
            'EXERCISE_DELETED',
            'WORKOUT_PLAN_CREATED',
            'WORKOUT_PLAN_DELETED',
            'ANNOUNCEMENT_CREATED',
          ],
        },
      },
    });
    expect(logs.length).toBeGreaterThanOrEqual(5);
    assertNoSecrets(JSON.stringify(logs));

    // Super Admin read-only Content check endpoint
    const checkOk = await api('POST', `/providers/admin/${sanityConnAId}/content-check`, {
      userId: superAdminId,
    });
    expect(checkOk.status).toBe(200);
    expect(checkOk.body.status).toBe('WORKING');
    assertNoSecrets(checkOk.text);

    const checkFail = await api('POST', `/providers/admin/${sanityConnFailId}/content-check`, {
      userId: superAdminId,
    });
    expect(checkFail.status).toBe(200);
    expect(checkFail.body.status).toBe('NOT_WORKING');
    expect(checkFail.body.message).toBeTruthy();
    assertNoSecrets(checkFail.text);

    const checkNeon = await api('POST', `/providers/admin/${neonConnAId}/content-check`, {
      userId: superAdminId,
    });
    expect(checkNeon.status).toBe(400);

    const checkNonAdmin = await api('POST', `/providers/admin/${sanityConnAId}/content-check`, {
      userId: ownerId,
    });
    expect(checkNonAdmin.status).toBe(403);
  });
});

