'use client';

import React, { useEffect, useId, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { getInitials, toDateInputValue } from '@/lib/format';

type MemberRecord = ApiSchemas['MemberViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];
type CreateMemberDto = ApiSchemas['CreateMemberDto'];
type UpdateMemberDto = ApiSchemas['UpdateMemberDto'];

const optionalEmailSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
    message: 'Enter an email address in the format name@example.com.',
  });

const optionalDateSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || /^\d{4}-\d{2}-\d{2}$/.test(val), {
    message: 'Enter a valid date.',
  });

const genderEnum = z.enum(['', 'MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY']);
const statusEnum = z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']);

function buildMemberFormSchema(isEdit: boolean) {
  return z
    .object({
      memberCode: z.string().trim(),
      firstName: z.string().trim().min(1, 'First name is required.'),
      lastName: z.string().trim().min(1, 'Last name is required.'),
      email: optionalEmailSchema,
      phone: z.string().trim(),
      dateOfBirth: optionalDateSchema,
      gender: genderEnum,
      address: z.string().trim(),
      emergencyContactName: z.string().trim(),
      emergencyContactPhone: z.string().trim(),
      branchId: z.string(),
      status: statusEnum,
    })
    .superRefine((values, ctx) => {
      if (!isEdit && values.memberCode.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['memberCode'],
          message: 'Member code is required.',
        });
      }
    });
}

type MemberFormValues = z.infer<ReturnType<typeof buildMemberFormSchema>>;

const KNOWN_MEMBER_FIELDS: readonly Path<MemberFormValues>[] = [
  'memberCode',
  'firstName',
  'lastName',
  'email',
  'phone',
  'dateOfBirth',
  'gender',
  'address',
  'emergencyContactName',
  'emergencyContactPhone',
  'branchId',
  'status',
];

function emptyToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export interface MemberFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member?: MemberRecord | null;
  branches: readonly BranchRecord[];
  isBranchScoped: boolean;
  scopedBranchId: string | null;
  defaultBranchId?: string | null;
  onSaved?: (saved: MemberRecord) => void;
}

