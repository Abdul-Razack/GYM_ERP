'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { apiClient } from '@/lib/api/client';
import type { DevUserOption } from '@/lib/auth/auth-provider';
import { loadRecentDevUsers } from '@/lib/auth/dev-auth-provider';

const devLoginSchema = z.object({
  userId: z.string().trim().min(1, 'Please select a test user or enter an account key.'),
});

type DevLoginFormValues = z.infer<typeof devLoginSchema>;

interface ApiDevUserRecord {
  id: string;
  name: string;
  roleLabel: string;
}

function getConfiguredDevUsers(): DevUserOption[] {
  const raw = process.env.NEXT_PUBLIC_DEV_USERS?.trim();
  if (!raw) return [];

  if (raw.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is DevUserOption =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Record<string, unknown>).id === 'string' &&
          typeof (item as Record<string, unknown>).label === 'string' &&
          typeof (item as Record<string, unknown>).roleLabel === 'string',
      );
    } catch {
      return [];
    }
  }

  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [label, roleLabel, id] = entry.split('|').map((part) => part.trim());
      if (!label || !id) return null;
      return {
        id,
        label,
        roleLabel: roleLabel || 'Member',
      };
    })
    .filter((item): item is DevUserOption => item !== null);
}

export interface DevLoginFormProps {
  onSubmitUserId: (userId: string) => Promise<void>;
}

export function DevLoginForm({ onSubmitUserId }: DevLoginFormProps) {
  const [recentUsers] = useState<DevUserOption[]>(() => loadRecentDevUsers());
  const configuredUsers = useMemo(() => getConfiguredDevUsers(), []);

  const devUsersQuery = useQuery<ApiDevUserRecord[]>({
    queryKey: ['auth', 'dev-users'],
    queryFn: () =>
      apiClient.get<ApiDevUserRecord[]>('/api/v1/auth/dev-users', {
        skipTenantHeaders: true,
        skipUnauthorizedRedirect: true,
      }),
    enabled: configuredUsers.length === 0,
    retry: false,
  });

  const selectorUsers = useMemo(() => {
    const apiLoaded: DevUserOption[] = (devUsersQuery.data ?? []).map((item) => ({
      id: item.id,
      label: item.name,
      roleLabel: item.roleLabel,
    }));

    const merged = [...configuredUsers, ...apiLoaded];
    for (const recent of recentUsers) {
      if (!merged.some((item) => item.id === recent.id)) {
        merged.push(recent);
      }
    }
    return merged;
  }, [configuredUsers, devUsersQuery.data, recentUsers]);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<DevLoginFormValues>({
    resolver: zodResolver(devLoginSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: { userId: '' },
  });

  const currentUserId = watch('userId');

  const onDevSubmit = async (values: DevLoginFormValues) => {
    await onSubmitUserId(values.userId);
  };

  return (
    <form onSubmit={handleSubmit(onDevSubmit)} noValidate className="space-y-4">
      {selectorUsers.length > 0 ? (
        <div className="space-y-1.5">
          <label
            htmlFor="dev-user-select"
            className="block text-sm font-medium text-slate-800"
          >
            Quick user selector (Local Dev)
          </label>
          <select
            id="dev-user-select"
            name="devUserSelect"
            value={selectorUsers.some((item) => item.id === currentUserId) ? currentUserId : ''}
            onChange={(event) => {
              setValue('userId', event.target.value, {
                shouldValidate: true,
                shouldDirty: true,
              });
            }}
            className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="">Choose a local account</option>
            {selectorUsers.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} — {option.roleLabel}
              </option>
            ))}
          </select>
        </div>
      ) : devUsersQuery.isLoading ? (
        <div className="space-y-1.5" aria-label="Loading local test accounts...">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="dev-user-id"
          className="block text-sm font-medium text-slate-800"
        >
          Account key <span aria-hidden="true">*</span>
        </label>
        <input
          id="dev-user-id"
          type="text"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={errors.userId ? 'true' : undefined}
          aria-describedby={errors.userId ? 'dev-user-id-error' : 'dev-user-id-hint'}
          {...register('userId')}
          placeholder="Enter a local test account key"
          className="min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900"
        />
        <p id="dev-user-id-hint" className="text-xs text-slate-500">
          Local development sign-in sends your test header directly to the API.
        </p>
        {errors.userId ? (
          <p
            id="dev-user-id-error"
            aria-live="polite"
            className="text-xs font-medium text-rose-700"
          >
            {errors.userId.message}
          </p>
        ) : null}
      </div>

      <Button type="submit" disabled={isSubmitting} className="w-full" size="lg">
        {isSubmitting ? 'Signing in...' : 'Continue to workspace'}
      </Button>
      <div className="border-t border-slate-200 pt-3">
        <p className="mb-2 text-center text-xs text-slate-600">
          Setting up a new gym in local development?
        </p>
        <Link
          href="/onboarding"
          className="inline-flex min-h-10 w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50"
        >
          Create test gym
        </Link>
      </div>
    </form>
  );
}

