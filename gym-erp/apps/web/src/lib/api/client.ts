import { authProvider } from '../auth/auth-provider';
import {
  ApiError,
  extractApiFieldErrors,
  toFriendlyErrorMessage,
} from './error-messages';
import type { paths } from './schema';

export type ApiPath = keyof paths;
export type HttpMethod = 'get' | 'post' | 'patch' | 'put' | 'delete';

export interface ActiveTenantHeadersState {
  gymId: string | null;
  branchId: string | null;
}

let currentTenantHeaders: ActiveTenantHeadersState = {
  gymId: null,
  branchId: null,
};

let unauthorizedHandler: (() => void | Promise<void>) | null = null;

export function setActiveTenantHeaders(next: ActiveTenantHeadersState): void {
  currentTenantHeaders = {
    gymId: next.gymId,
    branchId: next.branchId,
  };
}

export function setUnauthorizedHandler(handler: (() => void | Promise<void>) | null): void {
  unauthorizedHandler = handler;
}

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!configured) {
    throw new ApiError('API base URL is not configured (NEXT_PUBLIC_API_URL).', 500);
  }
  return configured.replace(/\/$/, '');
}

function buildRequestUrl(path: string, query?: Record<string, string | number | boolean | undefined>): string {
  const baseUrl = getApiBaseUrl();
  const normalizedPath =
    baseUrl.endsWith('/api/v1') && path.startsWith('/api/v1')
      ? path.slice('/api/v1'.length)
      : path;

  const url = new URL(`${baseUrl}${normalizedPath}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && String(value) !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  skipTenantHeaders?: boolean;
  skipUnauthorizedRedirect?: boolean;
  gymIdOverride?: string | null;
  branchIdOverride?: string | null;
  signal?: AbortSignal;
}

export async function apiRequest<TResponse>(
  path: ApiPath | (string & {}),
  options: ApiRequestOptions = {},
): Promise<TResponse> {
  const {
    method = 'GET',
    body,
    query,
    skipTenantHeaders = false,
    skipUnauthorizedRedirect = false,
    gymIdOverride,
    branchIdOverride,
    signal,
  } = options;

  const authHeaders = await authProvider.getAuthHeaders();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...authHeaders,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (!skipTenantHeaders) {
    const activeGymId = gymIdOverride !== undefined ? gymIdOverride : currentTenantHeaders.gymId;
    const activeBranchId =
      branchIdOverride !== undefined ? branchIdOverride : currentTenantHeaders.branchId;

    if (activeGymId) {
      headers['x-gym-id'] = activeGymId;
    }
    if (activeBranchId) {
      headers['x-branch-id'] = activeBranchId;
    }
  }

  let response: Response;
  try {
    response = await fetch(buildRequestUrl(String(path), query), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('Unable to reach the server. Please check your connection and try again.', 0);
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
    if (response.status === 401 && !skipUnauthorizedRedirect && unauthorizedHandler) {
      await unauthorizedHandler();
    }

    const errRecord =
      parsed && typeof parsed === 'object' ? (parsed as { message?: unknown; code?: unknown }) : {};
    const code = typeof errRecord.code === 'string' ? errRecord.code : undefined;
    const friendly = toFriendlyErrorMessage(response.status, errRecord.message);
    const { field, fieldErrors } = extractApiFieldErrors(parsed);
    throw new ApiError(friendly, response.status, { code, field, fieldErrors });
  }

  return parsed as TResponse;
}

export const apiClient = {
  get<TResponse>(path: ApiPath | (string & {}), options?: Omit<ApiRequestOptions, 'method' | 'body'>) {
    return apiRequest<TResponse>(path, { ...options, method: 'GET' });
  },
  post<TResponse>(path: ApiPath | (string & {}), body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) {
    return apiRequest<TResponse>(path, { ...options, method: 'POST', body });
  },
  patch<TResponse>(path: ApiPath | (string & {}), body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) {
    return apiRequest<TResponse>(path, { ...options, method: 'PATCH', body });
  },
  delete<TResponse>(path: ApiPath | (string & {}), options?: Omit<ApiRequestOptions, 'method' | 'body'>) {
    return apiRequest<TResponse>(path, { ...options, method: 'DELETE' });
  },
};
