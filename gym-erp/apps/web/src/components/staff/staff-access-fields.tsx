'use client';

import React, { useId } from 'react';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import type { ApiSchemas } from '@/lib/api/types';

type BranchRecord = ApiSchemas['BranchViewDto'];

export const STAFF_ROLE_VALUES = ['OWNER', 'MANAGER', 'FRONT_DESK', 'TRAINER'] as const;
export type AssignableStaffRole = (typeof STAFF_ROLE_VALUES)[number];

export const STAFF_ROLE_LABELS: Record<AssignableStaffRole, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  FRONT_DESK: 'Front desk',
  TRAINER: 'Trainer',
};

export const staffRoleBranchSchema = z.object({
  role: z.enum(STAFF_ROLE_VALUES),
  branchId: z.string(),
});

export interface StaffAccessFieldsProps<TValues extends FieldValues & { role: AssignableStaffRole; branchId: string }> {
  form: UseFormReturn<TValues>;
  branches: readonly BranchRecord[];
}

export function StaffAccessFields<
  TValues extends FieldValues & { role: AssignableStaffRole; branchId: string },
>({ form, branches }: StaffAccessFieldsProps<TValues>) {
  const fieldId = useId();
  const roleError = (form.formState.errors as Record<string, { message?: string } | undefined>).role?.message;
  const branchError = (form.formState.errors as Record<string, { message?: string } | undefined>).branchId
    ?.message;

  return (
    <>
      <FormField id={`${fieldId}-role`} label="Role" required error={roleError}>
        {(a11y) => (
          <Select {...a11y} {...form.register('role' as Path<TValues>)}>
            {STAFF_ROLE_VALUES.map((role) => (
              <option key={role} value={role}>
                {STAFF_ROLE_LABELS[role]}
              </option>
            ))}
          </Select>
        )}
      </FormField>

      <FormField
        id={`${fieldId}-branch`}
        label="Branch scope"
        hint="Leave on All branches for gym-wide access."
        error={branchError}
      >
        {(a11y) => (
          <Select {...a11y} {...form.register('branchId' as Path<TValues>)}>
            <option value="">All branches</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        )}
      </FormField>
    </>
  );
}
