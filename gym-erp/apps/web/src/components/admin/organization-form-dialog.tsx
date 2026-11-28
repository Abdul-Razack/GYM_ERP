'use client';

import React, { useEffect, useId, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';

type AdminOrganizationRow = ApiSchemas['AdminOrganizationViewDto'];
type CreateOrganizationDto = ApiSchemas['CreateOrganizationDto'];
type UpdateOrganizationDto = ApiSchemas['UpdateOrganizationDto'];

const organizationSchema = z.object({
  name: z.string().trim().min(1, 'Please enter an organization name.').max(120),
  slug: z
    .string()
    .trim()
    .min(1, 'Please enter a URL slug.')
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, and hyphens only.'),
  email: z.string().trim().email('Please enter a valid contact email.'),
  phone: z.string().trim(),
  address: z.string().trim().max(300),
});

type OrganizationFormValues = z.infer<typeof organizationSchema>;

const KNOWN_FIELDS: readonly Path<OrganizationFormValues>[] = [
  'name',
  'slug',
  'email',
  'phone',
  'address',
];

function slugifyOrgName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

export interface OrganizationFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organization?: AdminOrganizationRow | null;
  onSaved?: (org: AdminOrganizationRow) => void;
}

export function OrganizationFormDialog({
  open,
  onOpenChange,
  organization,
  onSaved,
}: OrganizationFormDialogProps) {
  const isEdit = Boolean(organization);
  const idPrefix = useId();
  const slugEditedRef = useRef(false);

  const form = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      name: organization?.name ?? '',
      slug: organization?.slug ?? '',
      email: organization?.email ?? '',
      phone: organization?.phone ?? '',
      address: organization?.address ?? '',
    },
  });

  useEffect(() => {
    if (!open) return;
    slugEditedRef.current = Boolean(organization);
    form.reset({
      name: organization?.name ?? '',
      slug: organization?.slug ?? '',
      email: organization?.email ?? '',
      phone: organization?.phone ?? '',
      address: organization?.address ?? '',
    });
  }, [form, open, organization]);

  const saveMutation = useMutate<OrganizationFormValues, AdminOrganizationRow>({
    mutationFn: async (values) => {
      if (!isEdit || !organization) {
        const body: CreateOrganizationDto = {
          name: values.name.trim(),
          slug: values.slug.trim(),
          email: values.email.trim().toLowerCase(),
          ...(values.phone.trim() ? { phone: values.phone.trim() } : {}),
          ...(values.address.trim() ? { address: values.address.trim() } : {}),
        };
        return typedApiRequest('/api/v1/organizations', {
          method: 'post',
          body,
          skipTenantHeaders: true,
        });
      }

      const body: UpdateOrganizationDto = {
        name: values.name.trim(),
        phone: values.phone.trim() || undefined,
        address: values.address.trim() || undefined,
      };
      return typedApiRequest('/api/v1/organizations/{organizationId}', {
        method: 'patch',
        params: { organizationId: organization.id },
        body,
        skipTenantHeaders: true,
      });
    },
    invalidateKeys: [
      ['/api/v1/organizations'],
      ['/api/v1/gyms'],
      ['/api/v1/platform/overview'],
      ['/api/v1/audit-logs/platform'],
    ],
    successMessage: isEdit ? 'Organization updated.' : 'Organization created.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const nameReg = form.register('name');

  const handleSubmit = async (values: OrganizationFormValues) => {
    await saveMutation.mutateAsync(values);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit organization' : 'Add organization'}
      description={
        isEdit
          ? 'Update organization details and contact metadata.'
          : 'Create a business or franchise organization to group one or more gyms.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Create organization'}
      savingLabel={isEdit ? 'Saving...' : 'Creating...'}
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <FormField
          id={`${idPrefix}-name`}
          label="Organization name"
          required
          error={form.formState.errors.name?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="e.g. Apex Fitness Group"
              {...nameReg}
              onChange={(event) => {
                nameReg.onChange(event);
                if (!isEdit && !slugEditedRef.current) {
                  form.setValue('slug', slugifyOrgName(event.target.value), {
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
          hint={isEdit ? 'Slug cannot be changed after creation.' : 'Lowercase letters, numbers, and hyphens.'}
          error={form.formState.errors.slug?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              disabled={isEdit}
              placeholder="apex-fitness-group"
              {...form.register('slug', {
                onChange: () => {
                  slugEditedRef.current = true;
                },
              })}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-email`}
          label="Contact email"
          required
          hint={isEdit ? 'Primary email cannot be changed here.' : undefined}
          error={form.formState.errors.email?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              type="email"
              disabled={isEdit}
              placeholder="owner@apexfitness.in"
              {...form.register('email')}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-phone`}
          label="Phone"
          error={form.formState.errors.phone?.message}
        >
          {(a11y) => <Input {...a11y} placeholder="+919876543210" {...form.register('phone')} />}
        </FormField>

        <FormField
          id={`${idPrefix}-address`}
          label="Address"
          error={form.formState.errors.address?.message}
        >
          {(a11y) => (
            <Textarea {...a11y} rows={2} placeholder="Headquarters address" {...form.register('address')} />
          )}
        </FormField>
      </div>
    </FormDialog>
  );
}

