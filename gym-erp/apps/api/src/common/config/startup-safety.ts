import { Logger } from '@nestjs/common';

export type AuthMode = 'dev' | 'jwt';

export interface StartupSafetyConfig {
  nodeEnv?: string;
  authMode?: string;
  devAuth?: string | boolean;
  authJwtSecret?: string;
  databaseUrl?: string;
  adminDatabaseUrl?: string;
  fakeContentStore?: string | boolean;
}

export interface ProductionBootConfig extends StartupSafetyConfig {
  googleClientId?: string;
  providerEncryptionKey?: string;
  corsOrigins?: string;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
export const MIN_JWT_SECRET_LENGTH = 32;
const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;

/**
 * Verifies that a PostgreSQL connection URI points strictly to localhost/loopback
 * or a local Unix domain socket. Fails closed on malformed URLs or remote hosts.
 */
export function isLocalDatabaseUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    return false;
  }

  const queryHost = parsed.searchParams.get('host');
  if (queryHost !== null) {
    const trimmedQueryHost = queryHost.trim();
    const isLocalSocket = trimmedQueryHost.startsWith('/');
    if (!isLocalSocket && !LOCAL_HOSTNAMES.has(trimmedQueryHost.toLowerCase())) {
      return false;
    }
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    return Boolean(queryHost && queryHost.trim().startsWith('/'));
  }

  return LOCAL_HOSTNAMES.has(host);
}

/**
 * Resolves effective API authentication mode (`dev` | `jwt`).
 * Preserves legacy DEV_AUTH behavior when AUTH_MODE is omitted.
 */
export function resolveAuthMode(rawAuthMode?: string | null): AuthMode {
  const trimmed = typeof rawAuthMode === 'string' ? rawAuthMode.trim().toLowerCase() : '';
  if (!trimmed) {
    return 'dev';
  }
  if (trimmed === 'dev' || trimmed === 'jwt') {
    return trimmed;
  }
  throw new Error(`Refusing startup: invalid AUTH_MODE "${rawAuthMode}". Expected "dev" or "jwt".`);
}

/**
 * Parses and validates comma-separated CORS origins.
 * Rejects wildcard `*` in all environments and empty origin lists in production.
 */
