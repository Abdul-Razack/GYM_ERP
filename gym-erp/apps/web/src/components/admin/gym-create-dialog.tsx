'use client';

import React, { useEffect, useId, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';

type CreateGymDto = ApiSchemas['CreateGymDto'];
type GymView = ApiSchemas['GymViewDto'];

const CURRENCY_OPTIONS = ['INR', 'USD', 'EUR', 'GBP'] as const;
const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
  'UTC',
] as const;

const createGymSchema = z.object({
  organizationId: z.string().trim().min(1, 'Please select an organization.'),
  name: z.string().trim().min(1, 'Please enter a gym name.').max(120),
  slug: z
    .string()
    .trim()
    .min(1, 'Please enter a URL slug.')
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, and hyphens only.'),
  ownerUserId: z.string(),
  timezone: z.string().trim().min(1, 'Please select a timezone.'),
  currency: z.enum(CURRENCY_OPTIONS),
  phone: z.string().trim(),
  email: z
    .string()
    .trim()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email address.'),
  address: z.string().trim().max(300),
});

type CreateGymFormValues = z.infer<typeof createGymSchema>;

const KNOWN_FIELDS: readonly Path<CreateGymFormValues>[] = [
  'organizationId',
  'name',
  'slug',
  'ownerUserId',
  'timezone',
  'currency',
  'phone',
  'email',
  'address',
];

function slugifyGymName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

export interface GymCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultOrganizationId?: string;
  onCreated?: (gym: GymView) => void;
}

export function GymCreateDialog({
  open,
  onOpenChange,
  defaultOrganizationId,
  onCreated,
}: GymCreateDialogProps) {
  const idPrefix = useId();
  const slugEditedRef = useRef(false);

  const orgsQuery = useList('/api/v1/organizations', {
    skipTenantHeaders: true,
    query: { limit: 100, offset: 0 },
    enabled: open,
  });

  const form = useForm<CreateGymFormValues>({
    resolver: zodResolver(createGymSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      organizationId: defaultOrganizationId ?? '',
      name: '',
      slug: '',
      ownerUserId: '',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      phone: '',
      email: '',
      address: '',
    },
  });

  const selectedOrgId = form.watch('organizationId');

  const usersQuery = useList('/api/v1/users/platform', {
    skipTenantHeaders: true,
    query: selectedOrgId ? { organizationId: selectedOrgId } : undefined,
    enabled: open && Boolean(selectedOrgId),
  });

  useEffect(() => {
    if (!open) return;
    slugEditedRef.current = false;
    form.reset({
      organizationId: defaultOrganizationId ?? '',
      name: '',
      slug: '',
      ownerUserId: '',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      phone: '',
      email: '',
      address: '',
    });
  }, [defaultOrganizationId, form, open]);

  const createMutation = useMutate<CreateGymDto, GymView>({
    mutationFn: (body) =>
      typedApiRequest('/api/v1/gyms', {
        method: 'post',
        body,
        skipTenantHeaders: true,
      }),
    invalidateKeys: [
      ['/api/v1/gyms'],
      ['/api/v1/organizations'],
      ['/api/v1/platform/overview'],
      ['/api/v1/audit-logs/platform'],
    ],
    successMessage: (created) => `${created.name} created in Trial status.`,
    silentErrorToast: true,
    onSuccess: (created) => {
      onOpenChange(false);
      onCreated?.(created);
    },
  });

  const nameReg = form.register('name');

  const handleSubmit = async (values: CreateGymFormValues) => {
    const payload: CreateGymDto = {
      organizationId: values.organizationId,
      name: values.name.trim(),
      slug: values.slug.trim(),
      ...(values.ownerUserId.trim() ? { ownerUserId: values.ownerUserId.trim() } : {}),
      timezone: values.timezone.trim() || 'Asia/Kolkata',
      currency: values.currency,
      gstEnabled: false,
      defaultGstRate: 0,
      ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
      ...(values.email.trim() ? { email: values.email.trim().toLowerCase() } : {}),
      ...(values.address.trim() ? { address: values.address.trim() } : {}),
    };
    await createMutation.mutateAsync(payload);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create gym"
      description="Provision a new gym under an organization. New gyms start in Trial status."
      submitLabel="Create gym"
      savingLabel="Creating..."
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <FormField
          id={`${idPrefix}-org`}
          label="Organization"
          required
          error={form.formState.errors.organizationId?.message}
        >
          {(a11y) => (
            <Select
              {...a11y}
              {...form.register('organizationId', {
                onChange: () => {
                  form.setValue('ownerUserId', '');
                },
              })}
            >
              <option value="">Select organization...</option>
              {(orgsQuery.data?.items ?? []).map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.email})
                </option>
              ))}
            </Select>
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-name`}
          label="Gym name"
          required
          error={form.formState.errors.name?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="e.g. Iron Studio Koregaon"
              {...nameReg}
              onChange={(event) => {
                nameReg.onChange(event);
                if (!slugEditedRef.current) {
                  form.setValue('slug', slugifyGymName(event.target.value), {
                    shouldValidate: false,
                  });
                }
              }}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-slug`}
          label="Slug"
          required
          hint="Lowercase letters, numbers, and hyphens."
          error={form.formState.errors.slug?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="iron-studio-koregaon"
              {...form.register('slug', {
                onChange: () => {
                  slugEditedRef.current = true;
                },
              })}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-owner`}
          label="Owner user"
          hint={
            selectedOrgId
              ? 'Optional. Users belonging to the selected organization.'
              : 'Select an organization first to pick an owner.'
          }
          error={form.formState.errors.ownerUserId?.message}
        >
          {(a11y) => (
            <Select {...a11y} disabled={!selectedOrgId} {...form.register('ownerUserId')}>
              <option value="">No owner assigned yet</option>
              {(usersQuery.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </Select>
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-timezone`}
            label="Timezone"
            required
            error={form.formState.errors.timezone?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('timezone')}>
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </Select>
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-currency`}
            label="Currency"
            required
            error={form.formState.errors.currency?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('currency')}>
                {CURRENCY_OPTIONS.map((curr) => (
                  <option key={curr} value={curr}>
                    {curr}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-phone`}
            label="Phone"
            error={form.formState.errors.phone?.message}
          >
            {(a11y) => <Input {...a11y} placeholder="+919876543210" {...form.register('phone')} />}
          </FormField>

          <FormField
            id={`${idPrefix}-email`}
            label="Contact email"
            error={form.formState.errors.email?.message}
          >
            {(a11y) => (
              <Input {...a11y} type="email" placeholder="desk@gym.in" {...form.register('email')} />
            )}
          </FormField>
        </div>

        <FormField
          id={`${idPrefix}-address`}
          label="Address"
          error={form.formState.errors.address?.message}
        >
          {(a11y) => (
            <Textarea {...a11y} rows={2} placeholder="Street address, city" {...form.register('address')} />
          )}
        </FormField>
      </div>
    </FormDialog>
  );
}
