import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { GymRole, PrismaClient } from '@gym-erp/database';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { AppModule } from '../src/app.module';
import { EXPECTED_JWT_AUDIENCE, EXPECTED_JWT_ISSUER } from '../src/auth/jwt-auth.provider';
import { configureHardenedApp } from '../src/common/config/http-hardening';
import { RATE_LIMIT_ERROR_MESSAGE } from '../src/common/guards/app-throttler.guard';
import { setAccessLogWriter } from '../src/common/logging/request-context';
import { StructuredLogger } from '../src/common/logging/structured-logger.service';
import { DatabaseModule } from '../src/database/database.module';
import { PrismaService } from '../src/database/prisma.service';
import { HealthModule } from '../src/health/health.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 12: Production Hardening (Rate Limits, Proxy, CORS, Helmet, Request ID, Logs, Health, Body Limit)', () => {
  const ts = Date.now();
  const jwtSecret = 'step12_hardening_jwt_secret_at_least_32_characters';
  const encKey = randomBytes(32).toString('hex');

  let origEnv: NodeJS.ProcessEnv;
  let adminClient: PrismaClient;
  let orgId: string;
  let gymId: string;
  let branchId: string;
  let ownerId: string;
  let deviceId: string;
  const webhookPath = `wh_s12_${ts}`;
  const webhookSecret = `whsec_secret_do_not_log_${ts}`;

  beforeAll(async () => {
    origEnv = { ...process.env };
    adminClient = new PrismaClient({ datasourceUrl: STAGING_ADMIN_URL });
    await adminClient.$connect();

    const org = await adminClient.organization.create({
      data: { name: `Hardening Org ${ts}`, slug: `s12-org-${ts}`, email: `s12-${ts}@test.com` },
    });
    orgId = org.id;

    const owner = await adminClient.user.create({
      data: { organizationId: org.id, name: 'Hardening Owner', email: `s12-own-${ts}@test.com` },
    });
    ownerId = owner.id;

    const gym = await adminClient.gym.create({
      data: {
        organizationId: org.id,
        name: `Hardening Gym ${ts}`,
        slug: `s12-gym-${ts}`,
        status: 'ACTIVE',
      },
    });
    gymId = gym.id;

    const branch = await adminClient.branch.create({
      data: { gymId: gym.id, name: 'Main Floor', slug: `s12-br-${ts}` },
    });
    branchId = branch.id;

    await adminClient.userGymAccess.create({
      data: { userId: owner.id, gymId: gym.id, branchId: null, role: GymRole.OWNER },
    });

    const device = await adminClient.attendanceDevice.create({
      data: {
        branchId: branch.id,
        name: 'Turnstile S12',
        deviceType: 'BIOMETRIC',
        identifier: `dev-s12-${ts}`,
        webhookPath,
        webhookSecret,
      },
    });
    deviceId = device.id;
  });

  afterAll(async () => {
    setAccessLogWriter(null);
    process.env = origEnv;
    if (adminClient) {
      await adminClient.$executeRawUnsafe(
        'ALTER TABLE audit_logs DISABLE TRIGGER trg_audit_logs_immutable;',
      );
      try {
        if (branchId) {
          await adminClient.attendanceDevice.deleteMany({ where: { branchId } });
        }
        if (gymId) {
          await adminClient.auditLog.deleteMany({ where: { gymId } });
          await adminClient.userGymAccess.deleteMany({ where: { gymId } });
          await adminClient.branch.deleteMany({ where: { gymId } });
          await adminClient.gym.deleteMany({ where: { id: gymId } });
        }
        if (ownerId) {
          await adminClient.user.deleteMany({ where: { id: ownerId } });
        }
        if (orgId) {
          await adminClient.organization.deleteMany({ where: { id: orgId } });
        }
      } finally {
        await adminClient.$executeRawUnsafe(
          'ALTER TABLE audit_logs ENABLE TRIGGER trg_audit_logs_immutable;',
        );
      }
      await adminClient.$disconnect();
    }
  });

  async function bootHardenedApp(opts: {
    trustProxy?: string;
    corsOrigins?: string;
    enableSwagger?: boolean;
    authMode?: 'jwt' | 'dev';
  }): Promise<{ app: INestApplication; baseUrl: string; rootUrl: string }> {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = STAGING_RUNTIME_URL;
    process.env.ADMIN_DATABASE_URL = STAGING_ADMIN_URL;
    process.env.AUTH_MODE = opts.authMode ?? 'jwt';
    process.env.DEV_AUTH = opts.authMode === 'dev' ? 'true' : 'false';
    process.env.AUTH_JWT_SECRET = jwtSecret;
    process.env.GOOGLE_CLIENT_ID = 's12-client.apps.googleusercontent.com';
    process.env.PROVIDER_ENCRYPTION_KEY = encKey;
    process.env.CORS_ORIGINS = opts.corsOrigins ?? 'https://app.example.com';
    process.env.TRUST_PROXY = opts.trustProxy ?? 'false';
    process.env.FAKE_CONTENT_STORE = 'false';

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app = modRef.createNestApplication({ bodyParser: false });
    configureHardenedApp(app, {
      enableSwagger: opts.enableSwagger,
      corsOriginsOverride: opts.corsOrigins ?? 'https://app.example.com',
    });
    await app.init();
    await app.listen(0);
    const addr = app.getHttpServer().address() as AddressInfo;
    return {
      app,
      rootUrl: `http://127.0.0.1:${addr.port}`,
      baseUrl: `http://127.0.0.1:${addr.port}/api/v1`,
    };
  }

  it('enforces Helmet headers, Swagger gate, strict CORS, Request IDs, structured JSON logs without secrets, 100kb limit, webhook rawBody, and health probes', async () => {
    const accessLines: string[] = [];
    const loggerLines: string[] = [];
    setAccessLogWriter((line) => accessLines.push(line));
    const jsonLogger = new StructuredLogger({
      jsonMode: true,
      writer: (line) => loggerLines.push(line),
    });

    const { app, baseUrl, rootUrl } = await bootHardenedApp({
      corsOrigins: 'https://app.example.com,https://portal.example.com',
      enableSwagger: false,
    });

    try {
      const jwtService = new JwtService({});
      const bearerToken = await jwtService.signAsync(
        { sub: ownerId, iss: EXPECTED_JWT_ISSUER, aud: EXPECTED_JWT_AUDIENCE },
        { secret: jwtSecret, algorithm: 'HS256', expiresIn: '5m' },
      );

      // 1. Swagger disabled when enableSwagger=false
      const swaggerRes = await fetch(`${rootUrl}/api/docs-json`);
      expect(swaggerRes.status).toBe(404);

      // 2. Security headers & allowed CORS origin
      const incomingId = randomUUID();
      const corsOkRes = await fetch(`${baseUrl}/health/live`, {
        headers: {
          Origin: 'https://app.example.com',
          'x-request-id': incomingId,
        },
      });
      expect(corsOkRes.status).toBe(200);
      expect(corsOkRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(corsOkRes.headers.get('x-frame-options')).toBeTruthy();
      expect(corsOkRes.headers.get('x-powered-by')).toBeNull();
      expect(corsOkRes.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
      expect(corsOkRes.headers.get('x-request-id')).toBe(incomingId.toLowerCase());
      const liveBody = (await corsOkRes.json()) as { status: string; timestamp: string };
      expect(liveBody.status).toBe('ok');

      // 3. Disallowed CORS origin receives no Access-Control-Allow-Origin
      const corsBlockedRes = await fetch(`${baseUrl}/health/live`, {
        headers: {
          Origin: 'https://evil.example.com',
          'x-request-id': 'not-a-valid-uuid',
        },
      });
      expect(corsBlockedRes.status).toBe(200);
      expect(corsBlockedRes.headers.get('access-control-allow-origin')).toBeNull();
      const generatedId = corsBlockedRes.headers.get('x-request-id') ?? '';
      expect(generatedId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );

      // 4. Readiness check returns 200 without leaking connection strings or secrets
      const readyRes = await fetch(`${baseUrl}/health/ready`);
      expect(readyRes.status).toBe(200);
      const readyText = await readyRes.text();
      expect(readyText).not.toContain('gym_app_password');
      expect(readyText).not.toContain('postgresql://');
      expect(readyText).not.toContain(jwtSecret);
      expect(readyText).not.toContain(encKey);

      // Backward-compatible /health still works
      const oldHealthRes = await fetch(`${baseUrl}/health`);
      expect(oldHealthRes.status).toBe(200);

      // 5. Error response carries x-request-id header & requestId in body
      const errReqId = randomUUID();
      const unauthorizedRes = await fetch(`${baseUrl}/gyms`, {
        headers: { 'x-request-id': errReqId },
      });
      expect(unauthorizedRes.status).toBe(401);
      expect(unauthorizedRes.headers.get('x-request-id')).toBe(errReqId.toLowerCase());
      const errJson = (await unauthorizedRes.json()) as { requestId?: string; statusCode: number };
      expect(errJson.requestId).toBe(errReqId.toLowerCase());

      // 6. Authenticated request logs requestId, method, path, status, durationMs, gymId, userId and NEVER logs secrets
      const authReqId = randomUUID();
      const branchesRes = await fetch(`${baseUrl}/branches`, {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'x-gym-id': gymId,
          'x-request-id': authReqId,
        },
      });
      expect(branchesRes.status).toBe(200);

      jsonLogger.log(`Handling token Authorization: Bearer ${bearerToken}`, 'TestCtx');

      const matchingAccess = accessLines
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .find((entry) => entry.requestId === authReqId.toLowerCase());
      expect(matchingAccess).toBeDefined();
      expect(matchingAccess?.method).toBe('GET');
      expect(matchingAccess?.path).toBe('/api/v1/branches');
      expect(matchingAccess?.status).toBe(200);
      expect(typeof matchingAccess?.durationMs).toBe('number');
      expect(matchingAccess?.gymId).toBe(gymId);
      expect(matchingAccess?.userId).toBe(ownerId);

      const allLogText = [...accessLines, ...loggerLines].join('\n');
      expect(allLogText).not.toContain(bearerToken);
      expect(allLogText).not.toContain(webhookSecret);
      expect(allLogText).not.toContain(jwtSecret);
      expect(allLogText).not.toContain(encKey);

      // 7. Body limit (>100kb) returns 413 cleanly with requestId
      const bigBody = JSON.stringify({ payload: 'x'.repeat(120 * 1024) });
      const bigReqId = randomUUID();
      const bigRes = await fetch(`${baseUrl}/auth/exchange`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-request-id': bigReqId,
        },
        body: bigBody,
      });
      expect(bigRes.status).toBe(413);
      const bigJson = (await bigRes.json()) as { requestId?: string; message?: string };
      expect(bigJson.requestId).toBe(bigReqId.toLowerCase());
      expect(bigJson.message).toBe('Request body is too large.');

      // 8. RawBody preserved for webhook HMAC verification cleanly
      const tsSec = Math.floor(Date.now() / 1000).toString();
      const rawWebhookBody = JSON.stringify({
        action: 'CHECK_IN',
        memberId: 'nonexistent-member-s12',
      });
      const sig = createHmac('sha256', webhookSecret)
        .update(`${tsSec}.${rawWebhookBody}`)
        .digest('hex');
      const whRes = await fetch(`${baseUrl}/webhooks/attendance/${webhookPath}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-webhook-timestamp': tsSec,
          'x-webhook-signature': sig,
        },
        body: rawWebhookBody,
      });
      // Passes HMAC guard & ValidationPipe into service (404/422 unmapped member, never 400 Missing rawBody or 401 bad signature!)
      expect([404, 422]).toContain(whRes.status);
    } finally {
      setAccessLogWriter(null);
      await app.close();
      expect(deviceId).toBeTruthy();
      expect(branchId).toBeTruthy();
    }
  });

  it('health/ready returns 503 when runtime DB role has BYPASSRLS or DB check fails', async () => {
    const modRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              AUTH_MODE: 'jwt',
              AUTH_JWT_SECRET: jwtSecret,
              DATABASE_URL: STAGING_RUNTIME_URL,
            }),
          ],
        }),
        DatabaseModule,
        HealthModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        devAuthEnabled: false,
        ping: async () => ({ ok: false, dbRole: 'postgres', timezone: 'UTC' }),
        checkReadiness: async () => ({ databaseOk: true, leastPrivilegeOk: false }),
      })
      .compile();

    const app = modRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
    await app.listen(0);
    const addr = app.getHttpServer().address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/v1/health/ready`);
      expect(res.status).toBe(503);
      const body = (await res.json()) as {
        status: string;
        checks: { database: string; leastPrivilege: string; config: string };
      };
      expect(body.status).toBe('unavailable');
      expect(body.checks.leastPrivilege).toBe('failed');
    } finally {
      await app.close();
    }
  });

  it('enforces global 120/min default rate limit with plain 429 and respects TRUST_PROXY setting', async () => {
    // 1. Default TRUST_PROXY=false ignores spoofed X-Forwarded-For and throttles at 120 requests
    const noProxy = await bootHardenedApp({ trustProxy: 'false' });
    try {
      for (let i = 0; i < 120; i++) {
        const res = await fetch(`${noProxy.baseUrl}/health/live`, {
          headers: { 'x-forwarded-for': `198.51.100.${(i % 200) + 1}` },
        });
        expect(res.status).toBe(200);
      }

      const throttled = await fetch(`${noProxy.baseUrl}/health/live`, {
        headers: { 'x-forwarded-for': '203.0.113.99' },
      });
      expect(throttled.status).toBe(429);
      const body = (await throttled.json()) as { message: string; statusCode: number };
      expect(body.message).toBe(RATE_LIMIT_ERROR_MESSAGE);
    } finally {
      await noProxy.app.close();
    }

    // 2. TRUST_PROXY=1 isolates rate-limit buckets per trusted client IP and per device webhook path
    const withProxy = await bootHardenedApp({ trustProxy: '1' });

    try {
      for (let i = 0; i < 120; i++) {
        const res = await fetch(`${withProxy.baseUrl}/health/live`, {
          headers: { 'x-forwarded-for': '203.0.113.10' },
        });
        expect(res.status).toBe(200);
      }
      const blockedIp10 = await fetch(`${withProxy.baseUrl}/health/live`, {
        headers: { 'x-forwarded-for': '203.0.113.10' },
      });
      expect(blockedIp10.status).toBe(429);

      const allowedIp11 = await fetch(`${withProxy.baseUrl}/health/live`, {
        headers: { 'x-forwarded-for': '203.0.113.11' },
      });
      expect(allowedIp11.status).toBe(200);

      // Webhook route throttles per IP + webhookPath at 60/min
      for (let i = 0; i < 60; i++) {
        const res = await fetch(`${withProxy.baseUrl}/webhooks/attendance/path-a`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '203.0.113.50',
          },
          body: '{}',
        });
        expect(res.status).not.toBe(429);
      }
      const blockedPathA = await fetch(`${withProxy.baseUrl}/webhooks/attendance/path-a`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.50',
        },
        body: '{}',
      });
      expect(blockedPathA.status).toBe(429);

      const allowedPathB = await fetch(`${withProxy.baseUrl}/webhooks/attendance/path-b`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.50',
        },
        body: '{}',
      });
      expect(allowedPathB.status).not.toBe(429);
    } finally {
      await withProxy.app.close();
    }
  });
});
