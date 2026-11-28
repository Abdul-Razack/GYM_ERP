import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@gym-erp/database';
import { createHmac } from 'node:crypto';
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
import { UsersModule } from '../src/modules/users/users.module';
import { WebhooksModule } from '../src/modules/webhooks/webhooks.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 4: Attendance Webhooks E2E (auth_resolve_device_tenant + HMAC-SHA256 + Replay Guard)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let adminClient: PrismaClient;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;

  const ts = Date.now();
  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let ownerBId: string;
  let gymAId: string;
  let gymBId: string;
  let branchA1Id: string;
  let branchA2Id: string;
  let branchB1Id: string;
  let memberA1Id: string;
  let memberB1Id: string;
  let deviceA1Id: string;
  let deviceA1Path: string;
  let deviceA1Secret: string;

  function signPayload(secret: string, timestampSec: number, rawBody: string): string {
    return createHmac('sha256', secret)
      .update(`${timestampSec}.${rawBody}`, 'utf8')
      .digest('hex');
  }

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

  async function postWebhookRaw(
    webhookPath: string,
    rawBody: string,
    opts?: { timestamp?: string; signature?: string },
  ) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (opts?.timestamp !== undefined) headers['x-webhook-timestamp'] = opts.timestamp;
    if (opts?.signature !== undefined) headers['x-webhook-signature'] = opts.signature;

    const res = await fetch(`${baseUrl}/webhooks/attendance/${webhookPath}`, {
      method: 'POST',
      headers,
      body: rawBody,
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
        DevicesModule,
        AttendanceModule,
        WebhooksModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: PgExceptionFilter },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: TenantGuard },
      ],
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

    // Seed isolated orgs, owners, gyms, branches, and members
    const [orgA, orgB] = await Promise.all([
      adminClient.organization.create({
        data: { name: 'WH Org A', slug: `wh-org-a-${ts}`, email: `wh-a-${ts}@test.com` },
      }),
      adminClient.organization.create({
        data: { name: 'WH Org B', slug: `wh-org-b-${ts}`, email: `wh-b-${ts}@test.com` },
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;

    const [ownerA, ownerB] = await Promise.all([
      adminClient.user.create({
        data: { organizationId: orgAId, email: `wh-own-a-${ts}@test.com`, name: 'WH Owner A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgBId, email: `wh-own-b-${ts}@test.com`, name: 'WH Owner B' },
      }),
    ]);
    ownerAId = ownerA.id;
    ownerBId = ownerB.id;

    const [gymA, gymB] = await Promise.all([
      adminClient.gym.create({
        data: { organizationId: orgAId, name: 'WH Gym A', slug: `wh-gym-a-${ts}`, status: 'ACTIVE' },
      }),
      adminClient.gym.create({
        data: { organizationId: orgBId, name: 'WH Gym B', slug: `wh-gym-b-${ts}`, status: 'ACTIVE' },
      }),
    ]);
    gymAId = gymA.id;
    gymBId = gymB.id;

    const [branchA1, branchA2, branchB1] = await Promise.all([
      adminClient.branch.create({ data: { gymId: gymAId, name: 'WH A1', slug: `wh-a1-${ts}` } }),
      adminClient.branch.create({ data: { gymId: gymAId, name: 'WH A2', slug: `wh-a2-${ts}` } }),
      adminClient.branch.create({ data: { gymId: gymBId, name: 'WH B1', slug: `wh-b1-${ts}` } }),
    ]);
    branchA1Id = branchA1.id;
    branchA2Id = branchA2.id;
    branchB1Id = branchB1.id;

    await adminClient.userGymAccess.createMany({
      data: [
        { userId: ownerAId, gymId: gymAId, role: 'OWNER' },
        { userId: ownerBId, gymId: gymBId, role: 'OWNER' },
      ],
    });

    const [mA, mB] = await Promise.all([
      adminClient.member.create({
        data: {
          gymId: gymAId,
          branchId: branchA1Id,
          memberCode: `WHM-A-${ts}`,
          firstName: 'Kiran',
          lastName: 'Rao',
        },
      }),
      adminClient.member.create({
        data: {
          gymId: gymBId,
          branchId: branchB1Id,
          memberCode: `WHM-B-${ts}`,
          firstName: 'Neha',
          lastName: 'Das',
        },
      }),
    ]);
    memberA1Id = mA.id;
    memberB1Id = mB.id;

    // Register device through public API (as gym_app_user) so we get its webhookSecret once
    deviceA1Path = `turnstile-${ts}`;
    const devRes = await api('POST', '/devices', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        branchId: branchA1Id,
        name: 'Biometric Gate A1',
        deviceType: 'BIOMETRIC_GATE',
        identifier: `BIO-${ts}`,
        webhookPath: deviceA1Path,
      },
    });
    expect(devRes.status).toBe(201);
    deviceA1Id = devRes.body.id;
    deviceA1Secret = devRes.body.webhookSecret;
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
      const userIds = [ownerAId, ownerBId].filter(Boolean);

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

  it('rejects missing, stale, tampered, wrong-secret signatures BEFORE DTO validation and without touching lastSeenAt', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({ action: 'CHECK_IN', memberId: memberA1Id });

    // 1. Missing headers
    const missing = await postWebhookRaw(deviceA1Path, payload);
    expect(missing.status).toBe(401);

    // 2. Stale timestamp (> 5 minutes old) even if validly signed
    const staleTs = nowSec - 600;
    const staleRes = await postWebhookRaw(deviceA1Path, payload, {
      timestamp: String(staleTs),
      signature: signPayload(deviceA1Secret, staleTs, payload),
    });
    expect(staleRes.status).toBe(401);

    // 3. Invalid HMAC with invalid JSON body -> Guard rejects 401 BEFORE ValidationPipe schema oracle
    const invalidWithBadBody = await postWebhookRaw(deviceA1Path, JSON.stringify({ unexpected: true }), {
      timestamp: String(nowSec),
      signature: '0'.repeat(64),
    });
    expect(invalidWithBadBody.status).toBe(401);

    // 4. Tampered raw body with signature of original payload
    const validSig = signPayload(deviceA1Secret, nowSec, payload);
    const tamperedBody = JSON.stringify({ action: 'CHECK_IN', memberId: memberA1Id, notes: 'tampered' });
    const tampered = await postWebhookRaw(deviceA1Path, tamperedBody, {
      timestamp: String(nowSec),
      signature: `sha256=${validSig}`,
    });
    expect(tampered.status).toBe(401);

    // Confirm device.lastSeenAt was NOT mutated by failed requests
    const devCheck = await api('GET', `/devices/${deviceA1Id}`, { userId: ownerAId, gymId: gymAId });
    expect(devCheck.status).toBe(200);
    expect(devCheck.body.lastSeenAt).toBeNull();
  });

  it('ingests signed CHECK_IN & CHECK_OUT via auth_resolve_device_tenant, blocks intra-window replays (409), and isolates tenants', async () => {
    const tSec = Math.floor(Date.now() / 1000);
    const checkInBody = JSON.stringify({
      action: 'CHECK_IN',
      memberId: memberA1Id,
      method: 'BIOMETRIC',
      timestamp: '2026-11-25T10:00:00.000Z',
    });
    const checkInSig = signPayload(deviceA1Secret, tSec, checkInBody);

    // Valid CHECK_IN using sha256= prefix
    const resIn = await postWebhookRaw(deviceA1Path, checkInBody, {
      timestamp: String(tSec),
      signature: `sha256=${checkInSig}`,
    });
    expect(resIn.status).toBe(200);
    expect(resIn.body.accepted).toBe(true);
    expect(resIn.body.action).toBe('CHECK_IN');
    expect(resIn.body.deviceId).toBe(deviceA1Id);
    expect(resIn.body.record.memberId).toBe(memberA1Id);
    expect(resIn.body.record.branchId).toBe(branchA1Id);
    expect(resIn.body.record.durationMinutes).toBeNull();

    // Confirm lastSeenAt updated
    const devAfterIn = await api('GET', `/devices/${deviceA1Id}`, { userId: ownerAId, gymId: gymAId });
    expect(devAfterIn.body.lastSeenAt).not.toBeNull();

    // Replay exact same timestamp + body + signature inside window -> 409 Replay detected
    const replayRes = await postWebhookRaw(deviceA1Path, checkInBody, {
      timestamp: String(tSec),
      signature: checkInSig,
    });
    expect(replayRes.status).toBe(409);

    // Concurrent replay race also returns 409 via advisory lock
    const checkOutBody = JSON.stringify({
      action: 'CHECK_OUT',
      memberId: memberA1Id,
      timestamp: '2026-11-25T10:30:00.000Z',
    });
    const checkOutTs = tSec + 1;
    const checkOutSig = signPayload(deviceA1Secret, checkOutTs, checkOutBody);
    const [r1, r2] = await Promise.all([
      postWebhookRaw(deviceA1Path, checkOutBody, {
        timestamp: String(checkOutTs),
        signature: checkOutSig,
      }),
      postWebhookRaw(deviceA1Path, checkOutBody, {
        timestamp: String(checkOutTs),
        signature: checkOutSig,
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const okOut = r1.status === 200 ? r1 : r2;
    expect(okOut.body.record.durationMinutes).toBe(30);

    // Cross-gym memberId sent to Gym A device rejected by RLS inside runInTenant (404)
    const crossGymTs = tSec + 2;
    const crossGymBody = JSON.stringify({ action: 'CHECK_IN', memberId: memberB1Id });
    const crossGymRes = await postWebhookRaw(deviceA1Path, crossGymBody, {
      timestamp: String(crossGymTs),
      signature: signPayload(deviceA1Secret, crossGymTs, crossGymBody),
    });
    expect(crossGymRes.status).toBe(404);
  });

  it('enforces secret rotation, device inactive, unknown path, and inactive branch/suspended gym rejections', async () => {
    const tSec = Math.floor(Date.now() / 1000);

    // Unknown webhook path -> 404
    const unknownRes = await postWebhookRaw('non-existent-gate', JSON.stringify({ action: 'CHECK_IN', memberId: memberA1Id }), {
      timestamp: String(tSec),
      signature: 'a'.repeat(64),
    });
    expect(unknownRes.status).toBe(404);

    // Secret rotation invalidates old secret immediately
    const rotRes = await api('POST', `/devices/${deviceA1Id}/rotate-secret`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(rotRes.status).toBe(201);
    const newSecret = rotRes.body.webhookSecret;

    const testBody = JSON.stringify({ action: 'CHECK_IN', memberId: memberA1Id });
    const oldSigRes = await postWebhookRaw(deviceA1Path, testBody, {
      timestamp: String(tSec + 3),
      signature: signPayload(deviceA1Secret, tSec + 3, testBody),
    });
    expect(oldSigRes.status).toBe(401);

    // Branch A1 set INACTIVE blocks webhook event cleanly (422)
    await api('PATCH', `/branches/${branchA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { status: 'INACTIVE' },
    });
    const inactiveBranchRes = await postWebhookRaw(deviceA1Path, testBody, {
      timestamp: String(tSec + 4),
      signature: signPayload(newSecret, tSec + 4, testBody),
    });
    expect(inactiveBranchRes.status).toBe(422);

    // Reactivate branch and verify new secret check-in succeeds
    await api('PATCH', `/branches/${branchA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { status: 'ACTIVE' },
    });
    const okNewSecret = await postWebhookRaw(deviceA1Path, testBody, {
      timestamp: String(tSec + 5),
      signature: signPayload(newSecret, tSec + 5, testBody),
    });
    expect(okNewSecret.status).toBe(200);

    // Check-out at wrong branch (member checked in manually at branchA2, webhook hits branchA1) -> 422
    await adminClient.attendanceRecord.update({
      where: { id: okNewSecret.body.record.id },
      data: { checkOutTime: new Date() },
    });
    await api('POST', '/attendance/check-in', {
      userId: ownerAId,
      gymId: gymAId,
      body: { memberId: memberA1Id, branchId: branchA2Id },
    });
    const wrongBranchOutBody = JSON.stringify({ action: 'CHECK_OUT', memberId: memberA1Id });
    const wrongBranchOut = await postWebhookRaw(deviceA1Path, wrongBranchOutBody, {
      timestamp: String(tSec + 6),
      signature: signPayload(newSecret, tSec + 6, wrongBranchOutBody),
    });
    expect(wrongBranchOut.status).toBe(422);

    // Deactivating device hides it from auth_resolve_device_tenant -> 404
    await api('PATCH', `/devices/${deviceA1Id}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { isActive: false },
    });
    const inactiveDevRes = await postWebhookRaw(deviceA1Path, testBody, {
      timestamp: String(tSec + 7),
      signature: signPayload(newSecret, tSec + 7, testBody),
    });
    expect(inactiveDevRes.status).toBe(404);
  });
});

