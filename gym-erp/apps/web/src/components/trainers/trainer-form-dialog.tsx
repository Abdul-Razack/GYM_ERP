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
import { getInitials, getTodayIstDateInput, toDateInputValue } from '@/lib/format';

type TrainerRecord = ApiSchemas['TrainerDetailViewDto'];
type SpecialtyRecord = ApiSchemas['SpecialtyViewDto'];
type CreateTrainerDto = ApiSchemas['CreateTrainerDto'];
type UpdateTrainerDto = ApiSchemas['UpdateTrainerDto'];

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
const trainerStatusEnum = z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']);

function buildTrainerFormSchema(isEdit: boolean) {
  return z
    .object({
      trainerCode: z.string().trim(),
      firstName: z.string().trim().min(1, 'First name is required.'),
      lastName: z.string().trim().min(1, 'Last name is required.'),
      email: optionalEmailSchema,
      phone: z.string().trim(),
      dateOfBirth: optionalDateSchema,
      gender: genderEnum,
      hiredAt: optionalDateSchema,
      bio: z.string().trim(),
      status: trainerStatusEnum,
    })
    .superRefine((values, ctx) => {
      if (!isEdit && values.trainerCode.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['trainerCode'],
          message: 'Trainer code is required.',
        });
      }
    });
}

type TrainerFormValues = z.infer<ReturnType<typeof buildTrainerFormSchema>>;

const KNOWN_TRAINER_FIELDS: readonly Path<TrainerFormValues>[] = [
  'trainerCode',
  'firstName',
  'lastName',
  'email',
  'phone',
  'dateOfBirth',
  'gender',
  'hiredAt',
  'bio',
  'status',
];

function emptyToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

export interface TrainerFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trainer?: TrainerRecord | null;
  onSaved?: (saved: TrainerRecord) => void;
}

