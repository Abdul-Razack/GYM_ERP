export function resolveConnectSrcOrigins(): string[] {
  const origins = new Set<string>(["'self'"]);
  for (const candidate of [process.env.NEXT_PUBLIC_API_URL, process.env.API_INTERNAL_URL]) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin);
    } catch {
      // Ignore relative paths such as /api/v1
    }
  }
  return Array.from(origins);
}

export function buildCspHeader(options?: { nonce?: string; isDev?: boolean }): string {
  const nonce = options?.nonce;
  const isDev = options?.isDev ?? process.env.NODE_ENV === 'development';

  const scriptParts = [
    "'self'",
    nonce ? `'nonce-${nonce}'` : '',
    nonce ? "'strict-dynamic'" : '',
    isDev ? "'unsafe-eval'" : '',
  ].filter(Boolean);

  const connectSources = resolveConnectSrcOrigins();

  return [
    "default-src 'self'",
    `script-src ${scriptParts.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src ${connectSources.join(' ')}`,
    "form-action 'self' https://accounts.google.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}

export const STATIC_SECURITY_HEADERS = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
] as const;

export function buildSecurityHeaderPairs(nonce?: string): Array<{ key: string; value: string }> {
  return [
    { key: 'Content-Security-Policy', value: buildCspHeader({ nonce }) },
    ...STATIC_SECURITY_HEADERS,
  ];
}

