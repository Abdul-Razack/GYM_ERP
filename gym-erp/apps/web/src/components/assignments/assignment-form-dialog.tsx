'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { getTodayIstDateInput } from '@/lib/format';

type AssignmentRecord = ApiSchemas['TrainerAssignmentViewDto'];
type CreateAssignmentDto = ApiSchemas['CreateTrainerAssignmentDto'];

const assignmentFormSchema = z.object({
  trainerId: z.string().trim().min(1, 'Please select a trainer.'),
  memberId: z.string().trim().min(1, 'Please select a member.'),
  startDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid start date.'),
  notes: z.string().trim(),
});

type AssignmentFormValues = z.infer<typeof assignmentFormSchema>;

const KNOWN_ASSIGNMENT_FIELDS: readonly Path<AssignmentFormValues>[] = [
  'trainerId',
  'memberId',
  'startDate',
  'notes',
];

export interface AssignmentPersonSummary {
  id: string;
  firstName: string;
  lastName: string;
  code: string;
}

export interface AssignmentFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lockedMember?: AssignmentPersonSummary | null;
  lockedTrainer?: AssignmentPersonSummary | null;
  defaultMemberId?: string | null;
  defaultTrainerId?: string | null;
  onSaved?: (saved: AssignmentRecord) => void;
}

export function AssignmentFormDialog({
  open,
  onOpenChange,
  lockedMember,
  lockedTrainer,
  defaultMemberId,
  defaultTrainerId,
  onSaved,
}: AssignmentFormDialogProps) {
  const idPrefix = useId();
  const resolver = useMemo(() => zodResolver(assignmentFormSchema), []);

  const [memberSearchInput, setMemberSearchInput] = useState('');
  const [debouncedMemberSearch, setDebouncedMemberSearch] = useState('');
  const [trainerSearchInput, setTrainerSearchInput] = useState('');
  const [debouncedTrainerSearch, setDebouncedTrainerSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedMemberSearch(memberSearchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [memberSearchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedTrainerSearch(trainerSearchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [trainerSearchInput]);

  const form = useForm<AssignmentFormValues>({
    resolver,
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      trainerId: lockedTrainer?.id ?? defaultTrainerId ?? '',
      memberId: lockedMember?.id ?? defaultMemberId ?? '',
      startDate: getTodayIstDateInput(),
      notes: '',
    },
  });

  useEffect(() => {
    if (!open) return;
    setMemberSearchInput('');
    setDebouncedMemberSearch('');
    setTrainerSearchInput('');
    setDebouncedTrainerSearch('');
    form.reset({
      trainerId: lockedTrainer?.id ?? defaultTrainerId ?? '',
      memberId: lockedMember?.id ?? defaultMemberId ?? '',
      startDate: getTodayIstDateInput(),
      notes: '',
    });
  }, [defaultMemberId, defaultTrainerId, form, lockedMember?.id, lockedTrainer?.id, open]);

  const membersQuery = useList('/api/v1/members', {
    query: {
      limit: 50,
      offset: 0,
      status: 'ACTIVE',
      search: debouncedMemberSearch || undefined,
    },
    enabled: open && !lockedMember,
  });

  const trainersQuery = useList('/api/v1/trainers', {
    query: {
      limit: 50,
      offset: 0,
      status: 'ACTIVE',
      search: debouncedTrainerSearch || undefined,
    },
    enabled: open && !lockedTrainer,
  });

  const members = membersQuery.data?.items ?? [];
  const trainers = trainersQuery.data?.items ?? [];

  const createMutation = useMutate<CreateAssignmentDto, AssignmentRecord>({
    mutationFn: (payload) =>
      typedApiRequest('/api/v1/trainer-assignments', {
        method: 'post',
        body: payload,
      }),
    invalidateKeys: [
      ['/api/v1/trainer-assignments'],
      ['/api/v1/trainers'],
      ['/api/v1/trainers/{trainerId}'],
      ['/api/v1/members/{memberId}'],
    ],
    successMessage: 'Member assigned to trainer.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const handleSubmit = async (values: AssignmentFormValues) => {
    const payload: CreateAssignmentDto = {
      trainerId: values.trainerId,
      memberId: values.memberId,
      startDate: `${values.startDate}T00:00:00.000Z`,
      notes: values.notes.trim() ? values.notes.trim() : null,
    };
    await createMutation.mutateAsync(payload);
  };

  const {
    register,
    formState: { errors },
  } = form;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New trainer assignment"
      description="Pair an active member with an active trainer in your gym."
      submitLabel="Create assignment"
      savingLabel="Assigning..."
      form={form}
      knownFields={KNOWN_ASSIGNMENT_FIELDS}
      onSubmit={handleSubmit}
    >
      {lockedMember ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
          <p className="text-xs font-medium text-slate-500">Member</p>
          <p className="font-semibold text-slate-900">
            {lockedMember.firstName} {lockedMember.lastName} ({lockedMember.code})
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <FormField
            id={`${idPrefix}-memberSearch`}
            label="Find member"
            hint="Filter active members by name, phone, or member code."
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="search"
                value={memberSearchInput}
                onChange={(event) => setMemberSearchInput(event.target.value)}
                placeholder="Search active members..."
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-memberId`}
            label="Member"
            required
            error={errors.memberId?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...register('memberId')}>
                <option value="">
                  {membersQuery.isLoading ? 'Loading members...' : 'Select a member'}
                </option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.firstName} {member.lastName} ({member.memberCode})
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>
      )}

      {lockedTrainer ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
          <p className="text-xs font-medium text-slate-500">Trainer</p>
          <p className="font-semibold text-slate-900">
            {lockedTrainer.firstName} {lockedTrainer.lastName} ({lockedTrainer.code})
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <FormField
            id={`${idPrefix}-trainerSearch`}
            label="Find trainer"
            hint="Filter active trainers by name, code, or phone."
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="search"
                value={trainerSearchInput}
                onChange={(event) => setTrainerSearchInput(event.target.value)}
                placeholder="Search active trainers..."
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-trainerId`}
            label="Trainer"
            required
            error={errors.trainerId?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...register('trainerId')}>
                <option value="">
                  {trainersQuery.isLoading ? 'Loading active trainers...' : 'Select an active trainer'}
                </option>
                {trainers.map((trainer) => (
                  <option key={trainer.id} value={trainer.id}>
                    {trainer.firstName} {trainer.lastName} ({trainer.trainerCode})
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>
      )}

      <FormField
        id={`${idPrefix}-startDate`}
        label="Start date"
        required
        error={errors.startDate?.message}
      >
        {(a11y) => <Input {...a11y} type="date" {...register('startDate')} />}
      </FormField>

      <FormField id={`${idPrefix}-notes`} label="Notes" error={errors.notes?.message}>
        {(a11y) => (
          <Textarea
            {...a11y}
            {...register('notes')}
            rows={3}
            placeholder="Training goals, schedule notes, or package details..."
          />
        )}
      </FormField>
    </FormDialog>
  );
}

