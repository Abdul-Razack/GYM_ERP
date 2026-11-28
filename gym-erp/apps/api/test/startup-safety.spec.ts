import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  isLocalDatabaseUrl,
  parseCorsOrigins,
  parseTrustProxy,
  validateDevAuthStartup,
  validateFakeContentStoreStartup,
  validateProductionBootEnv,
} from '../src/common/config/startup-safety';
import { PrismaService } from '../src/database/prisma.service';
import { ContentStoreModule } from '../src/modules/content/content-store.module';

describe('Foundation Startup Safety & DB Role Guards', () => {
  it('accepts localhost / 127.0.0.1 / ::1 and local Unix socket DB URLs only', () => {
    expect(isLocalDatabaseUrl('postgresql://gym_app_user:pw@localhost:5432/gym_erp_central_staging')).toBe(true);
    expect(isLocalDatabaseUrl('postgresql://gym_app_user:pw@127.0.0.1:5432/gym_erp_central_staging')).toBe(true);
    expect(isLocalDatabaseUrl('postgresql://gym_app_user:pw@[::1]:5432/gym_erp_central_staging')).toBe(true);
    expect(isLocalDatabaseUrl('postgresql://user@localhost/gym_erp_central_staging?host=/var/run/postgresql')).toBe(true);

    expect(isLocalDatabaseUrl('postgresql://user:pw@ep-calm-pond.us-east-2.aws.neon.tech/neondb')).toBe(false);
    expect(isLocalDatabaseUrl('postgresql://user:pw@10.0.1.25:5432/gym_erp')).toBe(false);
    expect(isLocalDatabaseUrl('postgresql://user:pw@localhost/db?host=remote.db.internal')).toBe(false);
    expect(isLocalDatabaseUrl('not-a-valid-url')).toBe(false);
  });

  it('refuses startup if DEV_AUTH=true and NODE_ENV=production', () => {
    expect(() =>
      validateDevAuthStartup({
        nodeEnv: 'production',
        devAuth: 'true',
        databaseUrl: 'postgresql://gym_app_user:pw@127.0.0.1:5432/gym_erp_central_staging',
      }),
    ).toThrow(/NODE_ENV=production/);
  });

  it('refuses startup if DEV_AUTH=true and DATABASE_URL is not localhost', () => {
    expect(() =>
      validateDevAuthStartup({
        nodeEnv: 'development',
        devAuth: 'true',
        databaseUrl: 'postgresql://gym_app_user:pw@ep-demo.aws.neon.tech/neondb?sslmode=require',
      }),
    ).toThrow(/localhost/);
  });

  it('refuses startup if DEV_AUTH=true and ADMIN_DATABASE_URL is not localhost', () => {
    expect(() =>
      validateDevAuthStartup({
        nodeEnv: 'development',
        devAuth: 'true',
        databaseUrl: 'postgresql://gym_app_user:pw@127.0.0.1:5432/gym_erp_central_staging',
        adminDatabaseUrl: 'postgresql://neondb_owner:pw@ep-demo.aws.neon.tech/neondb',
      }),
    ).toThrow(/ADMIN_DATABASE_URL/);
  });

  it('logs a loud warning when DEV_AUTH=true on localhost in non-production', () => {
    const warn = jest.fn();
    const res = validateDevAuthStartup(
      {
        nodeEnv: 'development',
        devAuth: 'true',
        databaseUrl: 'postgresql://gym_app_user:pw@127.0.0.1:5432/gym_erp_central_staging',
      },
      { warn },
    );

    expect(res.devAuthEnabled).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('DEV_AUTH=true IS ENABLED');
  });

  it('refuses startup if AUTH_MODE=dev and NODE_ENV=production', () => {
    expect(() =>
      validateDevAuthStartup({
        nodeEnv: 'production',
        authMode: 'dev',
        devAuth: 'false',
        databaseUrl: 'postgresql://gym_app_user:pw@127.0.0.1:5432/gym_erp_central_staging',
      }),
    ).toThrow(/AUTH_MODE=dev/);
  });

  it('refuses startup if AUTH_MODE=jwt without AUTH_JWT_SECRET of at least 32 chars', () => {
    expect(() =>
      validateDevAuthStartup({
        nodeEnv: 'production',
        authMode: 'jwt',
        databaseUrl: 'postgresql://gym_app_user:pw@ep-demo.aws.neon.tech/neondb?sslmode=require',
      }),
    ).toThrow(/AUTH_JWT_SECRET/);

    expect(() =>
      validateDevAuthStartup({
        nodeEnv: 'production',
        authMode: 'jwt',
        authJwtSecret: 'too-short-secret',
        databaseUrl: 'postgresql://gym_app_user:pw@ep-demo.aws.neon.tech/neondb?sslmode=require',
      }),
    ).toThrow(/AUTH_JWT_SECRET/);

    const ok = validateDevAuthStartup({
      nodeEnv: 'production',
      authMode: 'jwt',
      authJwtSecret: '0123456789abcdef0123456789abcdef',
      databaseUrl: 'postgresql://gym_app_user:pw@ep-demo.aws.neon.tech/neondb?sslmode=require',
    });
    expect(ok).toEqual({ authMode: 'jwt', devAuthEnabled: false });
  });

  it('refuses PrismaService startup if DATABASE_URL connects as a superuser or BYPASSRLS role', async () => {
    const config = new ConfigService({
      NODE_ENV: 'test',
      DEV_AUTH: 'false',
      DATABASE_URL: 'postgresql://abdul-razack-a@localhost/gym_erp_central_staging?host=/var/run/postgresql',
    });

    const service = new PrismaService(config);
    await expect(service.onModuleInit()).rejects.toThrow(/NOBYPASSRLS \/ NOSUPERUSER/);
  });

  it('refuses startup when FAKE_CONTENT_STORE=true under NODE_ENV=production or AUTH_MODE=jwt', async () => {
    expect(() =>
      validateFakeContentStoreStartup({
        nodeEnv: 'production',
        authMode: 'dev',
        devAuth: 'true',
        fakeContentStore: 'true',
      }),
    ).toThrow(/NODE_ENV=production/);

    expect(() =>
      validateFakeContentStoreStartup({
        nodeEnv: 'test',
        authMode: 'jwt',
        devAuth: 'false',
        fakeContentStore: 'true',
      }),
    ).toThrow(/AUTH_MODE=dev/);

    expect(() =>
      validateFakeContentStoreStartup({
        nodeEnv: 'test',
        fakeContentStore: 'true',
      }),
    ).toThrow(/AUTH_MODE=dev/);

    const prodPrismaConfig = new ConfigService({
      NODE_ENV: 'production',
      AUTH_MODE: 'jwt',
      AUTH_JWT_SECRET: '0123456789abcdef0123456789abcdef',
      DATABASE_URL: 'postgresql://gym_app_user:pw@127.0.0.1:5432/gym_erp_central_staging',
      FAKE_CONTENT_STORE: 'true',
    });
    expect(() => new PrismaService(prodPrismaConfig)).toThrow(/FAKE_CONTENT_STORE=true/);

    const origNodeEnv = process.env.NODE_ENV;
    const origFake = process.env.FAKE_CONTENT_STORE;
    process.env.NODE_ENV = 'production';
    process.env.FAKE_CONTENT_STORE = 'true';
    try {
      await expect(
        Test.createTestingModule({
          imports: [
            ConfigModule.forRoot({
              isGlobal: true,
              ignoreEnvFile: true,
              load: [
                () => ({
                  NODE_ENV: 'production',
                  AUTH_MODE: 'dev',
                  FAKE_CONTENT_STORE: 'true',
                }),
              ],
            }),
            ContentStoreModule,
          ],
        }).compile(),
      ).rejects.toThrow(/NODE_ENV=production/);
    } finally {
      process.env.NODE_ENV = origNodeEnv;
      if (origFake === undefined) {
        delete process.env.FAKE_CONTENT_STORE;
      } else {
        process.env.FAKE_CONTENT_STORE = origFake;
      }
    }
  });

  it('allows FAKE_CONTENT_STORE=true only when NODE_ENV=test/development and AUTH_MODE=dev', () => {
    const warn = jest.fn();
    expect(
      validateFakeContentStoreStartup(
        {
          nodeEnv: 'test',
          authMode: 'dev',
          devAuth: 'true',
          fakeContentStore: 'true',
        },
        { warn },
      ),
    ).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('FAKE_CONTENT_STORE=true');
  });

  it('validates CORS_ORIGINS and TRUST_PROXY strictly (rejects wildcard and empty prod CORS)', () => {
    expect(
      parseCorsOrigins('https://app.example.com, https://admin.example.com/path/', {
        isProduction: true,
      }),
    ).toEqual(['https://app.example.com', 'https://admin.example.com']);

    expect(() => parseCorsOrigins('*', { isProduction: true })).toThrow(/wildcard/i);
    expect(() => parseCorsOrigins('https://app.example.com,*', { isProduction: false })).toThrow(
      /wildcard/i,
    );
    expect(() => parseCorsOrigins('', { isProduction: true })).toThrow(/CORS_ORIGINS/);
    expect(() => parseCorsOrigins('ftp://app.example.com', { isProduction: true })).toThrow(
      /http or https/i,
    );

    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback')).toBe('loopback');
    expect(parseTrustProxy('loopback, 10.0.0.1')).toEqual(['loopback', '10.0.0.1']);
  });

  it('fails fast on weak/missing production boot env and passes when complete valid production env is provided', () => {
    const validProdEnv = {
      nodeEnv: 'production',
      authMode: 'jwt',
      devAuth: 'false',
      fakeContentStore: 'false',
      databaseUrl: 'postgresql://gym_app_user:pw@ep-demo.aws.neon.tech/gym_erp_central?sslmode=require',
      adminDatabaseUrl:
        'postgresql://gym_admin_user:pw@ep-demo.aws.neon.tech/gym_erp_central?sslmode=require',
      authJwtSecret: 'prod_jwt_secret_with_more_than_thirty_two_characters_1234',
      googleClientId: '123456-abc.apps.googleusercontent.com',
      providerEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      corsOrigins: 'https://app.gymerp.com',
    };

    const ok = validateProductionBootEnv(validProdEnv);
    expect(ok).toEqual({
      authMode: 'jwt',
      devAuthEnabled: false,
      corsOrigins: ['https://app.gymerp.com'],
    });

    expect(() => validateProductionBootEnv({ ...validProdEnv, adminDatabaseUrl: '' })).toThrow(
      /ADMIN_DATABASE_URL/,
    );
    expect(() =>
      validateProductionBootEnv({ ...validProdEnv, authJwtSecret: 'short-secret' }),
    ).toThrow(/AUTH_JWT_SECRET/);
    expect(() => validateProductionBootEnv({ ...validProdEnv, googleClientId: '' })).toThrow(
      /GOOGLE_CLIENT_ID/,
    );
    expect(() =>
      validateProductionBootEnv({ ...validProdEnv, providerEncryptionKey: 'not-hex' }),
    ).toThrow(/PROVIDER_ENCRYPTION_KEY/);
    expect(() => validateProductionBootEnv({ ...validProdEnv, corsOrigins: '' })).toThrow(
      /CORS_ORIGINS/,
    );
    expect(() => validateProductionBootEnv({ ...validProdEnv, authMode: undefined })).toThrow(
      /AUTH_MODE/,
    );
  });
});

