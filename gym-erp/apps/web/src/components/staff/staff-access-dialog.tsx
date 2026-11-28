'use client';

import React, { useLayoutEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import {
  StaffAccessFields,
  staffRoleBranchSchema,
  type AssignableStaffRole,
} from '@/components/staff/staff-access-fields';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';

type BranchRecord = ApiSchemas['BranchViewDto'];
type GymAccessRecord = ApiSchemas['GymAccessViewDto'];

type StaffAccessValues = z.infer<typeof staffRoleBranchSchema>;

const KNOWN_FIELDS: readonly Path<StaffAccessValues>[] = ['role', 'branchId'];

export interface StaffAccessTarget {
  userId: string;
  accessId: string | null;
  name: string;
  email: string;
  role: AssignableStaffRole | null;
  branchId: string | null;
}

export interface StaffAccessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: StaffAccessTarget | null;
  branches: readonly BranchRecord[];
  onCompleted?: () => void;
}

export function StaffAccessDialog({
  open,
  onOpenChange,
  target,
  branches,
  onCompleted,
}: StaffAccessDialogProps) {
  const isEdit = Boolean(target?.accessId);

  const form = useForm<StaffAccessValues>({
    resolver: zodResolver(staffRoleBranchSchema),
    mode: 'onChange',
    defaultValues: {
      role: 'FRONT_DESK',
      branchId: '',
    },
  });

  const { reset } = form;

  useLayoutEffect(() => {
    if (!open || !target) {
      reset({
        role: 'FRONT_DESK',
        branchId: '',
      });
      return;
    }
    reset({
      role: target.role ?? 'FRONT_DESK',
      branchId: target.branchId ?? '',
    });
  }, [open, reset, target]);

  const mutation = useMutate<StaffAccessValues, GymAccessRecord>({
    invalidateKeys: [['/api/v1/gym-access'], ['/api/v1/users'], ['/api/v1/branches']],
    successMessage: isEdit ? 'Staff access updated.' : 'Access granted.',
    silentErrorToast: true,
    mutationFn: async (values) => {
      if (!target) {
        throw new Error('No staff member selected.');
      }
      const nextBranchId = values.branchId.trim() ? values.branchId.trim() : null;

      if (target.accessId) {
        return typedApiRequest('/api/v1/gym-access/{accessId}', {
          method: 'patch',
          params: { accessId: target.accessId },
          body: {
            role: values.role,
            branchId: nextBranchId,
          },
        });
      }

      return typedApiRequest('/api/v1/gym-access', {
        method: 'post',
        body: {
          userId: target.userId,
          role: values.role,
          branchId: nextBranchId,
        },
      });
    },
  });

  const handleSubmit = async (values: StaffAccessValues) => {
    await mutation.mutateAsync(values);
    onCompleted?.();
    onOpenChange(false);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? `Edit access for ${target?.name ?? 'staff'}` : `Grant access to ${target?.name ?? 'staff'}`}
      description={
        isEdit
          ? 'Change this team member’s role or limit access to a single branch.'
          : 'Assign a role and branch scope for this team member in the active gym.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Grant access'}
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      {target ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
          <p className="font-medium text-slate-900">{target.name}</p>
          <p className="text-xs text-slate-600">{target.email}</p>
        </div>
      ) : null}

      <StaffAccessFields form={form} branches={branches} />
    </FormDialog>
  );
}