export function TrainerFormDialog({
  open,
  onOpenChange,
  trainer,
  onSaved,
}: TrainerFormDialogProps) {
  const isEdit = Boolean(trainer);
  const idPrefix = useId();
  const resolver = useMemo(() => zodResolver(buildTrainerFormSchema(isEdit)), [isEdit]);

  const initialSpecialtyIds = useMemo(
    () => (trainer?.specialties ?? []).map((item) => item.specialtyId),
    [trainer],
  );

  const [selectedSpecialtyIds, setSelectedSpecialtyIds] = useState<string[]>(initialSpecialtyIds);

  const specialtiesQuery = useList('/api/v1/specialties', {
    enabled: open,
  });

  const specialties: readonly SpecialtyRecord[] = specialtiesQuery.data ?? [];

  const form = useForm<TrainerFormValues>({
    resolver,
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      trainerCode: trainer?.trainerCode ?? '',
      firstName: trainer?.firstName ?? '',
      lastName: trainer?.lastName ?? '',
      email: trainer?.email ?? '',
      phone: trainer?.phone ?? '',
      dateOfBirth: toDateInputValue(trainer?.dateOfBirth),
      gender: trainer?.gender ?? '',
      hiredAt: toDateInputValue(trainer?.hiredAt) || getTodayIstDateInput(),
      bio: trainer?.bio ?? '',
      status: trainer?.status ?? 'ACTIVE',
    },
  });

  useEffect(() => {
    if (!open) return;
    setSelectedSpecialtyIds(initialSpecialtyIds);
    form.reset({
      trainerCode: trainer?.trainerCode ?? '',
      firstName: trainer?.firstName ?? '',
      lastName: trainer?.lastName ?? '',
      email: trainer?.email ?? '',
      phone: trainer?.phone ?? '',
      dateOfBirth: toDateInputValue(trainer?.dateOfBirth),
      gender: trainer?.gender ?? '',
      hiredAt: toDateInputValue(trainer?.hiredAt) || getTodayIstDateInput(),
      bio: trainer?.bio ?? '',
      status: trainer?.status ?? 'ACTIVE',
    });
  }, [form, initialSpecialtyIds, open, trainer]);

  const createMutation = useMutate<
    { payload: CreateTrainerDto; specialtyIds: string[] },
    TrainerRecord
  >({
    mutationFn: async ({ payload, specialtyIds }) => {
      const created = await typedApiRequest('/api/v1/trainers', {
        method: 'post',
        body: payload,
      });

      if (specialtyIds.length > 0) {
        await Promise.all(
          specialtyIds.map((specialtyId) =>
            typedApiRequest('/api/v1/trainers/{trainerId}/specialties', {
              method: 'post',
              params: { trainerId: created.id },
              body: { specialtyId },
            }),
          ),
        );
        return typedApiRequest('/api/v1/trainers/{trainerId}', {
          method: 'get',
          params: { trainerId: created.id },
        });
      }

      return created;
    },
    invalidateKeys: [['/api/v1/trainers']],
    successMessage: 'Trainer added.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const updateMutation = useMutate<
    {
      trainerId: string;
      payload: UpdateTrainerDto;
      toAdd: string[];
      toRemove: string[];
    },
    TrainerRecord
  >({
    mutationFn: async ({ trainerId, payload, toAdd, toRemove }) => {
      const updated = await typedApiRequest('/api/v1/trainers/{trainerId}', {
        method: 'patch',
        params: { trainerId },
        body: payload,
      });

      if (toAdd.length > 0 || toRemove.length > 0) {
        await Promise.all([
          ...toAdd.map((specialtyId) =>
            typedApiRequest('/api/v1/trainers/{trainerId}/specialties', {
              method: 'post',
              params: { trainerId },
              body: { specialtyId },
            }),
          ),
          ...toRemove.map((specialtyId) =>
            typedApiRequest('/api/v1/trainers/{trainerId}/specialties/{specialtyId}', {
              method: 'delete',
              params: { trainerId, specialtyId },
            }),
          ),
        ]);
        return typedApiRequest('/api/v1/trainers/{trainerId}', {
          method: 'get',
          params: { trainerId },
        });
      }

      return updated;
    },
    invalidateKeys: [['/api/v1/trainers'], ['/api/v1/trainers/{trainerId}']],
    successMessage: 'Trainer updated.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const watchedFirstName = form.watch('firstName');
  const watchedLastName = form.watch('lastName');
  const avatarInitials = getInitials(watchedFirstName, watchedLastName);

  const toggleSpecialty = (specialtyId: string) => {
    setSelectedSpecialtyIds((prev) =>
      prev.includes(specialtyId)
        ? prev.filter((id) => id !== specialtyId)
        : [...prev, specialtyId],
    );
  };

  const handleSubmit = async (values: TrainerFormValues) => {
    const commonPayload = {
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      email: emptyToNull(values.email),
      phone: emptyToNull(values.phone),
      dateOfBirth: emptyToNull(values.dateOfBirth),
      gender: values.gender ? values.gender : null,
      bio: emptyToNull(values.bio),
    };

    if (isEdit && trainer) {
      const currentSet = new Set(initialSpecialtyIds);
      const nextSet = new Set(selectedSpecialtyIds);
      const toAdd = [...nextSet].filter((id) => !currentSet.has(id));
      const toRemove = [...currentSet].filter((id) => !nextSet.has(id));

      const updatePayload: UpdateTrainerDto = {
        ...commonPayload,
        status: values.status,
      };
      await updateMutation.mutateAsync({
        trainerId: trainer.id,
        payload: updatePayload,
        toAdd,
        toRemove,
      });
      return;
    }

    const createPayload: CreateTrainerDto = {
      ...commonPayload,
      trainerCode: values.trainerCode.trim(),
      ...(values.hiredAt ? { hiredAt: `${values.hiredAt}T00:00:00.000Z` } : {}),
    };
    await createMutation.mutateAsync({
      payload: createPayload,
      specialtyIds: selectedSpecialtyIds,
    });
  };

  const {
    register,
    formState: { errors },
  } = form;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit trainer' : 'Add trainer'}
      description={
        isEdit
          ? 'Update coach profile, specialties, and availability status.'
          : 'Create a trainer profile and select their coaching specialties.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Create trainer'}
      form={form}
      knownFields={KNOWN_TRAINER_FIELDS}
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
            {[watchedFirstName, watchedLastName].filter(Boolean).join(' ') || 'New Trainer'}
          </p>
          <p className="text-xs text-slate-500">Initials badge shown instead of photo</p>
        </div>
      </div>

      {!isEdit ? (
        <FormField
          id={`${idPrefix}-trainerCode`}
          label="Trainer code"
          required
          hint="Unique code inside this gym (for example, TRN-101)."
          error={errors.trainerCode?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              {...register('trainerCode')}
              autoFocus
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="TRN-101"
            />
          )}
        </FormField>
      ) : (
        <FormField
          id={`${idPrefix}-trainerCode`}
          label="Trainer code"
          hint="Trainer code cannot be changed after creation."
        >
          {(a11y) => <Input {...a11y} value={trainer?.trainerCode ?? ''} disabled readOnly />}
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
              placeholder="Rohan"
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
              placeholder="Mehta"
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
              placeholder="trainer@example.com"
            />
          )}
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={`${idPrefix}-dateOfBirth`}
          label="Date of birth"
          error={errors.dateOfBirth?.message}
        >
          {(a11y) => <Input {...a11y} {...register('dateOfBirth')} type="date" />}
        </FormField>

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
      </div>

      {!isEdit ? (
        <FormField
          id={`${idPrefix}-hiredAt`}
          label="Hired on"
          error={errors.hiredAt?.message}
        >
          {(a11y) => <Input {...a11y} {...register('hiredAt')} type="date" />}
        </FormField>
      ) : (
        <FormField id={`${idPrefix}-status`} label="Status" error={errors.status?.message}>
          {(a11y) => (
            <Select {...a11y} {...register('status')}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="SUSPENDED">Suspended</option>
            </Select>
          )}
        </FormField>
      )}

      <FormField id={`${idPrefix}-bio`} label="Bio" error={errors.bio?.message}>
        {(a11y) => (
          <Textarea
            {...a11y}
            {...register('bio')}
            rows={3}
            placeholder="Coaching experience, focus areas, and training background..."
          />
        )}
      </FormField>

      <fieldset className="space-y-2.5 rounded-xl border border-slate-200 p-4">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-600">
          Specialties
        </legend>
        {specialtiesQuery.isLoading ? (
          <p className="text-xs text-slate-500">Loading specialties catalog...</p>
        ) : specialties.length === 0 ? (
          <p className="text-xs text-slate-500">No specialties available in catalog yet.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {specialties.map((specialty) => {
              const checked = selectedSpecialtyIds.includes(specialty.id);
              const inputId = `${idPrefix}-specialty-${specialty.id}`;
              return (
                <label
                  key={specialty.id}
                  htmlFor={inputId}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 hover:bg-slate-50"
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSpecialty(specialty.id)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus-visible:outline-2 focus-visible:outline-teal-700"
                  />
                  <span>{specialty.name}</span>
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
    </FormDialog>
  );
}

