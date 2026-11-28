'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useList, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { useActiveGym } from '@/lib/auth/session-context';
import { addDaysToDateInput, formatMoney, getTodayIstDateInput } from '@/lib/format';
import {
  computeGstPreview,
  InvoiceGstFields,
  validateGstAndAmountFields,
} from './invoice-gst-shared';

type MemberInvoiceRecord = ApiSchemas['MemberInvoiceViewDto'];
type CreateMemberInvoiceDto = ApiSchemas['CreateMemberInvoiceDto'];
type SubscriptionRecord = ApiSchemas['SubscriptionViewDto'];

function buildCreateInvoiceSchema(hasGymGstin: boolean) {
  return z
    .object({
      memberId: z.string().trim().min(1, 'Please select a member.'),
      subscriptionId: z.string(),
      subtotal: z.string(),
      discountAmount: z.string(),
      dueDate: z.string(),
      notes: z.string(),
      isGst: z.boolean(),
      gstRate: z.string(),
      supplierGstin: z.string(),
      supplierStateCode: z.string(),
      placeOfSupply: z.string(),
      customerGstin: z.string(),
      sacCode: z.string(),
    })
    .superRefine((values, ctx) => {
      for (const issue of validateGstAndAmountFields(values, {
        requireSupplierGstin: !hasGymGstin,
      })) {
        ctx.addIssue({
          code: 'custom',
          path: [issue.path],
          message: issue.message,
        });
      }
    });
}

type CreateInvoiceFormValues = z.infer<ReturnType<typeof buildCreateInvoiceSchema>>;

const KNOWN_FIELDS: readonly Path<CreateInvoiceFormValues>[] = [
  'memberId',
  'subscriptionId',
  'subtotal',
  'discountAmount',
  'dueDate',
  'notes',
  'isGst',
  'gstRate',
  'supplierGstin',
  'supplierStateCode',
  'placeOfSupply',
  'customerGstin',
  'sacCode',
];

export interface LockedBillingMember {
  id: string;
  firstName: string;
  lastName: string;
  memberCode: string;
}

export interface InvoiceFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultMemberId?: string | null;
  defaultSubscriptionId?: string | null;
  lockedMember?: LockedBillingMember | null;
  onCreated?: (invoice: MemberInvoiceRecord) => void;
}

