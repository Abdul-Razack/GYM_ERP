'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { StatusBadge } from '@/components/members/member-status-badge';
import { applyApiFormErrors } from '@/components/shared/form-dialog';
import { FormCardSkeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';

type GymRecord = ApiSchemas['GymViewDto'];
type UpdateGymProfileDto = ApiSchemas['UpdateGymProfileDto'];

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
] as const;

const gymProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Gym name is required.')
    .max(120, 'Gym name must be 120 characters or fewer.'),
  description: z.string().trim(),
  logoUrl: z
    .string()
    .trim()
    .max(500, 'Logo URL must be 500 characters or fewer.')
    .refine((val) => val === '' || /^(\/|https?:\/\/).+/i.test(val), {
      message: 'Logo URL must start with https://, http://, or /.',
    }),
  timezone: z.string().trim().min(1, 'Timezone is required.'),
  phone: z
    .string()
    .trim()
    .refine((val) => val === '' || /^[+\d\s()-]{7,20}$/.test(val), {
      message: 'Enter a valid phone number (7 to 20 digits or symbols).',
    }),
  email: z
    .string()
    .trim()
    .refine((val) => val === '' || z.string().email().safeParse(val).success, {
      message: 'Enter a valid email address.',
    }),
  address: z.string().trim(),
});

type GymProfileValues = z.infer<typeof gymProfileSchema>;

const KNOWN_FIELDS: readonly Path<GymProfileValues>[] = [
  'name',
  'description',
  'logoUrl',
  'timezone',
  'phone',
  'email',
  'address',
];

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface GymProfileTabProps {
  gymId: string;
  canEdit: boolean;
}

