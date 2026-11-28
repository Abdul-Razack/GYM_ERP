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
import { DevicesModule } from '../src/modules/devices/devices.module';
import { GymAccessModule } from '../src/modules/gym-access/gym-access.module';
import { GymsModule } from '../src/modules/gyms/gyms.module';
import { MembersModule } from '../src/modules/members/members.module';
import { OrganizationsModule } from '../src/modules/organizations/organizations.module';
import { PlansModule } from '../src/modules/plans/plans.module';
import { SubscriptionsModule } from '../src/modules/subscriptions/subscriptions.module';
import { TrainersModule } from '../src/modules/trainers/trainers.module';
import { UsersModule } from '../src/modules/users/users.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 3: Core Gym Operations E2E (gym_app_user + RLS + DB Constraints)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let adminClient: PrismaClient;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;

  const ts = Date.now();
  let superAdminId: string;
  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let ownerBId: string;
  let frontDeskAId: string;
  let memberUserAId: string;
  let trainerUserAId: string;
  let gymAId: string;
  let gymBId: string;
  let branchA1Id: string;
  let branchA2Id: string;
  let branchB1Id: string;

  let memberA1Id: string;
  let memberA2Id: string;
  let memberB1Id: string;
  let planAId: string;
  let planVersion1Id: string;
  let planVersion2Id: string;
  let planVersionB1Id: string;
  let subA1Id: string;
  let specialtyId: string;
  let trainerA1Id: string;
  let trainerB1Id: string;
  let assignmentA1Id: string;
  let deviceA1Id: string;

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
    const json = text ? (JSON.parse(text) as any) : null;
    return { status: res.status, body: json };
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

    const superAdmin = await adminClient.user.create({
      data: {
        email: `superadmin-ops-${ts}@test.com`,
        name: 'Ops SuperAdmin',
        platformRole: 'SUPER_ADMIN',
        organizationId: null,
      },
    });
    superAdminId = superAdmin.id;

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
        TrainersModule,
        DevicesModule,
        AttendanceModule,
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

    // Seed two isolated orgs, gyms, branches, and role users
    const orgA = await adminClient.organization.create({
      data: { name: 'Ops Org A', slug: `ops-org-a-${ts}`, email: `ops-a-${ts}@test.com` },
    });
    const orgB = await adminClient.organization.create({
      data: { name: 'Ops Org B', slug: `ops-org-b-${ts}`, email: `ops-b-${ts}@test.com` },
    });
    orgAId = orgA.id;
    orgBId = orgB.id;

    const [ownerA, ownerB, frontDeskA, memberUserA, trainerUserA] = await Promise.all([
      adminClient.user.create({
        data: { organizationId: orgAId, email: `own-a-${ts}@test.com`, name: 'Owner A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgBId, email: `own-b-${ts}@test.com`, name: 'Owner B' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `fd-a-${ts}@test.com`, name: 'Front Desk A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `mem-u-a-${ts}@test.com`, name: 'Member User A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `trn-u-a-${ts}@test.com`, name: 'Trainer User A' },
      }),
    ]);
    ownerAId = ownerA.id;
    ownerBId = ownerB.id;
    frontDeskAId = frontDeskA.id;
    memberUserAId = memberUserA.id;
    trainerUserAId = trainerUserA.id;

    const gymA = await adminClient.gym.create({
      data: { organizationId: orgAId, name: 'Ops Gym A', slug: `ops-gym-a-${ts}`, status: 'ACTIVE' },
    });
    const gymB = await adminClient.gym.create({
      data: { organizationId: orgBId, name: 'Ops Gym B', slug: `ops-gym-b-${ts}`, status: 'ACTIVE' },
    });
    gymAId = gymA.id;
    gymBId = gymB.id;

    const [branchA1, branchA2, branchB1] = await Promise.all([
      adminClient.branch.create({
        data: { gymId: gymAId, name: 'A Branch 1', slug: `a-b1-${ts}` },
      }),
      adminClient.branch.create({
        data: { gymId: gymAId, name: 'A Branch 2', slug: `a-b2-${ts}` },
      }),
      adminClient.branch.create({
        data: { gymId: gymBId, name: 'B Branch 1', slug: `b-b1-${ts}` },
      }),
    ]);
    branchA1Id = branchA1.id;
    branchA2Id = branchA2.id;
    branchB1Id = branchB1.id;

    await adminClient.userGymAccess.createMany({
      data: [
        { userId: ownerAId, gymId: gymAId, role: 'OWNER' },
        { userId: ownerBId, gymId: gymBId, role: 'OWNER' },
        { userId: frontDeskAId, gymId: gymAId, branchId: branchA1Id, role: 'FRONT_DESK' },
        { userId: memberUserAId, gymId: gymAId, role: 'MEMBER' },
        { userId: trainerUserAId, gymId: gymAId, role: 'TRAINER' },
      ],
    });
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
        frontDeskAId,
        memberUserAId,
        trainerUserAId,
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

      if (gymIds.length > 0) {
        await adminClient.attendanceRecord.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.attendanceDevice.deleteMany({
          where: { branch: { gymId: { in: gymIds } } },
        });
        await adminClient.subscriptionFreeze.deleteMany({
          where: { subscription: { member: { gymId: { in: gymIds } } } },
        });
        await adminClient.memberSubscription.deleteMany({
          where: { member: { gymId: { in: gymIds } } },
        });
        await adminClient.membershipPlanVersion.deleteMany({
          where: { plan: { gymId: { in: gymIds } } },
        });
        await adminClient.membershipPlan.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.trainerAssignment.deleteMany({
          where: { trainer: { gymId: { in: gymIds } } },
        });
        await adminClient.trainerSpecialty.deleteMany({
          where: { trainer: { gymId: { in: gymIds } } },
        });
        await adminClient.trainerCertification.deleteMany({
          where: { trainer: { gymId: { in: gymIds } } },
        });
        await adminClient.trainer.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.member.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.branch.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.gym.deleteMany({ where: { id: { in: gymIds } } });
      }
      if (specialtyId) {
        await adminClient.specialty.deleteMany({ where: { id: specialtyId } });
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

  it('Members: CRUD via gym_app_user RLS, cross-org/branch isolation, branch scope, and RESTRICT delete', async () => {
    const m1 = await api('POST', '/members', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        userId: memberUserAId,
        memberCode: `M-${ts}-1`,
        firstName: 'Aarav',
        lastName: 'Sharma',
        email: `aarav-${ts}@test.com`,
        phone: `+9198000${String(ts).slice(-5)}`,
      },
    });
    expect(m1.status).toBe(201);
    expect(m1.body.gymId).toBe(gymAId);
    memberA1Id = m1.body.id;

    // Duplicate phone or email within same gym returns 409 Conflict with field hint
    const dupPhone = await api('POST', '/members', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        memberCode: `M-${ts}-DUP-PH`,
        firstName: 'Dup',
        lastName: 'Phone',
        phone: `+9198000${String(ts).slice(-5)}`,
      },
    });
    expect(dupPhone.status).toBe(409);
    expect(dupPhone.body.field).toBe('phone');

    const dupEmail = await api('POST', '/members', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        memberCode: `M-${ts}-DUP-EM`,
        firstName: 'Dup',
        lastName: 'Email',
        email: `AARAV-${ts}@test.com`,
      },
    });
    expect(dupEmail.status).toBe(409);
    expect(dupEmail.body.field).toBe('email');

    // Search by phone substring matches m1
    const searchByPhone = await api(
      'GET',
      `/members?search=${encodeURIComponent(String(ts).slice(-5))}`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(searchByPhone.status).toBe(200);
    expect(searchByPhone.body.items.some((m: { id: string }) => m.id === memberA1Id)).toBe(true);

    const m2 = await api('POST', '/members', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        memberCode: `M-${ts}-2`,
        firstName: 'Diya',
        lastName: 'Nair',
      },
    });
    expect(m2.status).toBe(201);
    memberA2Id = m2.body.id;

    const mTemp = await api('POST', '/members', {
      userId: ownerAId,
      gymId: gymAId,
      body: { branchId: branchA2Id, memberCode: `M-${ts}-TMP`, firstName: 'Temp', lastName: 'Del' },
    });
    expect(mTemp.status).toBe(201);

    const mB = await api('POST', '/members', {
      userId: ownerBId,
      gymId: gymBId,
      body: { branchId: branchB1Id, memberCode: `MB-${ts}-1`, firstName: 'Rohan', lastName: 'Beta' },
    });
    expect(mB.status).toBe(201);
    memberB1Id = mB.body.id;

    // Cross-org userId blocked by trigger fn_validate_member_user_organization
    const crossOrgUser = await api('POST', '/members', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        userId: ownerBId,
        memberCode: `M-${ts}-XORG`,
        firstName: 'Cross',
        lastName: 'Org',
      },
    });
    expect(crossOrgUser.status).toBe(422);
    expect(crossOrgUser.body.code).toBe('23514');

    // Cross-gym branchId blocked by composite FK members_branchId_gymId_fkey
    const crossGymBranch = await api('POST', '/members', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchB1Id,
        memberCode: `M-${ts}-XBR`,
        firstName: 'Cross',
        lastName: 'Branch',
      },
    });
    expect(crossGymBranch.status).toBe(422);
    expect(crossGymBranch.body.code).toBe('23503');

    // Branch-restricted frontDeskA cannot create in branchA2
    const wrongBranchScope = await api('POST', '/members', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        branchId: branchA2Id,
        memberCode: `M-${ts}-SC`,
        firstName: 'Wrong',
        lastName: 'Branch',
      },
    });
    expect(wrongBranchScope.status).toBe(403);

    // MEMBER reads /members/me, blocked from /members directory
    const meRes = await api('GET', '/members/me', { userId: memberUserAId, gymId: gymAId });
    expect(meRes.status).toBe(200);
    expect(meRes.body.id).toBe(memberA1Id);

    const memberListForbidden = await api('GET', '/members', { userId: memberUserAId, gymId: gymAId });
    expect(memberListForbidden.status).toBe(403);

    // Owner A cannot read Gym B member via RLS
    const foreignRead = await api('GET', `/members/${memberB1Id}`, { userId: ownerAId, gymId: gymAId });
    expect(foreignRead.status).toBe(404);

    // Unused member delete succeeds; member with dependencies tested later
    const delUnused = await api('DELETE', `/members/${mTemp.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(delUnused.status).toBe(200);
  });

  it('Plans & PlanVersions: auto-versioning, currency checks, immutability, and role enforcement', async () => {
    const pA = await api('POST', '/plans', {
      userId: ownerAId,
      gymId: gymAId,
      body: { code: `GOLD-${ts}`, name: 'Gold Monthly' },
    });
    expect(pA.status).toBe(201);
    planAId = pA.body.id;

    // FRONT_DESK cannot create plan
    const fdForbidden = await api('POST', '/plans', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { code: 'SILVER', name: 'Silver' },
    });
    expect(fdForbidden.status).toBe(403);

    const v1 = await api('POST', `/plans/${planAId}/versions`, {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        name: 'Gold v1',
        durationDays: 30,
        price: 1500,
        currency: 'INR',
        maxFreezeDays: 10,
      },
    });
    expect(v1.status).toBe(201);
    expect(v1.body.version).toBe(1);
    expect(v1.body.price).toBe('1500.00');
    planVersion1Id = v1.body.id;

    const v2 = await api('POST', `/plans/${planAId}/versions`, {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        name: 'Gold v2',
        durationDays: 30,
        price: 1800,
        currency: 'INR',
        maxFreezeDays: 10,
      },
    });
    expect(v2.status).toBe(201);
    expect(v2.body.version).toBe(2);
    planVersion2Id = v2.body.id;

    // Invalid currency rejected cleanly
    const badCurrency = await api('POST', `/plans/${planAId}/versions`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { name: 'Bad Cur', durationDays: 30, price: 100, currency: 'AUD' },
    });
    expect(badCurrency.status).toBe(400);

    // Cannot mutate price on existing version; can retire v1
    const mutatePrice = await api('PATCH', `/plans/${planAId}/versions/${planVersion1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { price: 999 },
    });
    expect(mutatePrice.status).toBe(400);

    const retireV1 = await api('PATCH', `/plans/${planAId}/versions/${planVersion1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { isActive: false },
    });
    expect(retireV1.status).toBe(200);
    expect(retireV1.body.isActive).toBe(false);

    // Gym B creates its own plan/version for cross-gym tests
    const pB = await api('POST', '/plans', {
      userId: ownerBId,
      gymId: gymBId,
      body: { code: `BETA-${ts}`, name: 'Beta Plan' },
    });
    const vB = await api('POST', `/plans/${pB.body.id}/versions`, {
      userId: ownerBId,
      gymId: gymBId,
      body: { name: 'Beta v1', durationDays: 30, price: 2000, currency: 'INR', maxFreezeDays: 5 },
    });
    planVersionB1Id = vB.body.id;

    // MEMBER can list plans in own gym
    const memPlans = await api('GET', '/plans', { userId: memberUserAId, gymId: gymAId });
    expect(memPlans.status).toBe(200);
    expect(memPlans.body.items.some((p: any) => p.id === planAId)).toBe(true);
  });

  it('Subscriptions & Freezes: auto endDate, cross-gym/retired rejections, GIST overlap & cumulative P0001 limits', async () => {
    const startIso = '2026-12-01T00:00:00.000Z';
    const subRes = await api('POST', '/subscriptions', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        planVersionId: planVersion2Id,
        branchId: branchA1Id,
        startDate: startIso,
      },
    });
    expect(subRes.status).toBe(201);
    expect(new Date(subRes.body.endDate).toISOString()).toBe('2026-12-31T00:00:00.000Z');
    subA1Id = subRes.body.id;

    // Overlapping active/pending subscription rejected with 409
    const overlapSub = await api('POST', '/subscriptions', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        planVersionId: planVersion2Id,
        branchId: branchA1Id,
        startDate: '2026-12-15T00:00:00.000Z',
      },
    });
    expect(overlapSub.status).toBe(409);

    // Cross-branch mismatch rejected with 422
    const crossBranchSub = await api('POST', '/subscriptions', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        planVersionId: planVersion2Id,
        branchId: branchA2Id,
        startDate: '2027-02-01T00:00:00.000Z',
      },
    });
    expect(crossBranchSub.status).toBe(422);

    // Retired version rejected
    const retiredSub = await api('POST', '/subscriptions', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberId: memberA2Id, planVersionId: planVersion1Id, branchId: branchA1Id },
    });
    expect(retiredSub.status).toBe(422);

    // Cross-gym planVersion rejected by RLS
    const crossPlanSub = await api('POST', '/subscriptions', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, planVersionId: planVersionB1Id, branchId: branchA1Id },
    });
    expect(crossPlanSub.status).toBe(404);

    // Freeze 1: 6 days (Dec 2 - Dec 8) -> 201 and pushes subscription endDate by 6 days
    const f1 = await api('POST', `/subscriptions/${subA1Id}/freezes`, {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { startDate: '2026-12-02', endDate: '2026-12-08', reason: 'Travel' },
    });
    expect(f1.status).toBe(201);

    const subAfterF1 = await api('GET', `/subscriptions/${subA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(subAfterF1.status).toBe(200);
    expect(new Date(subAfterF1.body.endDate).toISOString()).toBe('2027-01-06T00:00:00.000Z');
    expect(subAfterF1.body.frozenDaysUsed).toBe(6);

    // Overlapping freeze within day budget (Dec 5 - Dec 7 = 2d, 6+2 <= 10) rejected by GIST constraint -> 409 (23P01)
    const fOverlap = await api('POST', `/subscriptions/${subA1Id}/freezes`, {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { startDate: '2026-12-05', endDate: '2026-12-07' },
    });
    expect(fOverlap.status).toBe(409);
    expect(fOverlap.body.code).toBe('23P01');

    // Cumulative overflow (6 + 6 = 12 > maxFreezeDays 10) rejected by trigger -> 422 (P0001)
    const fExceed = await api('POST', `/subscriptions/${subA1Id}/freezes`, {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { startDate: '2026-12-10', endDate: '2026-12-16' },
    });
    expect(fExceed.status).toBe(422);
    expect(fExceed.body.code).toBe('P0001');

    // Exact remaining budget (6 + 4 = 10 <= 10) succeeds -> 201 and moves endDate to 2027-01-10
    const f2 = await api('POST', `/subscriptions/${subA1Id}/freezes`, {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { startDate: '2026-12-10', endDate: '2026-12-14', reason: 'Medical' },
    });
    expect(f2.status).toBe(201);

    // Edit f2 from 4 days to 2 days (Dec 10 - Dec 12) -> endDate pulls back to 2027-01-08, then extend back to 4 days -> 2027-01-10
    const editF2 = await api('PATCH', `/subscriptions/${subA1Id}/freezes/${f2.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { endDate: '2026-12-12', reason: 'Updated Medical' },
    });
    expect(editF2.status).toBe(200);
    const subAfterEditF2 = await api('GET', `/subscriptions/${subA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(new Date(subAfterEditF2.body.endDate).toISOString()).toBe('2027-01-08T00:00:00.000Z');
    expect(subAfterEditF2.body.frozenDaysUsed).toBe(8);

    const restoreF2 = await api('PATCH', `/subscriptions/${subA1Id}/freezes/${f2.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { endDate: '2026-12-14' },
    });
    expect(restoreF2.status).toBe(200);

    // Shrinking subscription window inside existing freeze rejected -> 422 (P0001)
    const shrinkSub = await api('PATCH', `/subscriptions/${subA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { endDate: '2026-12-12T00:00:00.000Z' },
    });
    expect(shrinkSub.status).toBe(422);
    expect(shrinkSub.body.code).toBe('P0001');

    // GET /subscriptions returns planName + member summary and filters by planId & search
    const subList = await api(
      'GET',
      `/subscriptions?planId=${planAId}&search=Aarav`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(subList.status).toBe(200);
    expect(subList.body.items).toHaveLength(1);
    expect(subList.body.items[0].planName).toBe('Gold Monthly');
    expect(subList.body.items[0].memberFirstName).toBe('Aarav');
    expect(subList.body.items[0].memberLastName).toBe('Sharma');
    expect(subList.body.items[0].memberCode).toBe(`M-${ts}-1`);
    expect(subList.body.items[0].frozenDaysUsed).toBe(10);

    // GET /members returns activePlanName + activeEndDate on each row
    const membersWithSub = await api('GET', `/members?search=${encodeURIComponent(`M-${ts}-1`)}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(membersWithSub.status).toBe(200);
    const matchedMember = membersWithSub.body.items.find((m: { id: string }) => m.id === memberA1Id);
    expect(matchedMember?.activePlanName).toBe('Gold Monthly');
    expect(new Date(matchedMember?.activeEndDate).toISOString()).toBe('2027-01-10T00:00:00.000Z');

    // MEMBER reads /subscriptions/me (200), blocked from /subscriptions (403)
    const mySubs = await api('GET', '/subscriptions/me', { userId: memberUserAId, gymId: gymAId });
    expect(mySubs.status).toBe(200);
    expect(mySubs.body).toHaveLength(1);
    expect(mySubs.body[0].freezes).toHaveLength(2);

    // Deleting f2 rolls subscription endDate back by 4 days to 2027-01-06
    const delF2 = await api('DELETE', `/subscriptions/${subA1Id}/freezes/${f2.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(delF2.status).toBe(200);
    const subAfterDelF2 = await api('GET', `/subscriptions/${subA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(new Date(subAfterDelF2.body.endDate).toISOString()).toBe('2027-01-06T00:00:00.000Z');
    expect(subAfterDelF2.body.frozenDaysUsed).toBe(6);

    const listSubsForbidden = await api('GET', '/subscriptions', {
      userId: memberUserAId,
      gymId: gymAId,
    });
    expect(listSubsForbidden.status).toBe(403);

    // Used planVersion and used member cannot be deleted (409 / 23001)
    const delUsedVersion = await api('DELETE', `/plans/${planAId}/versions/${planVersion2Id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(delUsedVersion.status).toBe(409);
    expect(delUsedVersion.body.code).toBe('23001');

    const delUsedMember = await api('DELETE', `/members/${memberA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(delUsedMember.status).toBe(409);
    expect(delUsedMember.body.code).toBe('23001');
  });

  it('Trainers, Specialties, Certifications & Assignments: cross-org blocked, active unique enforced, RESTRICT delete', async () => {
    const specRes = await api('POST', '/specialties', {
      userId: superAdminId,
      body: { name: `Strength-${ts}` },
    });
    expect(specRes.status).toBe(201);
    specialtyId = specRes.body.id;

    const trA = await api('POST', '/trainers', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        userId: trainerUserAId,
        trainerCode: `TR-${ts}-1`,
        firstName: 'Vikram',
        lastName: 'Rao',
      },
    });
    expect(trA.status).toBe(201);
    trainerA1Id = trA.body.id;

    // Cross-org trainer userId rejected (422, 23514)
    const crossTrainerUser = await api('POST', '/trainers', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        userId: ownerBId,
        trainerCode: `TR-${ts}-X`,
        firstName: 'Bad',
        lastName: 'Trainer',
      },
    });
    expect(crossTrainerUser.status).toBe(422);
    expect(crossTrainerUser.body.code).toBe('23514');

    const trB = await api('POST', '/trainers', {
      userId: ownerBId,
      gymId: gymBId,
      body: { trainerCode: `TRB-${ts}-1`, firstName: 'Beta', lastName: 'Coach' },
    });
    expect(trB.status).toBe(201);
    trainerB1Id = trB.body.id;

    // Certification invalid dates -> 422 (23514), valid -> 201
    const badCert = await api('POST', `/trainers/${trainerA1Id}/certifications`, {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        certificationName: 'ACE PT',
        issuedAt: '2026-06-01T00:00:00.000Z',
        expiresAt: '2026-01-01T00:00:00.000Z',
      },
    });
    expect(badCert.status).toBe(422);
    expect(badCert.body.code).toBe('23514');

    const okCert = await api('POST', `/trainers/${trainerA1Id}/certifications`, {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        certificationName: 'ACE PT',
        issuingOrganization: 'ACE',
        issuedAt: '2025-01-01T00:00:00.000Z',
        expiresAt: '2028-01-01T00:00:00.000Z',
      },
    });
    expect(okCert.status).toBe(201);

    const linkSpec = await api('POST', `/trainers/${trainerA1Id}/specialties`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { specialtyId },
    });
    expect(linkSpec.status).toBe(201);

    // Edit certification details -> 200; duplicate cert name+issuedAt -> 409
    const editCert = await api(
      'PATCH',
      `/trainers/${trainerA1Id}/certifications/${okCert.body.id}`,
      {
        userId: ownerAId,
        gymId: gymAId,
        body: { issuingOrganization: 'ACE International' },
      },
    );
    expect(editCert.status).toBe(200);
    expect(editCert.body.issuingOrganization).toBe('ACE International');

    const dupCert = await api('POST', `/trainers/${trainerA1Id}/certifications`, {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        certificationName: 'ACE PT',
        issuedAt: '2025-01-01T00:00:00.000Z',
        expiresAt: '2028-01-01T00:00:00.000Z',
      },
    });
    expect(dupCert.status).toBe(409);

    // Trainer assignment
    const assignOk = await api('POST', '/trainer-assignments', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { trainerId: trainerA1Id, memberId: memberA1Id },
    });
    expect(assignOk.status).toBe(201);
    expect(assignOk.body.trainerFirstName).toBe('Vikram');
    expect(assignOk.body.memberFirstName).toBe('Aarav');
    assignmentA1Id = assignOk.body.id;

    // GET /trainers returns activeAssignmentCount, specialties names, nextCertExpiry & filters
    const listTrainers = await api(
      'GET',
      `/trainers?search=Vikram&status=ACTIVE&specialtyId=${specialtyId}`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(listTrainers.status).toBe(200);
    expect(listTrainers.body.items).toHaveLength(1);
    expect(listTrainers.body.items[0].activeAssignmentCount).toBe(1);
    expect(listTrainers.body.items[0].specialties).toEqual([`Strength-${ts}`]);
    expect(new Date(listTrainers.body.items[0].nextCertExpiry).toISOString()).toBe(
      '2028-01-01T00:00:00.000Z',
    );

    // GET /trainer-assignments returns enriched trainer/member fields & supports trainerId/memberId/status/search
    const listAssignments = await api(
      'GET',
      `/trainer-assignments?trainerId=${trainerA1Id}&memberId=${memberA1Id}&status=ACTIVE&search=Aarav`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(listAssignments.status).toBe(200);
    expect(listAssignments.body.items).toHaveLength(1);
    expect(listAssignments.body.items[0].trainerFirstName).toBe('Vikram');
    expect(listAssignments.body.items[0].trainerCode).toBe(`TR-${ts}-1`);
    expect(listAssignments.body.items[0].memberFirstName).toBe('Aarav');
    expect(listAssignments.body.items[0].memberCode).toBe(`M-${ts}-1`);

    // Duplicate ACTIVE assignment for same (trainer, member) -> 409 (23505)
    const assignDup = await api('POST', '/trainer-assignments', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { trainerId: trainerA1Id, memberId: memberA1Id },
    });
    expect(assignDup.status).toBe(409);
    expect(assignDup.body.code).toBe('23505');

    // Cross-gym assignment blocked
    const assignCross = await api('POST', '/trainer-assignments', {
      userId: ownerAId,
      gymId: gymAId,
      body: { trainerId: trainerB1Id, memberId: memberA1Id },
    });
    expect(assignCross.status).toBe(404);

    // Trainer sees /trainer-assignments/me
    const myAssigns = await api('GET', '/trainer-assignments/me', {
      userId: trainerUserAId,
      gymId: gymAId,
    });
    expect(myAssigns.status).toBe(200);
    expect(myAssigns.body.some((a: any) => a.id === assignmentA1Id)).toBe(true);

    // Trainer with assignment cannot be deleted -> 409 (23001)
    const delUsedTrainer = await api('DELETE', `/trainers/${trainerA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(delUsedTrainer.status).toBe(409);
    expect(delUsedTrainer.body.code).toBe('23001');
  });

  it('Devices & Attendance: secret never leaked on GET, single open check-in, branch/device FK, and durationMinutes', async () => {
    const devRes = await api('POST', '/devices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        name: 'Front Turnstile 01',
        deviceType: 'BIOMETRIC_GATE',
        identifier: `GATE-${ts}-01`,
        webhookPath: `gate-${ts}`,
      },
    });
    expect(devRes.status).toBe(201);
    expect(typeof devRes.body.webhookSecret).toBe('string');
    expect(devRes.body.webhookSecret.length).toBeGreaterThanOrEqual(32);
    expect(devRes.body.hasWebhookSecret).toBe(true);
    deviceA1Id = devRes.body.id;

    // Cross-gym branch blocked
    const crossDev = await api('POST', '/devices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchB1Id,
        name: 'Bad',
        deviceType: 'QR',
        identifier: `BAD-${ts}`,
      },
    });
    expect(crossDev.status).toBe(404);

    // GET /devices & GET /devices/:id must NEVER leak webhookSecret
    const devList = await api('GET', '/devices', { userId: ownerAId, gymId: gymAId });
    expect(devList.status).toBe(200);
    expect(devList.body.items[0].webhookSecret).toBeUndefined();
    expect(devList.body.items[0].hasWebhookSecret).toBe(true);

    const devOne = await api('GET', `/devices/${deviceA1Id}`, { userId: ownerAId, gymId: gymAId });
    expect(devOne.status).toBe(200);
    expect(devOne.body.webhookSecret).toBeUndefined();

    // Rotate secret returns new secret once
    const rot = await api('POST', `/devices/${deviceA1Id}/rotate-secret`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(rot.status).toBe(201);
    expect(rot.body.webhookSecret).not.toBe(devRes.body.webhookSecret);

    // Check-in memberA1 at branchA1 with deviceA1
    const tIn = '2026-11-25T10:00:00.000Z';
    const checkIn1 = await api('POST', '/attendance/check-in', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA1Id,
        branchId: branchA1Id,
        deviceId: deviceA1Id,
        method: 'BIOMETRIC',
        checkInTime: tIn,
      },
    });
    expect(checkIn1.status).toBe(201);
    expect(checkIn1.body.durationMinutes).toBeNull();

    // Concurrent/duplicate open check-in blocked -> 409 (23505)
    const checkInDup = await api('POST', '/attendance/check-in', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, branchId: branchA1Id },
    });
    expect(checkInDup.status).toBe(409);
    expect(checkInDup.body.code).toBe('23505');

    // Wrong-branch device blocked by composite FK (deviceId, branchId) -> 422 (23503)
    const wrongDeviceBranch = await api('POST', '/attendance/check-in', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA2Id, branchId: branchA2Id, deviceId: deviceA1Id },
    });
    expect(wrongDeviceBranch.status).toBe(422);
    expect(wrongDeviceBranch.body.code).toBe('23503');

    // Branch-scoped frontDeskA blocked on branchA2
    const fdBranchBlocked = await api('POST', '/attendance/check-in', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberId: memberA2Id, branchId: branchA2Id },
    });
    expect(fdBranchBlocked.status).toBe(403);

    // Check-out earlier than checkInTime rejected -> 422 (23514)
    const badCheckOut = await api('POST', '/attendance/check-out', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, checkOutTime: '2026-11-25T09:50:00.000Z' },
    });
    expect(badCheckOut.status).toBe(422);
    expect(badCheckOut.body.code).toBe('23514');

    // Valid check-out (+45 min) -> PostgreSQL computes durationMinutes = 45
    const checkOutOk = await api('POST', '/attendance/check-out', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, checkOutTime: '2026-11-25T10:45:00.000Z' },
    });
    expect(checkOutOk.status).toBe(201);
    expect(checkOutOk.body.durationMinutes).toBe(45);

    // Re-check-in after check-out works
    const checkInAgain = await api('POST', '/attendance/check-in', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, branchId: branchA1Id, checkInTime: '2026-11-25T11:00:00.000Z' },
    });
    expect(checkInAgain.status).toBe(201);

    // MEMBER views /attendance/me, blocked on /attendance
    const myAtt = await api('GET', '/attendance/me', { userId: memberUserAId, gymId: gymAId });
    expect(myAtt.status).toBe(200);
    expect(myAtt.body).toHaveLength(2);

    const listAttForbidden = await api('GET', '/attendance', {
      userId: memberUserAId,
      gymId: gymAId,
    });
    expect(listAttForbidden.status).toBe(403);

    // Deleting device preserves attendance record with deviceId = null (ON DELETE SET NULL)
    const delDev = await api('DELETE', `/devices/${deviceA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(delDev.status).toBe(200);

    const preservedRec = await api('GET', `/attendance/${checkIn1.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(preservedRec.status).toBe(200);
    expect(preservedRec.body.deviceId).toBeNull();
    expect(preservedRec.body.deviceName).toBeNull();
    expect(preservedRec.body.memberFirstName).toBe('Aarav');
    expect(preservedRec.body.memberLastName).toBe('Sharma');
    expect(preservedRec.body.memberCode).toBe(`M-${ts}-1`);
    expect(preservedRec.body.branchName).toBeTruthy();

    // Enriched attendance list + memberCode/search filters + today-summary + notes edit RBAC
    const manualInToday = await api('POST', '/attendance/check-in', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: {
        memberId: memberA2Id,
        branchId: branchA1Id,
        method: 'MANUAL',
        notes: 'Front desk greeting',
      },
    });
    expect(manualInToday.status).toBe(201);
    expect(manualInToday.body.deviceName).toBeNull();
    expect(manualInToday.body.memberFirstName).toBe('Diya');

    // Member lookup exposes openCheckInTime + subscription status fields
    const memberLookup = await api('GET', `/members?search=Diya`, {
      userId: frontDeskAId,
      gymId: gymAId,
    });
    expect(memberLookup.status).toBe(200);
    const diyaRow = memberLookup.body.items.find((m: { id: string }) => m.id === memberA2Id);
    expect(diyaRow).toBeTruthy();
    expect(diyaRow.openCheckInTime).toBeTruthy();
    expect(diyaRow.activeSubscriptionStatus).toBeNull();

    const attFilterByCode = await api(
      'GET',
      `/attendance?memberCode=${encodeURIComponent(`M-${ts}-2`)}`,
      { userId: ownerAId, gymId: gymAId },
    );
    expect(attFilterByCode.status).toBe(200);
    expect(attFilterByCode.body.items).toHaveLength(1);
    expect(attFilterByCode.body.items[0].memberFirstName).toBe('Diya');

    const summaryBeforeOut = await api('GET', `/attendance/today-summary?branchId=${branchA1Id}`, {
      userId: frontDeskAId,
      gymId: gymAId,
    });
    expect(summaryBeforeOut.status).toBe(200);
    expect(summaryBeforeOut.body.totalCheckInsToday).toBeGreaterThanOrEqual(1);
    expect(summaryBeforeOut.body.currentlyInside).toBeGreaterThanOrEqual(2);

    const memberSummaryForbidden = await api('GET', '/attendance/today-summary', {
      userId: memberUserAId,
      gymId: gymAId,
    });
    expect(memberSummaryForbidden.status).toBe(403);

    const fdNotesForbidden = await api('PATCH', `/attendance/${manualInToday.body.id}`, {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { notes: 'Unauthorized edit' },
    });
    expect(fdNotesForbidden.status).toBe(403);

    const ownerNotesOk = await api('PATCH', `/attendance/${manualInToday.body.id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { notes: 'Updated desk note' },
    });
    expect(ownerNotesOk.status).toBe(200);
    expect(ownerNotesOk.body.notes).toBe('Updated desk note');

    const manualOutToday = await api('POST', '/attendance/check-out', {
      userId: frontDeskAId,
      gymId: gymAId,
      body: { memberId: memberA2Id },
    });
    expect(manualOutToday.status).toBe(201);
  });
});