export function InvoiceFormSheet({
  open,
  onOpenChange,
  defaultMemberId,
  defaultSubscriptionId,
  lockedMember,
  onCreated,
}: InvoiceFormSheetProps) {
  const { activeGym, isBranchScoped } = useActiveGym();
  const idPrefix = useId();
  const [memberSearchInput, setMemberSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const gymDefaultsSyncedRef = useRef(false);
  const subPrefilledRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(memberSearchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [memberSearchInput]);

  const gymQuery = useOne('/api/v1/gyms/{gymId}', {
    params: { gymId: activeGym?.gymId ?? '' },
    enabled: open && Boolean(activeGym?.gymId),
  });

  const gym = gymQuery.data;
  const hasGymGstin = Boolean(gym?.gstin);
  const schema = useMemo(() => buildCreateInvoiceSchema(hasGymGstin), [hasGymGstin]);

  const form = useForm<CreateInvoiceFormValues>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    reValidateMode: 'onChange',
    defaultValues: {
      memberId: lockedMember?.id ?? defaultMemberId ?? '',
      subscriptionId: defaultSubscriptionId ?? '',
      subtotal: '',
      discountAmount: '0',
      dueDate: addDaysToDateInput(getTodayIstDateInput(), 7),
      notes: '',
      isGst: false,
      gstRate: '18',
      supplierGstin: '',
      supplierStateCode: '',
      placeOfSupply: '',
      customerGstin: '',
      sacCode: '',
    },
  });

  const watchedMemberId = form.watch('memberId');
  const watchedSubscriptionId = form.watch('subscriptionId');
  const watchedSubtotal = form.watch('subtotal');
  const watchedDiscount = form.watch('discountAmount');
  const watchedIsGst = form.watch('isGst');
  const watchedGstRate = form.watch('gstRate');
  const watchedSupplierGstin = form.watch('supplierGstin');
  const watchedSupplierState = form.watch('supplierStateCode');
  const watchedPlaceOfSupply = form.watch('placeOfSupply');
  const watchedCustomerGstin = form.watch('customerGstin');

  const membersQuery = useList('/api/v1/members', {
    query: {
      search: debouncedSearch || undefined,
      branchId: isBranchScoped ? (activeGym?.branchId ?? undefined) : undefined,
      limit: 50,
      offset: 0,
    },
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: open && !lockedMember,
  });

  const defaultMemberQuery = useOne('/api/v1/members/{memberId}', {
    params: { memberId: defaultMemberId ?? '' },
    enabled: open && !lockedMember && Boolean(defaultMemberId),
  });

  const memberOptions = useMemo(() => {
    const items = [...(membersQuery.data?.items ?? [])];
    const prefilled = defaultMemberQuery.data;
    if (prefilled && !items.some((m) => m.id === prefilled.id)) {
      items.unshift(prefilled);
    }
    return items;
  }, [defaultMemberQuery.data, membersQuery.data?.items]);

  const memberSubscriptionsQuery = useList('/api/v1/subscriptions', {
    query: { memberId: watchedMemberId || undefined, limit: 50, offset: 0 },
    enabled: open && Boolean(watchedMemberId),
  });

  const memberSubscriptions: readonly SubscriptionRecord[] = useMemo(
    () => memberSubscriptionsQuery.data?.items ?? [],
    [memberSubscriptionsQuery.data?.items],
  );

  // Reset cleanly on open
  useEffect(() => {
    if (!open) {
      gymDefaultsSyncedRef.current = false;
      subPrefilledRef.current = false;
      return;
    }
    setMemberSearchInput('');
    setDebouncedSearch('');
    gymDefaultsSyncedRef.current = false;
    subPrefilledRef.current = false;

    const fallbackState = gym?.gstStateCode ?? (gym?.gstin ? gym.gstin.slice(0, 2) : '');
    const defaultRate =
      gym?.gstEnabled && Number(gym.defaultGstRate) > 0 ? String(Number(gym.defaultGstRate)) : '18';

    form.reset({
      memberId: lockedMember?.id ?? defaultMemberId ?? '',
      subscriptionId: defaultSubscriptionId ?? '',
      subtotal: '',
      discountAmount: '0',
      dueDate: addDaysToDateInput(getTodayIstDateInput(), 7),
      notes: '',
      isGst: Boolean(gym?.gstEnabled),
      gstRate: defaultRate,
      supplierGstin: gym?.gstin ?? '',
      supplierStateCode: fallbackState,
      placeOfSupply: fallbackState,
      customerGstin: '',
      sacCode: gym?.defaultSacCode ?? '',
    });
    if (gym) {
      gymDefaultsSyncedRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultMemberId, defaultSubscriptionId, form, lockedMember?.id, open]);

  // Apply gym defaults once gym finishes loading if user hasn't edited yet
  useEffect(() => {
    if (!open || !gym || gymDefaultsSyncedRef.current) return;
    gymDefaultsSyncedRef.current = true;
    if (form.formState.isDirty) return;
    const stateCode = gym.gstStateCode ?? (gym.gstin ? gym.gstin.slice(0, 2) : '');
    const defaultRate =
      gym.gstEnabled && Number(gym.defaultGstRate) > 0 ? String(Number(gym.defaultGstRate)) : '18';
    form.setValue('isGst', Boolean(gym.gstEnabled));
    form.setValue('gstRate', defaultRate);
    form.setValue('supplierGstin', gym.gstin ?? '');
    form.setValue('supplierStateCode', stateCode);
    form.setValue('placeOfSupply', stateCode);
    form.setValue('sacCode', gym.defaultSacCode ?? '');
  }, [form, gym, open]);

  // Pre-fill subtotal from defaultSubscriptionId when subscriptions finish loading
  useEffect(() => {
    if (!open || subPrefilledRef.current || !watchedSubscriptionId) return;
    const matched = memberSubscriptions.find((s) => s.id === watchedSubscriptionId);
    if (matched) {
      subPrefilledRef.current = true;
      if (!form.getValues('subtotal').trim()) {
        form.setValue('subtotal', String(Number(matched.price)), { shouldValidate: true });
      }
    }
  }, [form, memberSubscriptions, open, watchedSubscriptionId]);

  const createMutation = useMutate<CreateMemberInvoiceDto, MemberInvoiceRecord>({
    mutationFn: (payload) =>
      typedApiRequest('/api/v1/member-invoices', {
        method: 'post',
        body: payload,
      }),
    invalidateKeys: [
      ['/api/v1/member-invoices'],
      ['/api/v1/member-invoices/summary'],
      ['/api/v1/members/{memberId}'],
    ],
    successMessage: 'Invoice created.',
    silentErrorToast: true,
    onSuccess: (created) => {
      onOpenChange(false);
      onCreated?.(created);
    },
  });

  const currency = gym?.currency ?? 'INR';
  const preview = useMemo(
    () =>
      computeGstPreview({
        subtotal: watchedSubtotal,
        discountAmount: watchedDiscount,
        isGst: watchedIsGst,
        gstRate: watchedGstRate,
        supplierStateCode: watchedSupplierState,
        placeOfSupply: watchedPlaceOfSupply,
        supplierGstin: watchedSupplierGstin || gym?.gstin || '',
        customerGstin: watchedCustomerGstin,
      }),
    [
      gym?.gstin,
      watchedCustomerGstin,
      watchedDiscount,
      watchedGstRate,
      watchedIsGst,
      watchedPlaceOfSupply,
      watchedSubtotal,
      watchedSupplierGstin,
      watchedSupplierState,
    ],
  );

  const handleSubmit = async (values: CreateInvoiceFormValues) => {
    const payload: CreateMemberInvoiceDto = {
      memberId: values.memberId,
      subscriptionId: values.subscriptionId.trim() ? values.subscriptionId.trim() : null,
      subtotal: Number(values.subtotal),
      discountAmount: values.discountAmount.trim() ? Number(values.discountAmount) : 0,
      dueDate: `${values.dueDate}T00:00:00.000+05:30`,
      notes: values.notes.trim() ? values.notes.trim() : null,
      isGst: values.isGst,
      ...(values.isGst
        ? {
            gstRate: Number(values.gstRate),
            supplierGstin: values.supplierGstin.trim() ? values.supplierGstin.trim() : null,
            supplierStateCode: values.supplierStateCode.trim()
              ? values.supplierStateCode.trim()
              : null,
            placeOfSupply: values.placeOfSupply.trim(),
            customerGstin: values.customerGstin.trim() ? values.customerGstin.trim() : null,
            sacCode: values.sacCode.trim() ? values.sacCode.trim() : null,
          }
        : {}),
    };
    await createMutation.mutateAsync(payload);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New invoice"
      description="Issue a GST or non-GST invoice for a member."
      submitLabel="Create invoice"
      savingLabel="Creating..."
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        {lockedMember ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
            <p className="text-xs font-medium text-slate-500">Member</p>
            <p className="font-semibold text-slate-900">
              {lockedMember.firstName} {lockedMember.lastName} ({lockedMember.memberCode})
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <FormField
              id={`${idPrefix}-memberSearch`}
              label="Find member"
              hint="Search by name, phone, or member code."
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  type="search"
                  value={memberSearchInput}
                  onChange={(e) => setMemberSearchInput(e.target.value)}
                  placeholder="Search members..."
                />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-memberId`}
              label="Member"
              required
              error={form.formState.errors.memberId?.message}
            >
              {(a11y) => (
                <Select
                  {...a11y}
                  name="memberId"
                  value={watchedMemberId}
                  onChange={(e) => {
                    form.setValue('memberId', e.target.value, {
                      shouldValidate: true,
                      shouldDirty: true,
                    });
                    form.setValue('subscriptionId', '');
                    subPrefilledRef.current = false;
                  }}
                >
                  <option value="">
                    {membersQuery.isLoading ? 'Loading members...' : 'Select a member'}
                  </option>
                  {memberOptions.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.firstName} {member.lastName} ({member.memberCode})
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
          </div>
        )}

        {watchedMemberId ? (
          <FormField
            id={`${idPrefix}-subscriptionId`}
            label="Subscription (optional)"
            hint="Picking a subscription pre-fills the invoice amount."
            error={form.formState.errors.subscriptionId?.message}
          >
            {(a11y) => (
              <Select
                {...a11y}
                name="subscriptionId"
                value={watchedSubscriptionId}
                onChange={(e) => {
                  const nextSubId = e.target.value;
                  form.setValue('subscriptionId', nextSubId, {
                    shouldValidate: true,
                    shouldDirty: true,
                  });
                  const picked = memberSubscriptions.find((s) => s.id === nextSubId);
                  if (picked) {
                    form.setValue('subtotal', String(Number(picked.price)), {
                      shouldValidate: true,
                      shouldDirty: true,
                    });
                  }
                }}
              >
                <option value="">
                  {memberSubscriptionsQuery.isLoading
                    ? 'Loading subscriptions...'
                    : 'No subscription linked'}
                </option>
                {memberSubscriptions.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.planName} — {sub.planVersionName} ({formatMoney(sub.price, sub.currency)})
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            id={`${idPrefix}-subtotal`}
            label="Subtotal"
            required
            error={form.formState.errors.subtotal?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step={0.01}
                placeholder="0.00"
                {...form.register('subtotal')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-discountAmount`}
            label="Discount"
            error={form.formState.errors.discountAmount?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step={0.01}
                placeholder="0.00"
                {...form.register('discountAmount')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-dueDate`}
            label="Due date"
            required
            error={form.formState.errors.dueDate?.message}
          >
            {(a11y) => <Input {...a11y} type="date" {...form.register('dueDate')} />}
          </FormField>
        </div>

        <InvoiceGstFields
          idPrefix={idPrefix}
          register={form.register}
          errors={form.formState.errors}
          isGst={watchedIsGst}
          hasGymGstin={hasGymGstin}
          preview={preview}
          currency={currency}
        />

        <FormField
          id={`${idPrefix}-notes`}
          label="Description / Notes"
          error={form.formState.errors.notes?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              placeholder="Optional description, line details, or billing note..."
              {...form.register('notes')}
            />
          )}
        </FormField>
      </div>
    </FormDialog>
  );
}
