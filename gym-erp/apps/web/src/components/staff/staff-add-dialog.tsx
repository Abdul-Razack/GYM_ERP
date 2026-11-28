'use client';

import React, { useId, useLayoutEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import {
  StaffAccessFields,
  staffRoleBranchSchema,
} from '@/components/staff/staff-access-fields';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError } from '@/lib/api/error-messages';
import { typedApiRequest } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';

type BranchRecord = ApiSchemas['BranchViewDto'];
type UserRecord = ApiSchemas['UserViewDto'];

const staffAddSchema = staffRoleBranchSchema.extend({
  name: z
    .string()
    .trim()
    .min(1, 'Name is required.')
    .max(120, 'Name must be 120 characters or fewer.'),
  email: z.string().trim().email('Enter a valid email address.'),
});

type StaffAddValues = z.infer<typeof staffAddSchema>;

const KNOWN_FIELDS: readonly Path<StaffAddValues>[] = ['name', 'email', 'role', 'branchId'];

export interface StaffAddDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branches: readonly BranchRecord[];
  onSuccess: () => void;
  onPartialFailure: (message: string) => void;
}

export function StaffAddDialog({
  open,
  onOpenChange,
  branches,
  onSuccess,
  onPartialFailure,
}: StaffAddDialogProps) {
  const formId = useId();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const form = useForm<StaffAddValues>({
    resolver: zodResolver(staffAddSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      email: '',
      role: 'FRONT_DESK',
      branchId: '',
    },
  });

  const { reset } = form;

  useLayoutEffect(() => {
    reset({
      name: '',
      email: '',
      role: 'FRONT_DESK',
      branchId: '',
    });
  }, [open, reset]);

  const handleSubmit = async (values: StaffAddValues) => {
    let createdUser: UserRecord;
    try {
      createdUser = await typedApiRequest('/api/v1/users', {
        method: 'post',
        body: {
          name: values.name.trim(),
          email: values.email.trim().toLowerCase(),
        },
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        throw new ApiError(error.message, error.status, {
          field: 'email',
          code: error.code,
        });
      }
      throw error;
    }

    try {
      await typedApiRequest('/api/v1/gym-access', {
        method: 'post',
        body: {
          userId: createdUser.id,
          role: values.role,
          branchId: values.branchId.trim() ? values.branchId.trim() : null,
        },
      });
    } catch {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['/api/v1/users'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/v1/gym-access'] }),
        queryClient.invalidateQueries({ queryKey: ['/api/v1/branches'] }),
      ]);
      const partialMsg =
        'Staff was created but access was not granted. Try again from the list.';
      showToast({ title: partialMsg, variant: 'error' });
      onPartialFailure(partialMsg);
      onOpenChange(false);
      return;
    }

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['/api/v1/users'] }),
      queryClient.invalidateQueries({ queryKey: ['/api/v1/gym-access'] }),
      queryClient.invalidateQueries({ queryKey: ['/api/v1/branches'] }),
    ]);
    showToast({ title: 'Staff member added and access granted.', variant: 'success' });
    onSuccess();
    onOpenChange(false);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add staff member"
      description="Create a team account and choose their role and branch access."
      submitLabel="Add staff"
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <FormField
        id={`${formId}-name`}
        label="Full name"
        required
        error={form.formState.errors.name?.message}
      >
        {(a11y) => (
          <Input {...a11y} {...form.register('name')} placeholder="e.g. Priya Sharma" />
        )}
      </FormField>

      <FormField
        id={`${formId}-email`}
        label="Email"
        required
        error={form.formState.errors.email?.message}
      >
        {(a11y) => (
          <Input
            {...a11y}
            {...form.register('email')}
            type="email"
            placeholder="e.g. priya@studio.in"
          />
        )}
      </FormField>

      <StaffAccessFields form={form} branches={branches} />
    </FormDialog>
  );
}
