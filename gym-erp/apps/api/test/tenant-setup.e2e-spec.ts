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
import { AuditLogsModule } from '../src/modules/audit-logs/audit-logs.module';
import { BranchesModule } from '../src/modules/branches/branches.module';
import { GymAccessModule } from '../src/modules/gym-access/gym-access.module';
import { GymsModule } from '../src/modules/gyms/gyms.module';
import { MembersModule } from '../src/modules/members/members.module';
import { OrganizationsModule } from '../src/modules/organizations/organizations.module';
import { UsersModule } from '../src/modules/users/users.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 2: Tenant Setup & Audit E2E (gym_app_user + RLS + Roles)', () => {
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
  let gymAId: string;
  let gymBId: string;
  let branchA1Id: string;
  let branchA2Id: string;
  let branchB1Id: string;
  let staffAId: string;
  let ownerAAccessId: string;
  let staffAccessId: string;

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
        email: `superadmin-ts-${ts}@test.com`,
        name: 'Platform SuperAdmin',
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
        MembersModule,
        UsersModule,
        GymAccessModule,
      ],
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
      const userIds = [superAdminId, ownerAId, ownerBId, staffAId].filter(Boolean);

      await adminClient.$executeRawUnsafe(`ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;`);
      if (orgIds.length > 0) {
        await adminClient.auditLog.deleteMany({
          where: {
            OR: [
              { organizationId: { in: orgIds } },
              ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
            ],
          },
        });
      }
      await adminClient.$executeRawUnsafe(`ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;`);

      if (gymIds.length > 0) {
        await adminClient.member.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.userGymAccess.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.branch.deleteMany({ where: { gymId: { in: gymIds } } });
        await adminClient.memberInvoiceSequence.deleteMany({ where: { gymId: { in: gymIds } } });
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

  it('Organizations: SUPER_ADMIN creates Org A & Org B, updates Org A, and non-superadmin is blocked', async () => {
    const orgARes = await api('POST', '/organizations', {
      userId: superAdminId,
      body: { name: 'Tenant Org A', slug: `t-org-a-${ts}`, email: `t-org-a-${ts}@test.com` },
    });
    expect(orgARes.status).toBe(201);
    orgAId = orgARes.body.id;

    const orgBRes = await api('POST', '/organizations', {
      userId: superAdminId,
      body: { name: 'Tenant Org B', slug: `t-org-b-${ts}`, email: `t-org-b-${ts}@test.com` },
    });
    expect(orgBRes.status).toBe(201);
    orgBId = orgBRes.body.id;

    const updOrg = await api('PATCH', `/organizations/${orgAId}`, {
      userId: superAdminId,
      body: { phone: '+91-9999999999', status: 'ACTIVE' },
    });
    expect(updOrg.status).toBe(200);
    expect(updOrg.body.phone).toBe('+91-9999999999');

    // Create Org A and Org B owner users as SUPER_ADMIN
    const ownARes = await api('POST', '/users/platform', {
      userId: superAdminId,
      body: { organizationId: orgAId, email: `owner-a-${ts}@test.com`, name: 'Owner A' },
    });
    expect(ownARes.status).toBe(201);
    ownerAId = ownARes.body.id;

    const ownBRes = await api('POST', '/users/platform', {
      userId: superAdminId,
      body: { organizationId: orgBId, email: `owner-b-${ts}@test.com`, name: 'Owner B' },
    });
    expect(ownBRes.status).toBe(201);
    ownerBId = ownBRes.body.id;

    // Non-superadmin blocked from platform org endpoints, but can read own org via RLS
    const forbiddenOrgCreate = await api('POST', '/organizations', {
      userId: ownerAId,
      body: { name: 'Rogue', slug: `rogue-${ts}`, email: `rogue-${ts}@test.com` },
    });
    expect(forbiddenOrgCreate.status).toBe(403);

    const forbiddenOrgList = await api('GET', '/organizations', { userId: ownerAId });
    expect(forbiddenOrgList.status).toBe(403);

    const ownOrg = await api('GET', '/organizations/current', { userId: ownerAId });
    expect(ownOrg.status).toBe(200);
    expect(ownOrg.body.id).toBe(orgAId);
  });

  it('Gyms: SUPER_ADMIN provisions Gym A & B; OWNER reads/updates profile as gym_app_user while restricted fields are blocked', async () => {
    const gARes = await api('POST', '/gyms', {
      userId: superAdminId,
      body: { organizationId: orgAId, name: 'Iron Gym A', slug: `iron-gym-a-${ts}`, ownerUserId: ownerAId },
    });
    expect(gARes.status).toBe(201);
    gymAId = gARes.body.id;

    const gBRes = await api('POST', '/gyms', {
      userId: superAdminId,
      body: { organizationId: orgBId, name: 'Titan Gym B', slug: `titan-gym-b-${ts}`, ownerUserId: ownerBId },
    });
    expect(gBRes.status).toBe(201);
    gymBId = gBRes.body.id;

    // Cross-org owner assignment rejected cleanly (422)
    const crossOwnerGym = await api('POST', '/gyms', {
      userId: superAdminId,
      body: { organizationId: orgAId, name: 'Bad Owner Gym', slug: `bad-own-${ts}`, ownerUserId: ownerBId },
    });
    expect(crossOwnerGym.status).toBe(422);

    // Owner A lists accessible gyms and reads Gym A
    const listRes = await api('GET', '/gyms', { userId: ownerAId });
    expect(listRes.status).toBe(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].gymId).toBe(gymAId);

    const crossRead = await api('GET', `/gyms/${gymBId}`, { userId: ownerAId, gymId: gymAId });
    expect(crossRead.status).toBe(403);

    // Whitelist rejects status in profile DTO; allowed profile columns succeed as gym_app_user
    const statusInProfile = await api('PATCH', `/gyms/${gymAId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { status: 'ACTIVE' },
    });
    expect(statusInProfile.status).toBe(400);

    const updProfile = await api('PATCH', `/gyms/${gymAId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { name: 'Iron Gym A Flagship', timezone: 'Asia/Kolkata' },
    });
    expect(updProfile.status).toBe(200);
    expect(updProfile.body.name).toBe('Iron Gym A Flagship');

    const updStatus = await api('PATCH', `/gyms/${gymAId}/status`, {
      userId: superAdminId,
      body: { status: 'ACTIVE' },
    });
    expect(updStatus.status).toBe(200);
    expect(updStatus.body.status).toBe('ACTIVE');
  });

  it('Branches: full CRUD in gym_app_user RLS scope, strict pass-by-ID DTO, RESTRICT delete enforcement', async () => {
    const b1 = await api('POST', '/branches', {
      userId: ownerAId,
      gymId: gymAId,
      body: { name: 'Main Floor', slug: `main-floor-${ts}`, address: 'Block A' },
    });
    expect(b1.status).toBe(201);
    branchA1Id = b1.body.id;

    const b2 = await api('POST', '/branches', {
      userId: ownerAId,
      gymId: gymAId,
      body: { name: 'Rooftop Studio', slug: `rooftop-${ts}` },
    });
    expect(b2.status).toBe(201);
    branchA2Id = b2.body.id;

    const bB = await api('POST', '/branches', {
      userId: ownerBId,
      gymId: gymBId,
      body: { name: 'Beta Downtown', slug: `beta-dt-${ts}` },
    });
    expect(bB.status).toBe(201);
    branchB1Id = bB.body.id;

    // Body spoofing gymId rejected by ValidationPipe forbidNonWhitelisted
    const spoofGymId = await api('POST', '/branches', {
      userId: ownerAId,
      gymId: gymAId,
      body: { name: 'Spoof', slug: `spoof-${ts}`, gymId: gymBId },
    });
    expect(spoofGymId.status).toBe(400);

    // Owner A sees ONLY Gym A branches, 404 for Branch B1
    const listA = await api('GET', '/branches', { userId: ownerAId, gymId: gymAId });
    expect(listA.status).toBe(200);
    expect(listA.body).toHaveLength(2);
    expect(listA.body.every((b: any) => b.gymId === gymAId)).toBe(true);

    const readForeignBranch = await api('GET', `/branches/${branchB1Id}`, { userId: ownerAId, gymId: gymAId });
    expect(readForeignBranch.status).toBe(404);

    // Delete unused branch succeeds; deleting branch referenced by a member fails 422 (23503)
    const delUnused = await api('DELETE', `/branches/${branchA2Id}`, { userId: ownerAId, gymId: gymAId });
    expect(delUnused.status).toBe(200);

    await adminClient.member.create({
      data: { gymId: gymAId, branchId: branchA1Id, memberCode: `MEM-HOLD-${ts}`, firstName: 'Hold', lastName: 'Branch' },
    });
    const delInUse = await api('DELETE', `/branches/${branchA1Id}`, { userId: ownerAId, gymId: gymAId });
    expect(delInUse.status).toBe(409);
    expect(delInUse.body.code).toBe('23001');
  });

  it('Users & GymAccess: cross-org & cross-gym access rejected, role checks enforced, self-revoke blocked, INACTIVE enforced', async () => {
    // Owner A creates Staff A inside Org A
    const staffRes = await api('POST', '/users', {
      userId: ownerAId,
      gymId: gymAId,
      body: { email: `staff-a-${ts}@test.com`, name: 'Coach A' },
    });
    expect(staffRes.status).toBe(201);
    expect(staffRes.body.organizationId).toBe(orgAId);
    expect(staffRes.body.platformRole).toBe('USER');
    staffAId = staffRes.body.id;

    // Org user directory isolated by users_select RLS (does not see Owner B or SuperAdmin)
    const orgUsers = await api('GET', '/users', { userId: ownerAId, gymId: gymAId });
    expect(orgUsers.status).toBe(200);
    expect(orgUsers.body.map((u: any) => u.id).sort()).toEqual([ownerAId, staffAId].sort());

    // Self profile update via gym_app_user column grants
    const updMe = await api('PATCH', '/users/me', {
      userId: staffAId,
      body: { name: 'Coach A Updated' },
    });
    expect(updMe.status).toBe(200);
    expect(updMe.body.name).toBe('Coach A Updated');

    // Cross-org grant (Owner B from Org B into Gym A) rejected by trigger (422)
    const crossOrgGrant = await api('POST', '/gym-access', {
      userId: ownerAId,
      gymId: gymAId,
      body: { userId: ownerBId, role: 'MANAGER' },
    });
    expect(crossOrgGrant.status).toBe(422);
    expect(crossOrgGrant.body.code).toBe('23514');

    // Cross-gym branch grant (Branch B1 in Gym A) rejected by composite FK (422)
    const crossBranchGrant = await api('POST', '/gym-access', {
      userId: ownerAId,
      gymId: gymAId,
      body: { userId: staffAId, branchId: branchB1Id, role: 'TRAINER' },
    });
    expect(crossBranchGrant.status).toBe(422);
    expect(crossBranchGrant.body.code).toBe('23503');

    // Valid grant for Staff A on Branch A1
    const grantOk = await api('POST', '/gym-access', {
      userId: ownerAId,
      gymId: gymAId,
      body: { userId: staffAId, branchId: branchA1Id, role: 'TRAINER' },
    });
    expect(grantOk.status).toBe(201);
    staffAccessId = grantOk.body.id;

    // Staff A (TRAINER) cannot create a branch (403) or grant access (403)
    const trainerBranchForbidden = await api('POST', '/branches', {
      userId: staffAId,
      gymId: gymAId,
      body: { name: 'No Perm', slug: `no-perm-${ts}` },
    });
    expect(trainerBranchForbidden.status).toBe(403);

    const trainerAccessForbidden = await api('POST', '/gym-access', {
      userId: staffAId,
      gymId: gymAId,
      body: { userId: ownerAId, role: 'MANAGER' },
    });
    expect(trainerAccessForbidden.status).toBe(403);

    // Owner A upgrades Staff A to MANAGER gym-wide
    const updAccess = await api('PATCH', `/gym-access/${staffAccessId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { branchId: null, role: 'MANAGER' },
    });
    expect(updAccess.status).toBe(200);
    expect(updAccess.body.role).toBe('MANAGER');

    // Duplicate gym-wide access grant rejected (409)
    const dupAccess = await api('POST', '/gym-access', {
      userId: ownerAId,
      gymId: gymAId,
      body: { userId: staffAId, role: 'TRAINER' },
    });
    expect(dupAccess.status).toBe(409);
    expect(dupAccess.body.code).toBe('23505');

    // Find Owner A access ID and verify self-revoke is blocked
    const accesses = await api('GET', '/gym-access', { userId: ownerAId, gymId: gymAId });
    expect(accesses.status).toBe(200);
    ownerAAccessId = accesses.body.find((a: any) => a.userId === ownerAId).id;

    const selfRevoke = await api('DELETE', `/gym-access/${ownerAAccessId}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(selfRevoke.status).toBe(400);

    // Revoke Staff A access cleanly
    const revokeStaff = await api('DELETE', `/gym-access/${staffAccessId}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(revokeStaff.status).toBe(200);

    // Deactivate Staff A and verify AuthGuard blocks them (403)
    const inactivate = await api('PATCH', `/users/${staffAId}/status`, {
      userId: superAdminId,
      body: { status: 'INACTIVE' },
    });
    expect(inactivate.status).toBe(200);
    expect(inactivate.body.disabledAt).not.toBeNull();

    const blockedInactive = await api('GET', '/auth/me', { userId: staffAId });
    expect(blockedInactive.status).toBe(403);
  });

  it('AuditLogs: lists immutable gym audit events isolated by gym_app_user RLS', async () => {
    const logsA = await api('GET', '/audit-logs?limit=50', { userId: ownerAId, gymId: gymAId });
    expect(logsA.status).toBe(200);
    const actionsA = logsA.body.items.map((x: any) => x.action);
    expect(actionsA).toEqual(
      expect.arrayContaining([
        'GYM_CREATED',
        'GYM_PROFILE_UPDATED',
        'GYM_STATUS_UPDATED',
        'BRANCH_CREATED',
        'BRANCH_DELETED',
        'USER_CREATED',
        'GYM_ACCESS_GRANTED',
        'GYM_ACCESS_UPDATED',
        'GYM_ACCESS_REVOKED',
      ]),
    );
    expect(logsA.body.items.every((x: any) => x.gymId === gymAId)).toBe(true);
  });

  it('Branches, Staff & AuditLogs Step 8: counts, filters, self-downgrade block, cross-org email 409, and user/date audit filters', async () => {
    const tempBranchRes = await api('POST', '/branches', {
      userId: ownerAId,
      gymId: gymAId,
      body: { name: 'North Desk Branch', slug: `north-desk-${ts}`, address: 'Indiranagar' },
    });
    expect(tempBranchRes.status).toBe(201);
    const tempBranchId = tempBranchRes.body.id;

    // Duplicate branch name (case-insensitive) returns friendly 409
    const dupBranchName = await api('POST', '/branches', {
      userId: ownerAId,
      gymId: gymAId,
      body: { name: 'north desk branch', slug: `north-desk-dup-${ts}` },
    });
    expect(dupBranchName.status).toBe(409);

    const branchList = await api('GET', '/branches?search=North%20Desk&status=ACTIVE', {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(branchList.status).toBe(200);
    expect(branchList.body).toHaveLength(1);
    expect(branchList.body[0]).toMatchObject({
      id: tempBranchId,
      memberCount: 0,
      staffCount: 0,
      trainerCount: 0,
    });

    const allBranches = await api('GET', '/branches', { userId: ownerAId, gymId: gymAId });
    const mainBranchRow = allBranches.body.find((b: any) => b.id === branchA1Id);
    expect(mainBranchRow.memberCount).toBeGreaterThanOrEqual(1);

    // Cross-org duplicate email rejected with friendly 409
    const crossOrgEmailRes = await api('POST', '/users', {
      userId: ownerAId,
      gymId: gymAId,
      body: { email: `owner-b-${ts}@test.com`, name: 'Duplicate Other Org' },
    });
    expect(crossOrgEmailRes.status).toBe(409);

    const tempUserRes = await api('POST', '/users', {
      userId: ownerAId,
      gymId: gymAId,
      body: { email: `temp-trainer-${ts}@test.com`, name: 'Temp Trainer Staff' },
    });
    expect(tempUserRes.status).toBe(201);
    const tempUserId = tempUserRes.body.id;

    try {
      const tempGrant = await api('POST', '/gym-access', {
        userId: ownerAId,
        gymId: gymAId,
        body: { userId: tempUserId, branchId: tempBranchId, role: 'TRAINER' },
      });
      expect(tempGrant.status).toBe(201);
      expect(tempGrant.body).toMatchObject({
        userName: 'Temp Trainer Staff',
        userEmail: `temp-trainer-${ts}@test.com`,
        userStatus: 'ACTIVE',
        branchName: 'North Desk Branch',
        role: 'TRAINER',
      });

      const branchAfterGrant = await api('GET', `/branches/${tempBranchId}`, {
        userId: ownerAId,
        gymId: gymAId,
      });
      expect(branchAfterGrant.status).toBe(200);
      expect(branchAfterGrant.body).toMatchObject({
        memberCount: 0,
        staffCount: 1,
        trainerCount: 1,
      });

      const accessList = await api('GET', '/gym-access', { userId: ownerAId, gymId: gymAId });
      expect(accessList.status).toBe(200);
      const ownerRow = accessList.body.find((a: any) => a.id === ownerAAccessId);
      expect(ownerRow).toMatchObject({ branchName: null, role: 'OWNER' });

      // OWNER cannot downgrade own OWNER access
      const selfDowngrade = await api('PATCH', `/gym-access/${ownerAAccessId}`, {
        userId: ownerAId,
        gymId: gymAId,
        body: { role: 'MANAGER' },
      });
      expect(selfDowngrade.status).toBe(400);
      expect(selfDowngrade.body.message).toBe('An OWNER cannot downgrade their own OWNER access.');

      const filteredUsers = await api('GET', '/users?search=Temp%20Trainer&role=TRAINER', {
        userId: ownerAId,
        gymId: gymAId,
      });
      expect(filteredUsers.status).toBe(200);
      expect(filteredUsers.body.map((u: any) => u.id)).toEqual([tempUserId]);

      // Nullable clearing on gym profile returns GymViewDto
      const clearDesc = await api('PATCH', `/gyms/${gymAId}`, {
        userId: ownerAId,
        gymId: gymAId,
        body: { description: null, logoUrl: null },
      });
      expect(clearDesc.status).toBe(200);
      expect(clearDesc.body.description).toBeNull();

      // Audit logs userName + userId + date range filtering + invalid range check
      const fromIso = new Date(Date.now() - 3600_000).toISOString();
      const toIso = new Date(Date.now() + 60_000).toISOString();
      const filteredLogs = await api(
        'GET',
        `/audit-logs?userId=${ownerAId}&from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
        { userId: ownerAId, gymId: gymAId },
      );
      expect(filteredLogs.status).toBe(200);
      expect(filteredLogs.body.items.length).toBeGreaterThan(0);
      expect(filteredLogs.body.items.every((x: any) => x.userId === ownerAId)).toBe(true);
      expect(typeof filteredLogs.body.items[0].userName).toBe('string');

      const badRangeLogs = await api(
        'GET',
        `/audit-logs?from=${encodeURIComponent(toIso)}&to=${encodeURIComponent(fromIso)}`,
        { userId: ownerAId, gymId: gymAId },
      );
      expect(badRangeLogs.status).toBe(400);

      await api('DELETE', `/gym-access/${tempGrant.body.id}`, {
        userId: ownerAId,
        gymId: gymAId,
      });
      await api('DELETE', `/branches/${tempBranchId}`, {
        userId: ownerAId,
        gymId: gymAId,
      });
    } finally {
      await adminClient.user.deleteMany({ where: { id: tempUserId } });
    }
  });

  it('Suspended Gym: blocks GET /members with 403 while SUPER_ADMIN can still update PATCH /gyms/:gymId/status', async () => {
    const activeMembers = await api('GET', '/members', { userId: ownerAId, gymId: gymAId });
    expect(activeMembers.status).toBe(200);

    const suspendRes = await api('PATCH', `/gyms/${gymAId}/status`, {
      userId: superAdminId,
      body: { status: 'SUSPENDED', reason: 'Billing verification hold' },
    });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.status).toBe('SUSPENDED');

    const blockedMembers = await api('GET', '/members', { userId: ownerAId, gymId: gymAId });
    expect(blockedMembers.status).toBe(403);
    expect(blockedMembers.body.message).toBe('This gym is suspended. Please contact support.');

    const reactivateRes = await api('PATCH', `/gyms/${gymAId}/status`, {
      userId: superAdminId,
      body: { status: 'ACTIVE' },
    });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.status).toBe('ACTIVE');

    const restoredMembers = await api('GET', '/members', { userId: ownerAId, gymId: gymAId });
    expect(restoredMembers.status).toBe(200);
  });
});
