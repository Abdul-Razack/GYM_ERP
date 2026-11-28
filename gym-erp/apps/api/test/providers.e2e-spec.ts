import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { PrismaClient, ProviderType } from '@gym-erp/database';
import { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthModule } from '../src/auth/auth.module';
import { TenantGuard } from '../src/auth/tenant.guard';
import { PgExceptionFilter } from '../src/common/filters/pg-exception.filter';
import { DatabaseModule } from '../src/database/database.module';
import { HealthModule } from '../src/health/health.module';
import { AuditLogsModule } from '../src/modules/audit-logs/audit-logs.module';
import {
  parseProviderEncryptionKey,
  ProviderCryptoService,
} from '../src/modules/providers/provider-crypto.service';
import { ProvidersModule } from '../src/modules/providers/providers.module';
import {
  FIXED_NEON_API_BASE,
  FIXED_SANITY_API_BASE,
  sanitizeVendorError,
  VendorVerifierService,
} from '../src/modules/providers/vendor-verifier.service';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

describe('Step 6: Providers E2E (AES-256-GCM, Fixed Vendor Hosts, No SSRF, No Secret Leaks)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let adminClient: PrismaClient;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;

  const encryptionKeyHex = randomBytes(32).toString('hex');
  const ts = Date.now();
  let orgAId: string;
  let orgBId: string;
  let ownerAId: string;
  let ownerBId: string;
  let managerAId: string;
  let frontDeskAId: string;
  let gymAId: string;
  let gymBId: string;
  let branchA1Id: string;
  let branchB1Id: string;
  let neonConnId: string;
  let sanityConnId: string;

  const capturedVendorCalls: Array<{ url: string; init?: RequestInit }> = [];
  let originalFetch: typeof globalThis.fetch;

  async function api(
    method: string,
    path: string,
    opts?: { userId?: string; gymId?: string; body?: unknown },
  ) {
    const headers: Record<string, string> = {};
    if (opts?.userId) headers['x-user-id'] = opts.userId;
    if (opts?.gymId) headers['x-gym-id'] = opts.gymId;
    if (opts?.body !== undefined) headers['content-type'] = 'application/json';

    const res = await originalFetch(`${baseUrl}${path}`, {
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

    originalFetch = globalThis.fetch;
    globalThis.fetch = (async (
      input: Parameters<typeof globalThis.fetch>[0],
      init?: RequestInit,
    ): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://console.neon.tech') || url.startsWith('https://api.sanity.io')) {
        capturedVendorCalls.push({ url, init });
        if (url.includes('fail-401')) {
          return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
        }
        if (url.includes('redirect-ssrf')) {
          return new Response(null, {
            status: 302,
            headers: { location: 'http://169.254.169.254/latest/meta-data/' },
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return originalFetch(input, init);
    }) as typeof globalThis.fetch;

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
              PROVIDER_ENCRYPTION_KEY: encryptionKeyHex,
            }),
          ],
        }),
        DatabaseModule,
        AuthModule,
        HealthModule,
        AuditLogsModule,
        ProvidersModule,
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

    // Seed isolated tenants & RBAC actors
    const [orgA, orgB] = await Promise.all([
      adminClient.organization.create({
        data: { name: 'Prov Org A', slug: `prov-org-a-${ts}`, email: `prov-a-${ts}@test.com` },
      }),
      adminClient.organization.create({
        data: { name: 'Prov Org B', slug: `prov-org-b-${ts}`, email: `prov-b-${ts}@test.com` },
      }),
    ]);
    orgAId = orgA.id;
    orgBId = orgB.id;

    const [ownerA, ownerB, managerA, frontDeskA] = await Promise.all([
      adminClient.user.create({
        data: { organizationId: orgAId, email: `p-own-a-${ts}@test.com`, name: 'Prov Owner A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgBId, email: `p-own-b-${ts}@test.com`, name: 'Prov Owner B' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `p-mgr-a-${ts}@test.com`, name: 'Prov Manager A' },
      }),
      adminClient.user.create({
        data: { organizationId: orgAId, email: `p-fd-a-${ts}@test.com`, name: 'Prov FrontDesk A' },
      }),
    ]);
    ownerAId = ownerA.id;
    ownerBId = ownerB.id;
    managerAId = managerA.id;
    frontDeskAId = frontDeskA.id;

    const [gymA, gymB] = await Promise.all([
      adminClient.gym.create({
        data: { organizationId: orgAId, name: 'Prov Gym A', slug: `prov-gym-a-${ts}`, status: 'ACTIVE' },
      }),
      adminClient.gym.create({
        data: { organizationId: orgBId, name: 'Prov Gym B', slug: `prov-gym-b-${ts}`, status: 'ACTIVE' },
      }),
    ]);
    gymAId = gymA.id;
    gymBId = gymB.id;

    const [bA1, bB1] = await Promise.all([
      adminClient.branch.create({ data: { gymId: gymAId, name: 'Prov Branch A1', slug: `pa1-${ts}` } }),
      adminClient.branch.create({ data: { gymId: gymBId, name: 'Prov Branch B1', slug: `pb1-${ts}` } }),
    ]);
    branchA1Id = bA1.id;
    branchB1Id = bB1.id;

    await adminClient.userGymAccess.createMany({
      data: [
        { userId: ownerAId, gymId: gymAId, role: 'OWNER' },
        { userId: ownerBId, gymId: gymBId, role: 'OWNER' },
        { userId: managerAId, gymId: gymAId, role: 'MANAGER' },
        { userId: frontDeskAId, gymId: gymAId, branchId: branchA1Id, role: 'FRONT_DESK' },
      ],
    });
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;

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
      const userIds = [ownerAId, ownerBId, managerAId, frontDeskAId].filter(Boolean);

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
        await adminClient.providerConnection.deleteMany({ where: { gymId: { in: gymIds } } });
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

  it('Crypto & SSRF guards: refuses missing/weak env key, binds GCM AAD, pins fixed vendor hosts', () => {
    expect(() => parseProviderEncryptionKey(undefined)).toThrow(/PROVIDER_ENCRYPTION_KEY/);
    expect(() => parseProviderEncryptionKey('too-short')).toThrow(/PROVIDER_ENCRYPTION_KEY/);

    const cryptoSvc = new ProviderCryptoService(
      new ConfigService({ PROVIDER_ENCRYPTION_KEY: encryptionKeyHex }),
    );
    const c1 = cryptoSvc.encrypt({ apiKey: 'neon_api_secret_value_12345' }, 'gymA:NEON');
    const c2 = cryptoSvc.encrypt({ apiKey: 'neon_api_secret_value_12345' }, 'gymA:NEON');
    expect(c1).toMatch(/^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
    expect(c1).not.toBe(c2);
    expect(c1).not.toContain('neon_api_secret_value_12345');

    // Correct AAD decrypts cleanly
    expect(cryptoSvc.decrypt(c1, 'gymA:NEON').apiKey).toBe('neon_api_secret_value_12345');
    // Mismatched tenant AAD fails authentication
    expect(() => cryptoSvc.decrypt(c1, 'gymB:NEON')).toThrow();
    expect(() => cryptoSvc.decrypt(c1, 'gymA:SANITY')).toThrow();

    // Vendor URLs strictly pinned
    const verifier = new VendorVerifierService();
    const neonUrl = verifier.buildFixedVendorUrl({
      providerType: ProviderType.NEON,
      apiKey: 'secret',
      projectRef: 'calm-pond-123',
    });
    expect(neonUrl.origin).toBe('https://console.neon.tech');
    expect(neonUrl.toString()).toBe(`${FIXED_NEON_API_BASE}/projects/calm-pond-123`);

    const sanityUrl = verifier.buildFixedVendorUrl({
      providerType: ProviderType.SANITY,
      apiKey: 'secret',
      projectRef: 'abc12345',
    });
    expect(sanityUrl.origin).toBe('https://api.sanity.io');
    expect(sanityUrl.toString()).toBe(`${FIXED_SANITY_API_BASE}/projects/abc12345`);

    const redacted = sanitizeVendorError(
      'Failed Bearer sk_super_secret_token_99999999 postgres://u:p@10.0.0.1/db',
      'sk_super_secret_token_99999999',
    );
    expect(redacted).not.toContain('sk_super_secret_token_99999999');
    expect(redacted).not.toContain('10.0.0.1');
  });

  it('Connect, encrypt at rest, block connection strings/SSRF, and never return or log secrets', async () => {
    const neonSecret = `napi_super_secret_key_${ts}_abcdef`;
    const sanitySecret = `skSanitySecretToken_${ts}_xyz123`;

    // Reject DB connection string or URL submitted in apiKey or unknown fields
    const dsnRejected = await api('POST', '/providers', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        providerType: 'NEON',
        apiKey: 'postgresql://user:pass@169.254.169.254:5432/neondb',
        projectRef: 'calm-pond-123',
      },
    });
    expect(dsnRejected.status).toBe(400);

    const extraHostField = await api('POST', '/providers', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        providerType: 'NEON',
        apiKey: neonSecret,
        connectionString: 'postgresql://evil@localhost/db',
      },
    });
    expect(extraHostField.status).toBe(400);

    // Connect gym-level Neon provider
    const neonRes = await api('POST', '/providers', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        providerType: 'NEON',
        projectRef: 'calm-pond-1234',
        apiKey: neonSecret,
      },
    });
    expect(neonRes.status).toBe(201);
    expect(neonRes.body.status).toBe('PENDING');
    expect(neonRes.body.hasEncryptedConfig).toBe(true);
    expect(JSON.stringify(neonRes.body)).not.toContain(neonSecret);
    expect(neonRes.body.encryptedConfig).toBeUndefined();
    neonConnId = neonRes.body.id;

    // Duplicate gym-level Neon provider blocked by partial unique index (409)
    const dupNeon = await api('POST', '/providers', {
      userId: ownerAId,
      gymId: gymAId,
      body: { providerType: 'NEON', projectRef: 'other-proj', apiKey: neonSecret },
    });
    expect(dupNeon.status).toBe(409);
    expect(dupNeon.body.code).toBe('23505');

    // Cross-gym branchId blocked by RLS / branch lookup
    const crossBranch = await api('POST', '/providers', {
      userId: ownerAId,
      gymId: gymAId,
      body: { providerType: 'SANITY', branchId: branchB1Id, apiKey: sanitySecret, projectRef: 'abcd1234' },
    });
    expect(crossBranch.status).toBe(404);

    // Connect branch-level Sanity provider
    const sanityRes = await api('POST', '/providers', {
      userId: ownerAId,
      gymId: gymAId,
      body: {
        providerType: 'SANITY',
        branchId: branchA1Id,
        projectRef: 'sanity01',
        dataset: 'production',
        apiKey: sanitySecret,
      },
    });
    expect(sanityRes.status).toBe(201);
    expect(JSON.stringify(sanityRes.body)).not.toContain(sanitySecret);
    sanityConnId = sanityRes.body.id;

    // Verify stored DB row actually holds AES-256-GCM ciphertext, NOT plaintext key or master key
    const dbRow = await adminClient.providerConnection.findUniqueOrThrow({
      where: { id: neonConnId },
    });
    expect(dbRow.encryptedConfig.startsWith('v1:')).toBe(true);
    expect(dbRow.encryptedConfig).not.toContain(neonSecret);
    expect(dbRow.encryptedConfig).not.toContain(encryptionKeyHex);

    // Verify audit logs never contain plaintext secret or ciphertext
    const auditLogs = await adminClient.auditLog.findMany({
      where: { gymId: gymAId, resourceType: 'ProviderConnection' },
    });
    expect(auditLogs.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(auditLogs)).not.toContain(neonSecret);
    expect(JSON.stringify(auditLogs)).not.toContain(sanitySecret);
    expect(JSON.stringify(auditLogs)).not.toContain(dbRow.encryptedConfig);
  });

  it('Verify fixed-host testConnection, redirect SSRF block, RBAC, rotation, and RLS isolation', async () => {
    capturedVendorCalls.length = 0;

    // Test Neon connection -> hits https://console.neon.tech ONLY with redirect: manual
    const testNeon = await api('POST', `/providers/${neonConnId}/test`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(testNeon.status).toBe(200);
    expect(testNeon.body.status).toBe('CONNECTED');
    expect(testNeon.body.lastErrorMessage).toBeNull();
    expect(capturedVendorCalls[0]?.url).toBe('https://console.neon.tech/api/v2/projects/calm-pond-1234');
    expect(capturedVendorCalls[0]?.init?.redirect).toBe('manual');

    // Test Sanity connection -> hits https://api.sanity.io ONLY
    const testSanity = await api('POST', `/providers/${sanityConnId}/test`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(testSanity.status).toBe(200);
    expect(testSanity.body.status).toBe('CONNECTED');
    expect(capturedVendorCalls[1]?.url).toBe('https://api.sanity.io/v2021-06-07/projects/sanity01');
    expect(capturedVendorCalls[1]?.init?.redirect).toBe('manual');

    // Rotating to a projectRef that triggers a vendor 302 redirect is blocked (ERROR status, not followed)
    const rotateRedirect = await api('PATCH', `/providers/${neonConnId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { projectRef: 'redirect-ssrf-proj', apiKey: `napi_rotated_${ts}_99999` },
    });
    expect(rotateRedirect.status).toBe(200);
    expect(rotateRedirect.body.status).toBe('PENDING');

    const testRedirect = await api('POST', `/providers/${neonConnId}/test`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(testRedirect.status).toBe(200);
    expect(testRedirect.body.status).toBe('ERROR');
    expect(testRedirect.body.lastErrorMessage).toContain('redirect');

    // Failed 401 never exposes secret in response/DB
    await api('PATCH', `/providers/${neonConnId}`, {
      userId: ownerAId,
      gymId: gymAId,
      body: { projectRef: 'fail-401-proj' },
    });
    const test401 = await api('POST', `/providers/${neonConnId}/test`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(test401.status).toBe(200);
    expect(test401.body.status).toBe('ERROR');
    expect(test401.body.lastErrorMessage).toBe('NEON API returned HTTP 401.');

    // RBAC: MANAGER can GET (without secrets), cannot mutate/test/delete; FRONT_DESK blocked even on GET
    const mgrGet = await api('GET', '/providers', { userId: managerAId, gymId: gymAId });
    expect(mgrGet.status).toBe(200);
    expect(mgrGet.body.items.every((x: any) => x.encryptedConfig === undefined)).toBe(true);

    const mgrTestForbidden = await api('POST', `/providers/${neonConnId}/test`, {
      userId: managerAId,
      gymId: gymAId,
    });
    expect(mgrTestForbidden.status).toBe(403);

    const fdGetForbidden = await api('GET', '/providers', {
      userId: frontDeskAId,
      gymId: gymAId,
    });
    expect(fdGetForbidden.status).toBe(403);

    // Cross-gym isolation: Owner B gets 404 for Owner A's provider connection
    const crossRead = await api('GET', `/providers/${neonConnId}`, {
      userId: ownerBId,
      gymId: gymBId,
    });
    expect(crossRead.status).toBe(404);

    // Owner disconnects cleanly
    const delRes = await api('DELETE', `/providers/${neonConnId}`, {
      userId: ownerAId,
      gymId: gymAId,
    });
    expect(delRes.status).toBe(200);
  });
});
