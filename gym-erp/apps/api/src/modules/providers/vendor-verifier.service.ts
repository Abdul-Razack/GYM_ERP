import { Injectable } from '@nestjs/common';
import { ProviderType } from '@gym-erp/database';

export const FIXED_NEON_API_BASE = 'https://console.neon.tech/api/v2';
export const FIXED_SANITY_API_BASE = 'https://api.sanity.io/v2021-06-07';

const ALLOWED_VENDOR_ORIGINS: Record<ProviderType, string> = {
  [ProviderType.NEON]: 'https://console.neon.tech',
  [ProviderType.SANITY]: 'https://api.sanity.io',
};

const REQUEST_TIMEOUT_MS = 8000;

export interface VendorVerifyInput {
  providerType: ProviderType;
  apiKey: string;
  projectRef?: string | null;
  dataset?: string;
}

export interface VendorVerifyResult {
  ok: boolean;
  httpStatus?: number;
  sanitizedError?: string;
  resolvedProjectRef?: string | null;
}

/**
 * Strips any potential token/credential leakage from vendor error messages before
 * persisting into DB lastErrorMessage or returning HTTP responses.
 */
export function sanitizeVendorError(rawMessage: string, apiKey?: string): string {
  let cleaned = rawMessage || 'Provider verification failed.';
  if (apiKey) {
    cleaned = cleaned.split(apiKey).join('[REDACTED]');
  }
  cleaned = cleaned
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]')
    .replace(/[A-Za-z0-9_-]{24,}/g, '[REDACTED_TOKEN]');
  return cleaned.slice(0, 240);
}

/**
 * Verifies Neon and Sanity API credentials strictly against pinned vendor HTTPS origins.
 * Redirects are disabled (`redirect: 'manual'`) and dynamic hosts/connection strings are forbidden.
 */
@Injectable()
export class VendorVerifierService {
  buildFixedVendorUrl(input: VendorVerifyInput): URL {
    const cleanProject = input.projectRef?.trim() || null;

    let urlStr: string;
    if (input.providerType === ProviderType.NEON) {
      urlStr = cleanProject
        ? `${FIXED_NEON_API_BASE}/projects/${encodeURIComponent(cleanProject)}`
        : `${FIXED_NEON_API_BASE}/projects?limit=1`;
    } else if (input.providerType === ProviderType.SANITY) {
      urlStr = cleanProject
        ? `${FIXED_SANITY_API_BASE}/projects/${encodeURIComponent(cleanProject)}`
        : `${FIXED_SANITY_API_BASE}/projects`;
    } else {
      throw new Error(`Unsupported provider type: ${String(input.providerType)}`);
    }

    const parsed = new URL(urlStr);
    const expectedOrigin = ALLOWED_VENDOR_ORIGINS[input.providerType];
    if (parsed.origin !== expectedOrigin || parsed.protocol !== 'https:') {
      throw new Error(`Refusing outbound request outside pinned origin ${expectedOrigin}.`);
    }
    return parsed;
  }

  async verifyConnection(input: VendorVerifyInput): Promise<VendorVerifyResult> {
    const targetUrl = this.buildFixedVendorUrl(input);

    try {
      const response = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${input.apiKey}`,
          Accept: 'application/json',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.status >= 300 && response.status < 400) {
        return {
          ok: false,
          httpStatus: response.status,
          sanitizedError: `${input.providerType} API attempted unexpected HTTP redirect (${response.status}); blocked.`,
        };
      }

      if (!response.ok) {
        return {
          ok: false,
          httpStatus: response.status,
          sanitizedError: `${input.providerType} API returned HTTP ${response.status}.`,
        };
      }

      return {
        ok: true,
        httpStatus: response.status,
        resolvedProjectRef: input.projectRef ?? null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        sanitizedError: sanitizeVendorError(`${input.providerType} verification error: ${msg}`, input.apiKey),
      };
    }
  }
}

