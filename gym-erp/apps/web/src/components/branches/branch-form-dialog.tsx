'use client';

import React, { useId, useLayoutEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ApiError } from '@/lib/api/error-messages';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';

type BranchRecord = ApiSchemas['BranchViewDto'];
type CreateBranchDto = ApiSchemas['CreateBranchDto'];
type UpdateBranchDto = ApiSchemas['UpdateBranchDto'];

const BRANCH_STATUS_VALUES = ['ACTIVE', 'INACTIVE', 'SUSPENDED'] as const;

const branchFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Branch name is required.')
    .max(120, 'Branch name must be 120 characters or fewer.'),
  address: z.string().trim(),
  phone: z
    .string()
    .trim()
    .refine((val) => val === '' || /^[+\d\s()-]{7,20}$/.test(val), {
      message: 'Enter a valid phone number (7 to 20 digits or +, -, spaces).',
    }),
  status: z.enum(BRANCH_STATUS_VALUES),
});

type BranchFormValues = z.infer<typeof branchFormSchema>;

const KNOWN_BRANCH_FIELDS: readonly Path<BranchFormValues>[] = [
  'name',
  'address',
  'phone',
  'status',
];

function slugifyBranchName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return cleaned || `branch-${Date.now().toString(36)}`;
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface BranchFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branch?: BranchRecord | null;
}

export function BranchFormDialog({ open, onOpenChange, branch }: BranchFormDialogProps) {
  const formId = useId();
  const isEdit = Boolean(branch);

  const form = useForm<BranchFormValues>({
    resolver: zodResolver(branchFormSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      address: '',
      phone: '',
      status: 'ACTIVE',
    },
  });

  const { reset } = form;

  useLayoutEffect(() => {
    if (!open) {
      reset({
        name: '',
        address: '',
        phone: '',
        status: 'ACTIVE',
      });
      return;
    }
    reset({
      name: branch?.name ?? '',
      address: branch?.address ?? '',
      phone: branch?.phone ?? '',
      status: branch?.status ?? 'ACTIVE',
    });
  }, [branch, open, reset]);

  const mutation = useMutate<BranchFormValues, BranchRecord>({
    invalidateKeys: [['/api/v1/branches'], ['branches']],
    successMessage: isEdit ? 'Branch updated.' : 'Branch added.',
    mutationFn: async (values) => {
      if (branch) {
        const body: UpdateBranchDto = {
          name: values.name.trim(),
          address: emptyToNull(values.address),
          phone: emptyToNull(values.phone),
          status: values.status,
        };
        return typedApiRequest('/api/v1/branches/{branchId}', {
          method: 'patch',
          params: { branchId: branch.id },
          body,
        });
      }

      const body: CreateBranchDto = {
        name: values.name.trim(),
        slug: slugifyBranchName(values.name),
        address: values.address.trim() || undefined,
        phone: values.phone.trim() || undefined,
      };
      return typedApiRequest('/api/v1/branches', {
        method: 'post',
        body,
      });
    },
  });

  const handleSubmit = async (values: BranchFormValues) => {
    try {
      await mutation.mutateAsync(values);
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        throw new ApiError(
          'A branch with this name already exists. Please use a different name.',
          error.status,
          { field: 'name', code: error.code },
        );
      }
      throw error;
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? `Edit ${branch?.name ?? 'branch'}` : 'Add branch'}
      description={
        isEdit
          ? 'Update branch contact details or mark the location inactive.'
          : 'Create a new physical location for this gym.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Add branch'}
      form={form}
      knownFields={KNOWN_BRANCH_FIELDS}
      onSubmit={handleSubmit}
    >
      <FormField
        id={`${formId}-name`}
        label="Branch name"
        required
        error={form.formState.errors.name?.message}
      >
        {(a11y) => (
          <Input
            {...a11y}
            {...form.register('name')}
            placeholder="e.g. Koramangala Studio"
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
            placeholder="Street address, landmark, city"
          />
        )}
      </FormField>

      <FormField
        id={`${formId}-phone`}
        label="Phone"
        error={form.formState.errors.phone?.message}
      >
        {(a11y) => (
          <Input
            {...a11y}
            {...form.register('phone')}
            placeholder="e.g. +91 98765 43210"
          />
        )}
      </FormField>

      {isEdit ? (
        <FormField
          id={`${formId}-status`}
          label="Status"
          required
          error={form.formState.errors.status?.message}
        >
          {(a11y) => (
            <Select {...a11y} {...form.register('status')}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="SUSPENDED">Suspended</option>
            </Select>
          )}
        </FormField>
      ) : null}
    </FormDialog>
  );
}
