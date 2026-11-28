'use client';

import React, { useEffect, useId, useMemo, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';

type PlanRecord = ApiSchemas['PlanViewDto'];
type PlanVersionRecord = ApiSchemas['PlanVersionViewDto'];
type CreatePlanDto = ApiSchemas['CreatePlanDto'];
type CreatePlanVersionDto = ApiSchemas['CreatePlanVersionDto'];
type UpdatePlanDto = ApiSchemas['UpdatePlanDto'];
type UpdatePlanVersionDto = ApiSchemas['UpdatePlanVersionDto'];

const CURRENCY_VALUES = ['INR', 'USD', 'EUR', 'GBP'] as const;

const planFormSchema = z.object({
  name: z.string().trim().min(1, 'Plan name is required.'),
  code: z.string().trim().min(1, 'Plan code is required.'),
  description: z.string().trim(),
  durationDays: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (!val) return false;
        const parsed = Number(val);
        return Number.isInteger(parsed) && parsed >= 1;
      },
      { message: 'Duration must be a whole number of at least 1 day.' },
    ),
  price: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (!val || !/^\d+(\.\d{1,2})?$/.test(val)) return false;
        const parsed = Number(val);
        return Number.isFinite(parsed) && parsed >= 0;
      },
      { message: 'Enter a non-negative price with up to 2 decimal places.' },
    ),
  currency: z.enum(CURRENCY_VALUES),
  maxFreezeDays: z
    .string()
    .trim()
    .refine(
      (val) => {
        if (val === '') return false;
        const parsed = Number(val);
        return Number.isInteger(parsed) && parsed >= 0;
      },
      { message: 'Max freeze days must be a whole number of 0 or more.' },
    ),
  isActive: z.boolean(),
});

type PlanFormValues = z.infer<typeof planFormSchema>;

const KNOWN_PLAN_FIELDS: readonly Path<PlanFormValues>[] = [
  'name',
  'code',
  'description',
  'durationDays',
  'price',
  'currency',
  'maxFreezeDays',
  'isActive',
];

export function pickCurrentPlanVersion(plan?: PlanRecord | null): PlanVersionRecord | null {
  const versions = plan?.versions ?? [];
  if (versions.length === 0) return null;
  return versions.find((v) => v.isActive) ?? versions[0] ?? null;
}

function slugifyPlanCode(name: string): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || '';
}

function emptyToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

function formatNumericPriceInput(raw: string | undefined): string {
  if (!raw) return '';
  const num = Number(raw);
  return Number.isFinite(num) ? String(num) : raw;
}

export interface PlanFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan?: PlanRecord | null;
  onSaved?: (saved: PlanRecord) => void;
}

