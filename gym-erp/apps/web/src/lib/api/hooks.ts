'use client';

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { apiClient, apiRequest } from './client';
import type { ApiError } from './error-messages';
import {
  buildApiPath,
  type ApiPaths,
  type ApiQuery,
  type ApiResponse,
} from './types';
import { useActiveGym } from '../auth/session-context';
import { useToast } from '@/components/ui/toast';

export interface UseListOptions<P extends keyof ApiPaths> {
  query?: ApiQuery<P, 'get'>;
  enabled?: boolean;
  skipTenantHeaders?: boolean;
  gymIdOverride?: string | null;
  branchIdOverride?: string | null;
  refetchInterval?: number | false;
  staleTime?: number;
  refetchOnMount?: boolean | 'always';
}

export function useList<P extends keyof ApiPaths>(path: P, options: UseListOptions<P> = {}) {
  const { activeGym, activeBranchId } = useActiveGym();
  const effectiveGymId =
    options.gymIdOverride !== undefined ? options.gymIdOverride : (activeGym?.gymId ?? null);
  const effectiveBranchId =
    options.branchIdOverride !== undefined ? options.branchIdOverride : activeBranchId;

  const tenantReady = Boolean(options.skipTenantHeaders || effectiveGymId);

  return useQuery<ApiResponse<P, 'get'>, ApiError>({
    queryKey: [path, effectiveGymId, effectiveBranchId, options.query ?? null],
    queryFn: () =>
      apiClient.get<ApiResponse<P, 'get'>>(path, {
        query: options.query as Record<string, string | number | boolean | undefined> | undefined,
        skipTenantHeaders: options.skipTenantHeaders,
        gymIdOverride: options.gymIdOverride,
        branchIdOverride: options.branchIdOverride,
      }),
    enabled: tenantReady && (options.enabled ?? true),
    placeholderData: (previousData, previousQuery) => {
      const prevKey = previousQuery?.queryKey;
      if (!Array.isArray(prevKey)) return undefined;
      return prevKey[0] === path &&
        prevKey[1] === effectiveGymId &&
        prevKey[2] === effectiveBranchId
        ? previousData
        : undefined;
    },
    retry: (failureCount, error) =>
      error.status === 422 || error.status === 429 ? false : failureCount < 3,
    refetchInterval: options.refetchInterval,
    staleTime: options.staleTime,
    refetchOnMount: options.refetchOnMount,
  });
}

export interface UseOneOptions {
  params: Record<string, string>;
  enabled?: boolean;
  skipTenantHeaders?: boolean;
}

export function useOne<P extends keyof ApiPaths>(path: P, options: UseOneOptions) {
  const { activeGym, activeBranchId } = useActiveGym();
  const resolvedPath = buildApiPath(String(path), options.params);
  const hasAllParams = Object.values(options.params).every((v) => v.trim().length > 0);
  const tenantReady = Boolean(options.skipTenantHeaders || activeGym?.gymId);

  return useQuery<ApiResponse<P, 'get'>, ApiError>({
    queryKey: [path, options.params, activeGym?.gymId ?? null, activeBranchId],
    queryFn: () =>
      apiClient.get<ApiResponse<P, 'get'>>(resolvedPath, {
        skipTenantHeaders: options.skipTenantHeaders,
      }),
    enabled: tenantReady && hasAllParams && (options.enabled ?? true),
    retry: (failureCount, error) =>
      error.status === 422 || error.status === 429 ? false : failureCount < 3,
  });
}

export interface UseMutateOptions<TInput, TData> {
  mutationFn: (input: TInput) => Promise<TData>;
  invalidateKeys?: readonly QueryKey[];
  successMessage?: string | ((data: TData, input: TInput) => string);
  errorMessage?: string | ((error: ApiError) => string);
  silentSuccessToast?: boolean;
  silentErrorToast?: boolean;
  onSuccess?: (data: TData, input: TInput) => void | Promise<void>;
  onError?: (error: ApiError, input: TInput) => void | Promise<void>;
}

export function useMutate<TInput, TData>(options: UseMutateOptions<TInput, TData>) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation<TData, ApiError, TInput>({
    mutationFn: options.mutationFn,
    onSuccess: async (data, variables) => {
      if (options.invalidateKeys && options.invalidateKeys.length > 0) {
        await Promise.all(
          options.invalidateKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        );
      }
      if (!options.silentSuccessToast && options.successMessage) {
        const message =
          typeof options.successMessage === 'function'
            ? options.successMessage(data, variables)
            : options.successMessage;
        showToast({ variant: 'success', title: message });
      }
      await options.onSuccess?.(data, variables);
    },
    onError: async (error, variables) => {
      if (!options.silentErrorToast) {
        const message =
          typeof options.errorMessage === 'function'
            ? options.errorMessage(error)
            : (options.errorMessage ?? error.message);
        showToast({ variant: 'error', title: message });
      }
      await options.onError?.(error, variables);
    },
  });
}

export function typedApiRequest<
  P extends keyof ApiPaths,
  M extends 'get' | 'post' | 'patch' | 'put' | 'delete',
>(
  pathTemplate: P,
  options: {
    method: M;
    params?: Record<string, string>;
    query?: Record<string, string | number | boolean | undefined>;
    body?: unknown;
    skipTenantHeaders?: boolean;
    gymIdOverride?: string | null;
    branchIdOverride?: string | null;
  },
): Promise<ApiResponse<P, M>> {
  const resolved = buildApiPath(String(pathTemplate), options.params);
  return apiRequest<ApiResponse<P, M>>(resolved, {
    method: options.method.toUpperCase() as 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    query: options.query,
    body: options.body,
    skipTenantHeaders: options.skipTenantHeaders,
    gymIdOverride: options.gymIdOverride,
    branchIdOverride: options.branchIdOverride,
  });
}

