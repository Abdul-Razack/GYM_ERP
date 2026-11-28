import { INestApplication, RawBodyRequest, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import express, { type Request } from 'express';
import helmet from 'helmet';
import { requestContextMiddleware } from '../logging/request-context';
import {
  parseCorsOrigins,
  parseTrustProxy,
  validateProductionBootEnv,
} from './startup-safety';

export const JSON_BODY_LIMIT = '100kb';

export interface HardenedAppOptions {
  enableSwagger?: boolean;
  corsOriginsOverride?: string;
}

export function configureHardenedApp(
  app: INestApplication,
  options: HardenedAppOptions = {},
): { corsOrigins: string[]; swaggerEnabled: boolean } {
  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
  const isProd = (nodeEnv ?? '').trim().toLowerCase() === 'production';

  const boot = validateProductionBootEnv({
    nodeEnv,
    authMode: configService.get<string>('AUTH_MODE') ?? process.env.AUTH_MODE,
    devAuth: configService.get<string>('DEV_AUTH') ?? process.env.DEV_AUTH,
    authJwtSecret: configService.get<string>('AUTH_JWT_SECRET') ?? process.env.AUTH_JWT_SECRET,
    databaseUrl: configService.get<string>('DATABASE_URL') ?? process.env.DATABASE_URL,
    adminDatabaseUrl:
      configService.get<string>('ADMIN_DATABASE_URL') ?? process.env.ADMIN_DATABASE_URL,
    fakeContentStore:
      configService.get<string>('FAKE_CONTENT_STORE') ?? process.env.FAKE_CONTENT_STORE,
    googleClientId: configService.get<string>('GOOGLE_CLIENT_ID') ?? process.env.GOOGLE_CLIENT_ID,
    providerEncryptionKey:
      configService.get<string>('PROVIDER_ENCRYPTION_KEY') ?? process.env.PROVIDER_ENCRYPTION_KEY,
    corsOrigins:
      options.corsOriginsOverride ??
      configService.get<string>('CORS_ORIGINS') ??
      process.env.CORS_ORIGINS ??
      (!isProd
        ? (configService.get<string>('ALLOWED_ORIGINS') ?? process.env.ALLOWED_ORIGINS)
        : undefined),
  });

  const allowedOriginSet = new Set(boot.corsOrigins);

  const expressApp = app.getHttpAdapter().getInstance() as express.Express;
  expressApp.disable('x-powered-by');
  expressApp.set(
    'trust proxy',
    parseTrustProxy(configService.get<string>('TRUST_PROXY') ?? process.env.TRUST_PROXY),
  );

  // Request ID + AsyncLocalStorage context first so even 400/413/429 responses get x-request-id
  app.use(requestContextMiddleware);

  // Security headers via Helmet (disables x-powered-by, sets nosniff, X-Frame-Options, HSTS, etc.)
  app.use(helmet());

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      callback(null, allowedOriginSet.has(origin));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-user-id',
      'x-gym-id',
      'x-branch-id',
      'x-request-id',
      'x-webhook-timestamp',
      'x-webhook-signature',
    ],
    exposedHeaders: ['x-request-id'],
  });

  // Explicit 100kb payload limit while retaining rawBody Buffer for webhook HMAC verification
  app.use(
    express.json({
      limit: JSON_BODY_LIMIT,
      verify: (req, _res, buf) => {
        (req as RawBodyRequest<Request>).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ limit: JSON_BODY_LIMIT, extended: true }));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.setGlobalPrefix('api/v1');

  const swaggerEnvFlag =
    (configService.get<string>('SWAGGER_ENABLED') ?? process.env.SWAGGER_ENABLED ?? '')
      .trim()
      .toLowerCase() === 'true';
  const swaggerEnabled = options.enableSwagger ?? (!isProd || swaggerEnvFlag);

  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('GymERP API')
      .setDescription('Multi-tenant Gym Management SaaS API (V2.3)')
      .setVersion('2.3')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
      .addApiKey({ type: 'apiKey', name: 'x-user-id', in: 'header' }, 'x-user-id')
      .addApiKey({ type: 'apiKey', name: 'x-gym-id', in: 'header' }, 'x-gym-id')
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  return {
    corsOrigins: parseCorsOrigins(boot.corsOrigins.join(','), { isProduction: isProd }),
    swaggerEnabled,
  };
}