export function PlanFormDialog({ open, onOpenChange, plan, onSaved }: PlanFormDialogProps) {
  const isEdit = Boolean(plan);
  const idPrefix = useId();
  const codeManuallyEditedRef = useRef(false);

  const currentVersion = useMemo(() => pickCurrentPlanVersion(plan), [plan]);

  const form = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    mode: 'onBlur',
    reValidateMode: 'onChange',
    defaultValues: {
      name: plan?.name ?? '',
      code: plan?.code ?? '',
      description: plan?.description ?? '',
      durationDays: currentVersion ? String(currentVersion.durationDays) : '30',
      price: currentVersion ? formatNumericPriceInput(currentVersion.price) : '',
      currency:
        currentVersion &&
        CURRENCY_VALUES.includes(currentVersion.currency as (typeof CURRENCY_VALUES)[number])
          ? (currentVersion.currency as (typeof CURRENCY_VALUES)[number])
          : 'INR',
      maxFreezeDays: currentVersion ? String(currentVersion.maxFreezeDays) : '0',
      isActive: plan?.isActive ?? true,
    },
  });

  useEffect(() => {
    if (!open) return;
    codeManuallyEditedRef.current = Boolean(plan);
    form.reset({
      name: plan?.name ?? '',
      code: plan?.code ?? '',
      description: plan?.description ?? '',
      durationDays: currentVersion ? String(currentVersion.durationDays) : '30',
      price: currentVersion ? formatNumericPriceInput(currentVersion.price) : '',
      currency:
        currentVersion &&
        CURRENCY_VALUES.includes(currentVersion.currency as (typeof CURRENCY_VALUES)[number])
          ? (currentVersion.currency as (typeof CURRENCY_VALUES)[number])
          : 'INR',
      maxFreezeDays: currentVersion ? String(currentVersion.maxFreezeDays) : '0',
      isActive: plan?.isActive ?? true,
    });
  }, [currentVersion, form, open, plan]);

  const savePlanMutation = useMutate<PlanFormValues, PlanRecord>({
    mutationFn: async (values) => {
      const durationDays = Number(values.durationDays);
      const price = Number(values.price);
      const maxFreezeDays = Number(values.maxFreezeDays);
      const description = emptyToNull(values.description);

      if (!isEdit || !plan) {
        const planPayload: CreatePlanDto = {
          name: values.name.trim(),
          code: values.code.trim(),
          description,
          isActive: values.isActive,
        };
        const createdPlan = await typedApiRequest('/api/v1/plans', {
          method: 'post',
          body: planPayload,
        });

        const versionPayload: CreatePlanVersionDto = {
          name: `${values.name.trim()} v1`,
          durationDays,
          price,
          currency: values.currency,
          maxFreezeDays,
          isActive: true,
        };
        const createdVersion = await typedApiRequest('/api/v1/plans/{planId}/versions', {
          method: 'post',
          params: { planId: createdPlan.id },
          body: versionPayload,
        });
        return { ...createdPlan, versions: [createdVersion] };
      }

      const planChanged =
        values.name.trim() !== plan.name ||
        values.code.trim() !== plan.code ||
        description !== (plan.description ?? null) ||
        values.isActive !== plan.isActive;

      let latestPlan = plan;
      if (planChanged) {
        const updatePayload: UpdatePlanDto = {
          name: values.name.trim(),
          code: values.code.trim(),
          description,
          isActive: values.isActive,
        };
        latestPlan = await typedApiRequest('/api/v1/plans/{planId}', {
          method: 'patch',
          params: { planId: plan.id },
          body: updatePayload,
        });
      }

      const versionChanged =
        !currentVersion ||
        durationDays !== currentVersion.durationDays ||
        price !== Number(currentVersion.price) ||
        values.currency !== currentVersion.currency ||
        maxFreezeDays !== currentVersion.maxFreezeDays;

      if (versionChanged) {
        const highestVersion = (plan.versions ?? []).reduce(
          (max, item) => Math.max(max, item.version),
          0,
        );
        const versionPayload: CreatePlanVersionDto = {
          name: `${values.name.trim()} v${highestVersion + 1}`,
          durationDays,
          price,
          currency: values.currency,
          maxFreezeDays,
          isActive: true,
        };
        const createdVersion = await typedApiRequest('/api/v1/plans/{planId}/versions', {
          method: 'post',
          params: { planId: plan.id },
          body: versionPayload,
        });

        if (currentVersion && currentVersion.isActive) {
          const retirePayload: UpdatePlanVersionDto = { isActive: false };
          await typedApiRequest('/api/v1/plans/{planId}/versions/{versionId}', {
            method: 'patch',
            params: { planId: plan.id, versionId: currentVersion.id },
            body: retirePayload,
          });
        }

        latestPlan = {
          ...latestPlan,
          versions: [createdVersion, ...(plan.versions ?? [])],
        };
      }

      return latestPlan;
    },
    invalidateKeys: [
      ['/api/v1/plans'],
      ['/api/v1/plans/{planId}'],
      ['/api/v1/plans/{planId}/versions'],
      ['/api/v1/subscriptions'],
    ],
    successMessage: isEdit ? 'Plan updated.' : 'Plan created.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const nameReg = form.register('name');

  const handleSubmit = async (values: PlanFormValues) => {
    await savePlanMutation.mutateAsync(values);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit membership plan' : 'Add membership plan'}
      description={
        isEdit
          ? 'Update plan details or publish updated pricing and freeze terms.'
          : 'Create a gym-wide membership tier and set its initial duration, price, and freeze budget.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Create plan'}
      savingLabel={isEdit ? 'Saving...' : 'Creating...'}
      form={form}
      knownFields={KNOWN_PLAN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <FormField
          id={`${idPrefix}-name`}
          label="Name"
          required
          error={form.formState.errors.name?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="Gold Monthly"
              {...nameReg}
              onChange={(event) => {
                nameReg.onChange(event);
                if (!isEdit && !codeManuallyEditedRef.current) {
                  form.setValue('code', slugifyPlanCode(event.target.value), {
                    shouldValidate: false,
                  });
                }
              }}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-code`}
          label="Plan code"
          required
          hint="Short unique code shown on invoices and reports (e.g. GOLD-MONTHLY)."
          error={form.formState.errors.code?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="GOLD-MONTHLY"
              {...form.register('code', {
                onChange: () => {
                  codeManuallyEditedRef.current = true;
                },
              })}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-description`}
          label="Description"
          error={form.formState.errors.description?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              placeholder="Full access to gym floor and group classes."
              {...form.register('description')}
            />
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-durationDays`}
            label="Duration (days)"
            required
            error={form.formState.errors.durationDays?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={1}
                step={1}
                {...form.register('durationDays')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-maxFreezeDays`}
            label="Max freeze days"
            required
            error={form.formState.errors.maxFreezeDays?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step={1}
                {...form.register('maxFreezeDays')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-price`}
            label="Price"
            required
            error={form.formState.errors.price?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step="0.01"
                placeholder="2500.00"
                {...form.register('price')}
              />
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
                {CURRENCY_VALUES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <input
            id={`${idPrefix}-isActive`}
            type="checkbox"
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            {...form.register('isActive')}
          />
          <label htmlFor={`${idPrefix}-isActive`} className="text-sm font-medium text-slate-800">
            Active — allow new subscriptions on this plan
          </label>
        </div>

        <p className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2.5 text-xs text-teal-900">
          Existing members keep the price they bought at. Changing price, duration, currency, or max
          freeze days creates a new pricing version for new subscriptions.
        </p>
      </div>
    </FormDialog>
  );
}