export function MemberFormDialog({
  open,
  onOpenChange,
  member,
  branches,
  isBranchScoped,
  scopedBranchId,
  defaultBranchId,
  onSaved,
}: MemberFormDialogProps) {
  const isEdit = Boolean(member);
  const idPrefix = useId();
  const resolver = useMemo(
    () => zodResolver(buildMemberFormSchema(isEdit)),
    [isEdit],
  );

  const initialBranch = useMemo(() => {
    if (isBranchScoped && scopedBranchId) return scopedBranchId;
    if (member) return member.branchId ?? '';
    return defaultBranchId ?? branches[0]?.id ?? '';
  }, [branches, defaultBranchId, isBranchScoped, member, scopedBranchId]);

  const form = useForm<MemberFormValues>({
    resolver,
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      memberCode: member?.memberCode ?? '',
      firstName: member?.firstName ?? '',
      lastName: member?.lastName ?? '',
      email: member?.email ?? '',
      phone: member?.phone ?? '',
      dateOfBirth: toDateInputValue(member?.dateOfBirth),
      gender: member?.gender ?? '',
      address: member?.address ?? '',
      emergencyContactName: member?.emergencyContactName ?? '',
      emergencyContactPhone: member?.emergencyContactPhone ?? '',
      branchId: initialBranch,
      status: member?.status ?? 'ACTIVE',
    },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      memberCode: member?.memberCode ?? '',
      firstName: member?.firstName ?? '',
      lastName: member?.lastName ?? '',
      email: member?.email ?? '',
      phone: member?.phone ?? '',
      dateOfBirth: toDateInputValue(member?.dateOfBirth),
      gender: member?.gender ?? '',
      address: member?.address ?? '',
      emergencyContactName: member?.emergencyContactName ?? '',
      emergencyContactPhone: member?.emergencyContactPhone ?? '',
      branchId: initialBranch,
      status: member?.status ?? 'ACTIVE',
    });
  }, [form, initialBranch, member, open]);

  const createMutation = useMutate<CreateMemberDto, MemberRecord>({
    mutationFn: (payload) =>
      typedApiRequest('/api/v1/members', {
        method: 'post',
        body: payload,
      }),
    invalidateKeys: [['/api/v1/members']],
    successMessage: 'Member added.',
    silentErrorToast: true,
    onSuccess: (created) => {
      onOpenChange(false);
      onSaved?.(created);
    },
  });

  const updateMutation = useMutate<{ memberId: string; payload: UpdateMemberDto }, MemberRecord>({
    mutationFn: ({ memberId, payload }) =>
      typedApiRequest('/api/v1/members/{memberId}', {
        method: 'patch',
        params: { memberId },
        body: payload,
      }),
    invalidateKeys: [['/api/v1/members'], ['/api/v1/members/{memberId}']],
    successMessage: 'Member updated.',
    silentErrorToast: true,
    onSuccess: (updated) => {
      onOpenChange(false);
      onSaved?.(updated);
    },
  });

  const watchedFirstName = form.watch('firstName');
  const watchedLastName = form.watch('lastName');
  const avatarInitials = getInitials(watchedFirstName, watchedLastName);

  const handleSubmit = async (values: MemberFormValues) => {
    const resolvedBranchId = isBranchScoped && scopedBranchId
      ? scopedBranchId
      : emptyToNull(values.branchId);

    const commonPayload = {
      branchId: resolvedBranchId,
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      email: emptyToNull(values.email),
      phone: emptyToNull(values.phone),
      dateOfBirth: emptyToNull(values.dateOfBirth),
      gender: values.gender ? values.gender : null,
      address: emptyToNull(values.address),
      emergencyContactName: emptyToNull(values.emergencyContactName),
      emergencyContactPhone: emptyToNull(values.emergencyContactPhone),
    };

    if (isEdit && member) {
      const updatePayload: UpdateMemberDto = {
        ...commonPayload,
        status: values.status ?? member.status,
      };
      await updateMutation.mutateAsync({ memberId: member.id, payload: updatePayload });
      return;
    }

    const createPayload: CreateMemberDto = {
      ...commonPayload,
      memberCode: (values.memberCode ?? '').trim(),
    };
    await createMutation.mutateAsync(createPayload);
  };

  const {
    register,
    formState: { errors },
  } = form;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit member' : 'Add member'}
      description={
        isEdit
          ? 'Update profile details, home branch, or membership status.'
          : 'Create a member profile for your gym.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Create member'}
      form={form}
      knownFields={KNOWN_MEMBER_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-teal-700 text-sm font-bold text-white"
        >
          {avatarInitials}
        </div>
        <div>
          <p className="text-sm font-medium text-slate-900">
            {[watchedFirstName, watchedLastName].filter(Boolean).join(' ') || 'New Member'}
          </p>
          <p className="text-xs text-slate-500">Initials badge shown instead of photo</p>
        </div>
      </div>

      {!isEdit ? (
        <FormField
          id={`${idPrefix}-memberCode`}
          label="Member code"
          required
          hint="Unique code inside this gym (for example, MEM-1001)."
          error={errors.memberCode?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              {...register('memberCode')}
              autoFocus
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="MEM-1001"
            />
          )}
        </FormField>
      ) : (
        <FormField
          id={`${idPrefix}-memberCode`}
          label="Member code"
          hint="Member code cannot be changed after creation."
        >
          {(a11y) => <Input {...a11y} value={member?.memberCode ?? ''} disabled readOnly />}
        </FormField>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={`${idPrefix}-firstName`}
          label="First name"
          required
          error={errors.firstName?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              {...register('firstName')}
              autoFocus={isEdit}
              autoComplete="given-name"
              placeholder="Aarav"
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-lastName`}
          label="Last name"
          required
          error={errors.lastName?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              {...register('lastName')}
              autoComplete="family-name"
              placeholder="Sharma"
            />
          )}
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={`${idPrefix}-phone`}
          label="Phone"
          hint="Include country code if outside India."
          error={errors.phone?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              {...register('phone')}
              type="tel"
              autoComplete="tel"
              placeholder="+91 98765 43210"
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-email`}
          label="Email"
          hint="Format: name@example.com"
          error={errors.email?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              {...register('email')}
              type="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="member@example.com"
            />
          )}
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={`${idPrefix}-branchId`}
          label="Branch"
          hint={isBranchScoped ? 'Locked to your assigned branch.' : undefined}
          error={errors.branchId?.message}
        >
          {(a11y) => (
            <Select {...a11y} {...register('branchId')} disabled={isBranchScoped}>
              {!isBranchScoped ? <option value="">No home branch</option> : null}
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          )}
        </FormField>

        {isEdit ? (
          <FormField id={`${idPrefix}-status`} label="Status" error={errors.status?.message}>
            {(a11y) => (
              <Select {...a11y} {...register('status')}>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="SUSPENDED">Suspended</option>
              </Select>
            )}
          </FormField>
        ) : (
          <FormField id={`${idPrefix}-gender`} label="Gender" error={errors.gender?.message}>
            {(a11y) => (
              <Select {...a11y} {...register('gender')}>
                <option value="">Not specified</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
                <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
              </Select>
            )}
          </FormField>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={`${idPrefix}-dateOfBirth`}
          label="Date of birth"
          error={errors.dateOfBirth?.message}
        >
          {(a11y) => <Input {...a11y} {...register('dateOfBirth')} type="date" />}
        </FormField>

        {isEdit ? (
          <FormField id={`${idPrefix}-gender`} label="Gender" error={errors.gender?.message}>
            {(a11y) => (
              <Select {...a11y} {...register('gender')}>
                <option value="">Not specified</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
                <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
              </Select>
            )}
          </FormField>
        ) : null}
      </div>

      <FormField id={`${idPrefix}-address`} label="Address" error={errors.address?.message}>
        {(a11y) => (
          <Textarea
            {...a11y}
            {...register('address')}
            autoComplete="street-address"
            rows={2}
            placeholder="Street, area, city"
          />
        )}
      </FormField>

      <fieldset className="space-y-3 rounded-xl border border-slate-200 p-4">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-600">
          Emergency contact
        </legend>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-emergencyContactName`}
            label="Contact name"
            error={errors.emergencyContactName?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                {...register('emergencyContactName')}
                placeholder="Priya Sharma"
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-emergencyContactPhone`}
            label="Contact phone"
            error={errors.emergencyContactPhone?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                {...register('emergencyContactPhone')}
                type="tel"
                placeholder="+91 98765 00000"
              />
            )}
          </FormField>
        </div>
      </fieldset>
    </FormDialog>
  );
}