export function GymProfileTab({ gymId, canEdit }: GymProfileTabProps) {
  const formId = useId();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);

  const gymQuery = useOne('/api/v1/gyms/{gymId}', {
    params: { gymId },
    enabled: Boolean(gymId),
  });

  const form = useForm<GymProfileValues>({
    resolver: zodResolver(gymProfileSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      description: '',
      logoUrl: '',
      timezone: 'Asia/Kolkata',
      phone: '',
      email: '',
      address: '',
    },
  });

  const gym = gymQuery.data;
  const gymVersionKey = gym ? `${gym.id}:${gym.updatedAt}` : '';
  const { reset } = form;

  useEffect(() => {
    if (!gym) return;
    reset({
      name: gym.name,
      description: gym.description ?? '',
      logoUrl: gym.logoUrl ?? '',
      timezone: gym.timezone || 'Asia/Kolkata',
      phone: gym.phone ?? '',
      email: gym.email ?? '',
      address: gym.address ?? '',
    });
    setPreviewFailed(false);
    setSubmitError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gymVersionKey, reset]);

  const watchedLogoUrl = form.watch('logoUrl').trim();

  useEffect(() => {
    setPreviewFailed(false);
  }, [watchedLogoUrl]);

  const timezoneOptions = useMemo(() => {
    const current = gym?.timezone?.trim();
    if (current && !(COMMON_TIMEZONES as readonly string[]).includes(current)) {
      return [current, ...COMMON_TIMEZONES];
    }
    return [...COMMON_TIMEZONES];
  }, [gym?.timezone]);

  const updateMutation = useMutate<GymProfileValues, GymRecord>({
    invalidateKeys: [['/api/v1/gyms/{gymId}'], ['auth', 'me']],
    successMessage: 'Gym profile updated.',
    silentErrorToast: true,
    mutationFn: (values) => {
      const body: UpdateGymProfileDto = {
        name: values.name.trim(),
        description: emptyToNull(values.description),
        logoUrl: emptyToNull(values.logoUrl),
        timezone: values.timezone.trim(),
        phone: emptyToNull(values.phone),
        email: emptyToNull(values.email),
        address: emptyToNull(values.address),
      };
      return typedApiRequest('/api/v1/gyms/{gymId}', {
        method: 'patch',
        params: { gymId },
        body,
      });
    },
  });

  const handleSubmit = async (values: GymProfileValues) => {
    if (!canEdit) return;
    setSubmitError(null);
    try {
      await updateMutation.mutateAsync(values);
    } catch (error) {
      setSubmitError(applyApiFormErrors(error, form.setError, KNOWN_FIELDS));
    }
  };

  if (gymQuery.isLoading) {
    return <FormCardSkeleton label="Loading gym profile..." />;
  }

  if (gymQuery.error || !gym) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
      >
        <span>{gymQuery.error?.message ?? 'Unable to load gym profile right now.'}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void gymQuery.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const showPreviewImage = Boolean(watchedLogoUrl && /^(\/|https?:\/\/).+/i.test(watchedLogoUrl) && !previewFailed);

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>Gym profile</CardTitle>
          <p className="mt-1 text-sm text-slate-600">
            {canEdit
              ? 'Update your public gym name, contact details, logo, and display timezone.'
              : 'Read-only view of your gym contact details and operating settings.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="neutral">Currency: {gym.currency}</Badge>
          <StatusBadge kind="branch" status={gym.status} />
        </div>
      </CardHeader>

      <CardContent>
        <form
          onSubmit={form.handleSubmit(handleSubmit)}
          noValidate
          className="space-y-5"
        >
          {submitError ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
            >
              {submitError}
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <FormField
              id={`${formId}-name`}
              label="Gym name"
              required
              error={form.formState.errors.name?.message}
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  {...form.register('name')}
                  disabled={!canEdit || updateMutation.isPending}
                />
              )}
            </FormField>

            <FormField
              id={`${formId}-timezone`}
              label="Timezone"
              required
              error={form.formState.errors.timezone?.message}
            >
              {(a11y) => (
                <Select
                  {...a11y}
                  {...form.register('timezone')}
                  disabled={!canEdit || updateMutation.isPending}
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>

            <FormField
              id={`${formId}-phone`}
              label="Contact phone"
              error={form.formState.errors.phone?.message}
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  {...form.register('phone')}
                  disabled={!canEdit || updateMutation.isPending}
                  placeholder="e.g. +91 98765 43210"
                />
              )}
            </FormField>

            <FormField
              id={`${formId}-email`}
              label="Contact email"
              error={form.formState.errors.email?.message}
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  {...form.register('email')}
                  type="email"
                  disabled={!canEdit || updateMutation.isPending}
                  placeholder="e.g. hello@studio.in"
                />
              )}
            </FormField>
          </div>

          <FormField
            id={`${formId}-logoUrl`}
            label="Logo URL"
            hint="Enter an https:// image link or local /path to preview your gym logo."
            error={form.formState.errors.logoUrl?.message}
          >
            {(a11y) => (
              <div className="flex flex-wrap items-center gap-4">
                <div className="min-w-0 flex-1">
                  <Input
                    {...a11y}
                    {...form.register('logoUrl')}
                    disabled={!canEdit || updateMutation.isPending}
                    placeholder="https://example.com/logo.png"
                  />
                </div>
                {watchedLogoUrl ? (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    {showPreviewImage ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Arbitrary user-entered logo URLs cannot be fixed in next.config remotePatterns.
                      <img
                        src={watchedLogoUrl}
                        alt="Gym logo preview"
                        className="h-full w-full object-cover"
                        onError={() => setPreviewFailed(true)}
                      />
                    ) : (
                      <span className="px-1 text-center text-[10px] text-slate-500">
                        No preview
                      </span>
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </FormField>

          <FormField
            id={`${formId}-description`}
            label="Description"
            error={form.formState.errors.description?.message}
          >
            {(a11y) => (
              <Textarea
                {...a11y}
                {...form.register('description')}
                rows={3}
                disabled={!canEdit || updateMutation.isPending}
                placeholder="Short summary for members and receipts..."
              />
            )}
          </FormField>

          <FormField
            id={`${formId}-address`}
            label="Address"
            error={form.formState.errors.address?.message}
          >
            {(a11y) => (
              <Textarea
                {...a11y}
                {...form.register('address')}
                rows={3}
                disabled={!canEdit || updateMutation.isPending}
                placeholder="Main club street address and city"
              />
            )}
          </FormField>

          {canEdit ? (
            <div className="flex justify-end border-t border-slate-200 pt-4">
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? 'Saving...' : 'Save profile'}
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}