export function parseCorsOrigins(
  rawCorsOrigins?: string | null,
  options?: { isProduction?: boolean; legacyAllowedOrigins?: string | null },
): string[] {
  const isProd = Boolean(options?.isProduction);
  const effectiveRaw = isProd
    ? (rawCorsOrigins ?? '')
    : (rawCorsOrigins?.trim() ? rawCorsOrigins : (options?.legacyAllowedOrigins ?? ''));

  const entries = effectiveRaw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    if (isProd) {
      throw new Error('Refusing startup: CORS_ORIGINS must define at least one origin in production.');
    }
    return ['http://localhost:3000'];
  }

  const normalized: string[] = [];
  for (const entry of entries) {
    if (entry === '*' || entry.includes('*')) {
      throw new Error('Refusing startup: wildcard "*" is strictly forbidden in CORS_ORIGINS.');
    }
    let parsed: URL;
    try {
      parsed = new URL(entry);
    } catch {
      throw new Error(`Refusing startup: invalid origin "${entry}" in CORS_ORIGINS.`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Refusing startup: CORS origin "${entry}" must use http or https.`);
    }
    normalized.push(parsed.origin);
  }

  return Array.from(new Set(normalized));
}

/**
 * Parses Express `trust proxy` configuration from TRUST_PROXY env.
 * Defaults to false so spoofed X-Forwarded-For headers are ignored unless trusted.
 */
export function parseTrustProxy(rawTrustProxy?: string | null): boolean | number | string | string[] {
  const trimmed = typeof rawTrustProxy === 'string' ? rawTrustProxy.trim() : '';
  if (!trimmed || trimmed.toLowerCase() === 'false' || trimmed === '0') {
    return false;
  }
  if (trimmed.toLowerCase() === 'true') {
    return true;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const parts = trimmed
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (parts.length <= 1) {
    return parts[0] ?? false;
  }
  return parts;
}

/**
 * Enforces startup auth safety invariants:
 * - Refuses startup if AUTH_MODE=dev or DEV_AUTH=true when NODE_ENV=production.
 * - Refuses startup if DEV auth targets non-local DATABASE_URL/ADMIN_DATABASE_URL.
 * - Refuses startup if AUTH_MODE=jwt without AUTH_JWT_SECRET (min 32 chars).
 */
export function validateDevAuthStartup(
  config: StartupSafetyConfig,
  logger: Pick<Logger, 'warn'> = new Logger('StartupSafety'),
): { authMode: AuthMode; devAuthEnabled: boolean } {
  if (!config.databaseUrl || config.databaseUrl.trim() === '') {
    throw new Error('Refusing startup: DATABASE_URL is required.');
  }

  const authMode = resolveAuthMode(config.authMode);
  const explicitDevMode =
    typeof config.authMode === 'string' && config.authMode.trim().toLowerCase() === 'dev';
  const explicitDevFlag = config.devAuth === true || config.devAuth === 'true';
  const devDisabled = config.devAuth === false || config.devAuth === 'false';
  const isProd = (config.nodeEnv || '').toLowerCase() === 'production';

  if (explicitDevMode && isProd) {
    throw new Error('Refusing startup: AUTH_MODE=dev is strictly forbidden when NODE_ENV=production.');
  }

  if (explicitDevFlag && isProd) {
    throw new Error('Refusing startup: DEV_AUTH=true is strictly forbidden when NODE_ENV=production.');
  }

  const devAuthEnabled =
    authMode === 'dev' && (explicitDevFlag || (explicitDevMode && !devDisabled));

  if (devAuthEnabled || explicitDevFlag) {
    if (!isLocalDatabaseUrl(config.databaseUrl)) {
      throw new Error(
        'Refusing startup: DEV_AUTH=true is only permitted when DATABASE_URL targets localhost / 127.0.0.1 / ::1 or a local Unix socket.',
      );
    }

    if (config.adminDatabaseUrl && !isLocalDatabaseUrl(config.adminDatabaseUrl)) {
      throw new Error(
        'Refusing startup: DEV_AUTH=true is only permitted when ADMIN_DATABASE_URL targets localhost / 127.0.0.1 / ::1 or a local Unix socket.',
      );
    }

    logger.warn(
      '========================================================================\n' +
        'WARNING: DEV_AUTH=true IS ENABLED (x-user-id header authentication active).\n' +
        'Localhost development/Postman testing ONLY. TenantGuard still enforces\n' +
        'auth_get_user_accessible_gyms(userId) and gym_app_user PostgreSQL RLS.\n' +
        '========================================================================',
    );
  }

  if (authMode === 'jwt') {
    const secret = config.authJwtSecret ?? '';
    if (secret.length < MIN_JWT_SECRET_LENGTH) {
      throw new Error(
        `Refusing startup: AUTH_JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters when AUTH_MODE=jwt.`,
      );
    }
  }

  return { authMode, devAuthEnabled };
}

/**
 * Ensures FAKE_CONTENT_STORE=true can only ever activate in non-production test/dev
 * runs using dev header auth; refuses startup under NODE_ENV=production or AUTH_MODE=jwt.
 */
export function validateFakeContentStoreStartup(
  config: Pick<StartupSafetyConfig, 'nodeEnv' | 'authMode' | 'devAuth' | 'fakeContentStore'>,
  logger: Pick<Logger, 'warn'> = new Logger('StartupSafety'),
): boolean {
  const enabled = config.fakeContentStore === true || config.fakeContentStore === 'true';
  if (!enabled) {
    return false;
  }

  const nodeEnv = (config.nodeEnv || '').trim().toLowerCase();
  if (nodeEnv === 'production' || (nodeEnv !== 'test' && nodeEnv !== 'development')) {
    throw new Error(
      'Refusing startup: FAKE_CONTENT_STORE=true is strictly forbidden when NODE_ENV=production or outside test/development.',
    );
  }

  const authMode = resolveAuthMode(config.authMode);
  const explicitDevMode =
    typeof config.authMode === 'string' && config.authMode.trim().toLowerCase() === 'dev';
  const explicitDevFlag = config.devAuth === true || config.devAuth === 'true';
  if (authMode !== 'dev' || (!explicitDevMode && !explicitDevFlag)) {
    throw new Error(
      'Refusing startup: FAKE_CONTENT_STORE=true is only permitted when AUTH_MODE=dev.',
    );
  }

  logger.warn(
    'WARNING: FAKE_CONTENT_STORE=true IS ENABLED (in-memory test content store only).',
  );
  return true;
}

/**
 * Fail-fast production boot verification. Never weakens non-production safety guards;
 * enforces strict secret strength, JWT mode, encryption key, Google client ID, and CORS allowlist.
 */
export function validateProductionBootEnv(
  config: ProductionBootConfig,
  logger: Pick<Logger, 'warn'> = new Logger('StartupSafety'),
): { authMode: AuthMode; devAuthEnabled: boolean; corsOrigins: string[] } {
  const safety = validateDevAuthStartup(config, logger);
  validateFakeContentStoreStartup(config, logger);

  const isProd = (config.nodeEnv || '').trim().toLowerCase() === 'production';
  const corsOrigins = parseCorsOrigins(config.corsOrigins, { isProduction: isProd });

  if (!isProd) {
    return { ...safety, corsOrigins };
  }

  if (safety.authMode !== 'jwt') {
    throw new Error('Refusing startup: AUTH_MODE=jwt is required when NODE_ENV=production.');
  }

  if (!config.adminDatabaseUrl || config.adminDatabaseUrl.trim() === '') {
    throw new Error('Refusing startup: ADMIN_DATABASE_URL is required in production.');
  }

  const jwtSecret = (config.authJwtSecret ?? '').trim();
  if (
    jwtSecret.length < MIN_JWT_SECRET_LENGTH ||
    jwtSecret.startsWith('REPLACE_WITH_') ||
    jwtSecret === 'change-me-in-production'
  ) {
    throw new Error(
      `Refusing startup: AUTH_JWT_SECRET must be a strong non-placeholder secret of at least ${MIN_JWT_SECRET_LENGTH} characters in production.`,
    );
  }

  const googleClientId = (config.googleClientId ?? '').trim();
  if (!googleClientId || googleClientId.startsWith('REPLACE_WITH_')) {
    throw new Error('Refusing startup: GOOGLE_CLIENT_ID is required in production.');
  }

  const encKey = (config.providerEncryptionKey ?? '').trim();
  if (!HEX_64_REGEX.test(encKey)) {
    throw new Error(
      'Refusing startup: PROVIDER_ENCRYPTION_KEY must be a 64-character hex key in production.',
    );
  }

  return { ...safety, corsOrigins };
}

/**
 * Reports whether required runtime configuration keys are set without returning secret values.
 */
export function getReadinessConfigCheck(config: ProductionBootConfig): {
  ok: boolean;
  missingOrInvalid: string[];
} {
  const missingOrInvalid: string[] = [];
  const isProd = (config.nodeEnv || '').trim().toLowerCase() === 'production';

  if (!config.databaseUrl?.trim()) {
    missingOrInvalid.push('DATABASE_URL');
  }

  let authMode: AuthMode | null = null;
  try {
    authMode = resolveAuthMode(config.authMode);
  } catch {
    missingOrInvalid.push('AUTH_MODE');
  }

  if (isProd) {
    if (!config.adminDatabaseUrl?.trim()) missingOrInvalid.push('ADMIN_DATABASE_URL');
    if (authMode !== 'jwt') missingOrInvalid.push('AUTH_MODE');
    if (!config.authJwtSecret || config.authJwtSecret.trim().length < MIN_JWT_SECRET_LENGTH) {
      missingOrInvalid.push('AUTH_JWT_SECRET');
    }
    if (!config.googleClientId?.trim()) missingOrInvalid.push('GOOGLE_CLIENT_ID');
    if (!HEX_64_REGEX.test((config.providerEncryptionKey ?? '').trim())) {
      missingOrInvalid.push('PROVIDER_ENCRYPTION_KEY');
    }
    try {
      parseCorsOrigins(config.corsOrigins, { isProduction: true });
    } catch {
      missingOrInvalid.push('CORS_ORIGINS');
    }
  } else if (authMode === 'jwt') {
    if (!config.authJwtSecret || config.authJwtSecret.trim().length < MIN_JWT_SECRET_LENGTH) {
      missingOrInvalid.push('AUTH_JWT_SECRET');
    }
  }

  return {
    ok: missingOrInvalid.length === 0,
    missingOrInvalid,
  };
}
