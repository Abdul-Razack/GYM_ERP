'use client';

import React, { useEffect, useId, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { toDateInputValue } from '@/lib/format';

type CertificationRecord = ApiSchemas['TrainerCertificationViewDto'];
type AddCertificationDto = ApiSchemas['AddTrainerCertificationDto'];
type UpdateCertificationDto = ApiSchemas['UpdateTrainerCertificationDto'];

const optionalDateSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || /^\d{4}-\d{2}-\d{2}$/.test(val), {
    message: 'Enter a valid date.',
  });

const certificationSchema = z
  .object({
    certificationName: z.string().trim().min(1, 'Certification name is required.'),
    issuingOrganization: z.string().trim(),
    issuedAt: optionalDateSchema,
    expiresAt: optionalDateSchema,
  })
  .superRefine((values, ctx) => {
    if (values.issuedAt && values.expiresAt && values.expiresAt <= values.issuedAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry date must be after issue date.',
      });
    }
  });

type CertificationFormValues = z.infer<typeof certificationSchema>;

const KNOWN_CERT_FIELDS: readonly Path<CertificationFormValues>[] = [
  'certificationName',
  'issuingOrganization',
  'issuedAt',
  'expiresAt',
];

function emptyToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function dateInputToIsoOrNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? `${trimmed}T00:00:00.000Z` : null;
}

export interface CertificationFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trainerId: string;
  certification?: CertificationRecord | null;
  onSaved?: (saved: CertificationRecord) => void;
}

export function CertificationFormDialog({
  open,
  onOpenChange,
  trainerId,
  certification,
  onSaved,
}: CertificationFormDialogProps) {
  const isEdit = Boolean(certification);
  const idPrefix = useId();
  const resolver = useMemo(() => zodResolver(certificationSchema), []);

  const form = useForm<CertificationFormValues>({
    resolver,
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      certificationName: certification?.certificationName ?? '',
      issuingOrganization: certification?.issuingOrganization ?? '',
      issuedAt: toDateInputValue(certification?.issuedAt),
      expiresAt: toDateInputValue(certification?.expiresAt),
    },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      certificationName: certification?.certificationName ?? '',
      issuingOrganization: certification?.issuingOrganization ?? '',
      issuedAt: toDateInputValue(certification?.issuedAt),
      expiresAt: toDateInputValue(certification?.expiresAt),
    });
  }, [certification, form, open]);

  const addMutation = useMutate<AddCertificationDto, CertificationRecord>({
    mutationFn: (payload) =>
      typedApiRequest('/api/v1/trainers/{trainerId}/certifications', {
        method: 'post',
        params: { trainerId },
        body: payload,
      }),
    invalidateKeys: [['/api/v1/trainers'], ['/api/v1/trainers/{trainerId}']],
    successMessage: 'Certification added.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const updateMutation = useMutate<
    { certId: string; payload: UpdateCertificationDto },
    CertificationRecord
  >({
    mutationFn: ({ certId, payload }) =>
      typedApiRequest('/api/v1/trainers/{trainerId}/certifications/{certId}', {
        method: 'patch',
        params: { trainerId, certId },
        body: payload,
      }),
    invalidateKeys: [['/api/v1/trainers'], ['/api/v1/trainers/{trainerId}']],
    successMessage: 'Certification updated.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const handleSubmit = async (values: CertificationFormValues) => {
    const payload = {
      certificationName: values.certificationName.trim(),
      issuingOrganization: emptyToNull(values.issuingOrganization),
      issuedAt: dateInputToIsoOrNull(values.issuedAt),
      expiresAt: dateInputToIsoOrNull(values.expiresAt),
    };

    if (isEdit && certification) {
      await updateMutation.mutateAsync({ certId: certification.id, payload });
      return;
    }

    await addMutation.mutateAsync(payload);
  };

  const {
    register,
    formState: { errors },
  } = form;

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit certification' : 'Add certification'}
      description={
        isEdit
          ? 'Update credential details and renewal dates.'
          : 'Record a coaching certification or license.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Add certification'}
      form={form}
      knownFields={KNOWN_CERT_FIELDS}
      onSubmit={handleSubmit}
    >
      <FormField
        id={`${idPrefix}-certificationName`}
        label="Certification name"
        required
        error={errors.certificationName?.message}
      >
        {(a11y) => (
          <Input
            {...a11y}
            {...register('certificationName')}
            autoFocus
            placeholder="ACE Certified Personal Trainer"
          />
        )}
      </FormField>

      <FormField
        id={`${idPrefix}-issuingOrganization`}
        label="Issuing body"
        error={errors.issuingOrganization?.message}
      >
        {(a11y) => (
          <Input
            {...a11y}
            {...register('issuingOrganization')}
            placeholder="American Council on Exercise"
          />
        )}
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id={`${idPrefix}-issuedAt`}
          label="Issued on"
          error={errors.issuedAt?.message}
        >
          {(a11y) => <Input {...a11y} {...register('issuedAt')} type="date" />}
        </FormField>

        <FormField
          id={`${idPrefix}-expiresAt`}
          label="Expires on"
          error={errors.expiresAt?.message}
        >
          {(a11y) => <Input {...a11y} {...register('expiresAt')} type="date" />}
        </FormField>
      </div>
    </FormDialog>
  );
}

