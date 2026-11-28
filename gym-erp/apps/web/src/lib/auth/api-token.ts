import { SignJWT } from 'jose';

export const API_JWT_ISSUER = 'gym-erp-web';
export const API_JWT_AUDIENCE = 'gym-erp-api';
export const API_JWT_TTL_SECONDS = 15 * 60;
export const API_JWT_REFRESH_BUFFER_SECONDS = 120;

export function getApiExchangeUrl(): string {
  const raw =
    process.env.API_INTERNAL_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    '';
  if (!raw) {
    throw new Error('API_INTERNAL_URL or NEXT_PUBLIC_API_URL must be configured for Google auth.');
  }
  const cleanOrigin = raw.replace(/\/$/, '').replace(/\/api\/v1$/, '');
  return `${cleanOrigin}/api/v1/auth/exchange`;
}

export async function mintApiAccessToken(
  userId: string,
  secretValue = process.env.AUTH_JWT_SECRET,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<{ token: string; expiresAt: number }> {
  if (!secretValue || secretValue.length < 32) {
    throw new Error('AUTH_JWT_SECRET must be configured with at least 32 characters.');
  }

  const expiresAt = nowSeconds + API_JWT_TTL_SECONDS;
  const secretKey = new TextEncoder().encode(secretValue);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(API_JWT_ISSUER)
    .setAudience(API_JWT_AUDIENCE)
    .setIssuedAt(nowSeconds)
    .setExpirationTime(expiresAt)
    .sign(secretKey);

  return { token, expiresAt };
}

export async function exchangeGoogleIdToken(
  idToken: string,
  exchangeUrl = getApiExchangeUrl(),
): Promise<{ userId?: string; error?: string }> {
  let response: Response;
  try {
    response = await fetch(exchangeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id_token: idToken }),
      cache: 'no-store',
    });
  } catch {
    return { error: 'Unable to reach the sign-in service. Please try again.' };
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const msg =
      parsed && typeof parsed === 'object' && typeof (parsed as { message?: unknown }).message === 'string'
        ? (parsed as { message: string }).message
        : 'Unable to sign in with Google right now.';
    return { error: msg };
  }

  const userId =
    parsed && typeof parsed === 'object' && typeof (parsed as { userId?: unknown }).userId === 'string'
      ? (parsed as { userId: string }).userId.trim()
      : '';

  if (!userId) {
    return { error: 'Invalid response from sign-in service.' };
  }

  return { userId };
}

export function shouldRefreshApiToken(
  expiresAt?: number,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!expiresAt) return true;
  return expiresAt - nowSeconds <= API_JWT_REFRESH_BUFFER_SECONDS;
}

