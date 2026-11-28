import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@gym-erp/database';
import { AddressInfo } from 'node:net';
import { AuthGuard } from '../src/auth/auth.guard';
import { AuthModule } from '../src/auth/auth.module';
import { GoogleTokenVerifierService } from '../src/auth/google-token-verifier.service';
import { EXPECTED_JWT_AUDIENCE, EXPECTED_JWT_ISSUER } from '../src/auth/jwt-auth.provider';
import { TenantGuard } from '../src/auth/tenant.guard';
import { PgExceptionFilter } from '../src/common/filters/pg-exception.filter';
import { DatabaseModule } from '../src/database/database.module';
import { HealthModule } from '../src/health/health.module';

const STAGING_ADMIN_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql';
const STAGING_RUNTIME_URL =
  process.env.TEST_RUNTIME_URL ||
  'postgresql://gym_app_user:gym_app_password_local@127.0.0.1:5432/gym_erp_central_staging';

const JWT_SECRET = 'test_jwt_secret_at_least_32_characters_long_v2';

describe('Step 2 Backend Auth: JwtAuthProvider + Google Exchange + Dev Users', () => {
  let jwtApp: INestApplication;
  let jwtBaseUrl: string;
  let devApp: INestApplication;
  let devBaseUrl: string;
  let adminClient: PrismaClient;
  const jwtService = new JwtService();

  const ts = Date.now();
  let orgId: string;
  let gymId: string;
  let activeUserId: string;
  let activeEmail: string;
  let suspendedUserId: string;
  let suspendedEmail: string;

  let origDatabaseUrl: string | undefined;
  let origAdminDatabaseUrl: string | undefined;
  let origDevAuth: string | undefined;
  let origAuthMode: string | undefined;
  let origJwtSecret: string | undefined;

  function signApiJwt(overrides?: {
    sub?: string;
    secret?: string;
    aud?: string;
    iss?: string;
    expiresIn?: string | number;
  }): string {
    return jwtService.sign(
      { sub: overrides?.sub ?? activeUserId },
      {
        secret: overrides?.secret ?? JWT_SECRET,
        algorithm: 'HS256',
        issuer: overrides?.iss ?? EXPECTED_JWT_ISSUER,
        audience: overrides?.aud ?? EXPECTED_JWT_AUDIENCE,
        expiresIn: (overrides?.expiresIn ?? '15m') as '15m',
      },
    );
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

    const org = await adminClient.organization.create({
      data: { name: 'JWT Auth Org', slug: `jwt-org-${ts}`, email: `jwt-org-${ts}@test.com` },
    });
    orgId = org.id;

    const gym = await adminClient.gym.create({
      data: { organizationId: orgId, name: 'JWT Auth Gym', slug: `jwt-gym-${ts}`, status: 'ACTIVE' },
    });
    gymId = gym.id;

    activeEmail = `jwt-active-${ts}@test.com`;
    suspendedEmail = `jwt-susp-${ts}@test.com`;

    const activeUser = await adminClient.user.create({
      data: { organizationId: orgId, email: activeEmail, name: 'JWT Active User', status: 'ACTIVE' },
    });
    const suspendedUser = await adminClient.user.create({
      data: {
        organizationId: orgId,
        email: suspendedEmail,
        name: 'JWT Suspended User',
        status: 'SUSPENDED',
      },
    });
    activeUserId = activeUser.id;
    suspendedUserId = suspendedUser.id;

    await adminClient.userGymAccess.create({
      data: { userId: activeUserId, gymId, role: 'OWNER' },
    });

    const mockGoogleVerifier: Pick<GoogleTokenVerifierService, 'verifyIdToken'> = {
      async verifyIdToken(idToken: string) {
        if (idToken === 'valid-active-google-token') {
          return { email: activeEmail.toUpperCase() };
        }
        if (idToken === 'valid-suspended-google-token') {
          return { email: suspendedEmail };
        }
        if (idToken === 'valid-unknown-google-token') {
          return { email: `unknown-${ts}@test.com` };
        }
        throw new UnauthorizedException('Invalid Google ID token.');
      },
    };

    const jwtModRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              AUTH_MODE: 'jwt',
              DEV_AUTH: 'false',
              AUTH_JWT_SECRET: JWT_SECRET,
              GOOGLE_CLIENT_ID: 'test-google-client-id.apps.googleusercontent.com',
              DATABASE_URL: STAGING_RUNTIME_URL,
              ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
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
    })
      .overrideProvider(GoogleTokenVerifierService)
      .useValue(mockGoogleVerifier)
      .compile();

    jwtApp = jwtModRef.createNestApplication();
    jwtApp.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    jwtApp.setGlobalPrefix('api/v1');
    await jwtApp.init();
    await jwtApp.listen(0, '127.0.0.1');
    const addr = jwtApp.getHttpServer().address() as AddressInfo;
    jwtBaseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

    const devModRef = await Test.createTestingModule({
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
              DATABASE_URL: STAGING_RUNTIME_URL,
              ADMIN_DATABASE_URL: STAGING_ADMIN_URL,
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

    devApp = devModRef.createNestApplication();
    devApp.setGlobalPrefix('api/v1');
    await devApp.init();
    await devApp.listen(0, '127.0.0.1');
    const devAddr = devApp.getHttpServer().address() as AddressInfo;
    devBaseUrl = `http://127.0.0.1:${devAddr.port}/api/v1`;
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

    if (jwtApp) await jwtApp.close();
    if (devApp) await devApp.close();

    if (adminClient) {
      await adminClient.userGymAccess.deleteMany({ where: { gymId } });
      await adminClient.user.deleteMany({ where: { id: { in: [activeUserId, suspendedUserId] } } });
      await adminClient.gym.deleteMany({ where: { id: gymId } });
      await adminClient.organization.deleteMany({ where: { id: orgId } });
      await adminClient.$disconnect();
    }
  });

  it('JwtAuthProvider accepts valid Bearer token, resolves RLS tenant context, and ignores x-user-id', async () => {
    const token = signApiJwt();

    const meRes = await fetch(`${jwtBaseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as { authProvider: string; user: { id: string } };
    expect(meBody.authProvider).toBe('JWT_BEARER');
    expect(meBody.user.id).toBe(activeUserId);

    const ctxRes = await fetch(`${jwtBaseUrl}/auth/tenant-context`, {
      headers: { Authorization: `Bearer ${token}`, 'x-gym-id': gymId },
    });
    expect(ctxRes.status).toBe(200);
    const ctxBody = (await ctxRes.json()) as {
      tenant: { userId: string; gymId: string; role: string };
      rlsCheck: { dbSession: { dbRole: string } };
    };
    expect(ctxBody.tenant.userId).toBe(activeUserId);
    expect(ctxBody.tenant.gymId).toBe(gymId);
    expect(ctxBody.rlsCheck.dbSession.dbRole).toBe('gym_app_user');

    // Legacy x-user-id without Bearer is rejected in AUTH_MODE=jwt
    const devHeaderRejected = await fetch(`${jwtBaseUrl}/auth/me`, {
      headers: { 'x-user-id': activeUserId },
    });
    expect(devHeaderRejected.status).toBe(401);
  });

  it('JwtAuthProvider rejects expired, wrong secret, wrong aud/iss, unknown user, and suspended user', async () => {
    const expiredToken = signApiJwt({ expiresIn: -10 });
    expect((await fetch(`${jwtBaseUrl}/auth/me`, { headers: { Authorization: `Bearer ${expiredToken}` } })).status).toBe(401);

    const wrongSecretToken = signApiJwt({ secret: 'different_secret_at_least_32_characters_long' });
    expect((await fetch(`${jwtBaseUrl}/auth/me`, { headers: { Authorization: `Bearer ${wrongSecretToken}` } })).status).toBe(401);

    const wrongAudToken = signApiJwt({ aud: 'other-audience' });
    expect((await fetch(`${jwtBaseUrl}/auth/me`, { headers: { Authorization: `Bearer ${wrongAudToken}` } })).status).toBe(401);

    const wrongIssToken = signApiJwt({ iss: 'other-issuer' });
    expect((await fetch(`${jwtBaseUrl}/auth/me`, { headers: { Authorization: `Bearer ${wrongIssToken}` } })).status).toBe(401);

    const unknownSubToken = signApiJwt({ sub: 'nonexistent_user_sub' });
    expect((await fetch(`${jwtBaseUrl}/auth/me`, { headers: { Authorization: `Bearer ${unknownSubToken}` } })).status).toBe(401);

    const suspendedSubToken = signApiJwt({ sub: suspendedUserId });
    expect((await fetch(`${jwtBaseUrl}/auth/me`, { headers: { Authorization: `Bearer ${suspendedSubToken}` } })).status).toBe(403);
  });

  it('GoogleTokenVerifierService rejects forged tokens using google-auth-library', async () => {
    const verifier = new GoogleTokenVerifierService(
      new ConfigService({ GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com' }),
    );
    await expect(verifier.verifyIdToken('not.a.valid.google.jwt')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('POST /auth/exchange exchanges verified user, rejects unknown email (401) & suspended user (403), and enforces 10/min rate limit', async () => {
    // 1. Valid active email returns ONLY { userId }
    const okRes = await fetch(`${jwtBaseUrl}/auth/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id_token: 'valid-active-google-token' }),
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as Record<string, unknown>;
    expect(Object.keys(okBody)).toEqual(['userId']);
    expect(okBody.userId).toBe(activeUserId);

    // 2. Unknown email -> 401 with friendly message
    const unknownRes = await fetch(`${jwtBaseUrl}/auth/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id_token: 'valid-unknown-google-token' }),
    });
    expect(unknownRes.status).toBe(401);
    const unknownBody = (await unknownRes.json()) as { message: string };
    expect(unknownBody.message).toBe(
      'No account found for this email. Ask your gym owner to add you.',
    );

    // 3. Suspended user -> 403
    const suspRes = await fetch(`${jwtBaseUrl}/auth/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id_token: 'valid-suspended-google-token' }),
    });
    expect(suspRes.status).toBe(403);

    // 4. Exhaust remaining requests up to 10/min, then verify 11th returns 429
    for (let i = 0; i < 7; i += 1) {
      const r = await fetch(`${jwtBaseUrl}/auth/exchange`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id_token: 'bad-token' }),
      });
      expect(r.status).toBe(401);
    }

    const throttledRes = await fetch(`${jwtBaseUrl}/auth/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id_token: 'valid-active-google-token' }),
    });
    expect(throttledRes.status).toBe(429);
  });

  it('GET /auth/dev-users returns active users in dev mode and 404 in jwt mode', async () => {
    const jwtHiddenRes = await fetch(`${jwtBaseUrl}/auth/dev-users`);
    expect(jwtHiddenRes.status).toBe(404);

    const devUsersRes = await fetch(`${devBaseUrl}/auth/dev-users`);
    expect(devUsersRes.status).toBe(200);
    const users = (await devUsersRes.json()) as Array<{ id: string; name: string; roleLabel: string }>;
    expect(users.some((u) => u.id === activeUserId && u.roleLabel.includes('OWNER'))).toBe(true);
    expect(users.some((u) => u.id === suspendedUserId)).toBe(false);
  });
});

