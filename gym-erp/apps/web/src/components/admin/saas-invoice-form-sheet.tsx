'use client';

import React, { useEffect, useId, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import {
  computeGstPreview,
  GSTIN_PATTERN,
  round2,
  STATE_CODE_PATTERN,
} from '@/components/billing/invoice-gst-shared';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  addDaysToDateInput,
  formatMoney,
  getIstCurrentMonthRangeInputs,
  getTodayIstDateInput,
} from '@/lib/format';

type CreateSaasInvoiceDto = ApiSchemas['CreateSaasInvoiceDto'];
type SaasInvoiceView = ApiSchemas['SaasInvoiceViewDto'];

const CURRENCY_OPTIONS: readonly CreateSaasInvoiceDto['currency'][] = ['INR', 'USD', 'EUR', 'GBP'];

const SAAS_INVOICE_SCHEMA = z
  .object({
    organizationId: z.string().trim().min(1, 'Please select an organization.'),
    gymId: z.string(),
    billingPeriodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter billing period start date.'),
    billingPeriodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter billing period end date.'),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid due date.'),
    currency: z.enum(['INR', 'USD', 'EUR', 'GBP']),
    baseSubscription: z.string(),
    neonUsageCost: z.string(),
    sanityUsageCost: z.string(),
    maintenanceCost: z.string(),
    markupRate: z.string(),
    isGst: z.boolean(),
    gstRate: z.string(),
    supplierGstin: z.string(),
    placeOfSupply: z.string(),
    customerGstin: z.string(),
    sacCode: z.string(),
    notes: z.string(),
  })
  .superRefine((values, ctx) => {
    const nonNegFields: Array<{ key: 'baseSubscription' | 'neonUsageCost' | 'sanityUsageCost' | 'maintenanceCost'; label: string }> = [
      { key: 'baseSubscription', label: 'Base subscription' },
      { key: 'neonUsageCost', label: 'Neon usage cost' },
      { key: 'sanityUsageCost', label: 'Sanity usage cost' },
      { key: 'maintenanceCost', label: 'Maintenance cost' },
    ];

    for (const field of nonNegFields) {
      const raw = values[field.key].trim();
      if (field.key === 'baseSubscription' && !raw) {
        ctx.addIssue({
          code: 'custom',
          path: [field.key],
          message: 'Base subscription is required.',
        });
        continue;
      }
      if (!raw) continue;
      const num = Number(raw);
      if (Number.isNaN(num) || num < 0) {
        ctx.addIssue({
          code: 'custom',
          path: [field.key],
          message: `${field.label} must be 0 or higher.`,
        });
      }
    }

    const markupRaw = values.markupRate.trim();
    if (markupRaw) {
      const markup = Number(markupRaw);
      if (Number.isNaN(markup) || markup < 0 || markup > 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['markupRate'],
          message: 'Markup rate must be between 0 and 1 (for example, 0.15 for 15%).',
        });
      }
    }

    if (values.billingPeriodStart && values.billingPeriodEnd && values.billingPeriodStart > values.billingPeriodEnd) {
      ctx.addIssue({
        code: 'custom',
        path: ['billingPeriodEnd'],
        message: 'Billing period end must be on or after the start date.',
      });
    }

    if (values.isGst) {
      const gstNum = Number(values.gstRate);
      if (!values.gstRate.trim() || Number.isNaN(gstNum) || gstNum < 0 || gstNum > 100) {
        ctx.addIssue({
          code: 'custom',
          path: ['gstRate'],
          message: 'GST rate must be between 0 and 100.',
        });
      }
      const supplier = values.supplierGstin.trim().toUpperCase();
      if (!supplier || !GSTIN_PATTERN.test(supplier)) {
        ctx.addIssue({
          code: 'custom',
          path: ['supplierGstin'],
          message: 'Enter a valid 15-character uppercase Supplier GSTIN.',
        });
      }
      const place = values.placeOfSupply.trim();
      if (place && !STATE_CODE_PATTERN.test(place)) {
        ctx.addIssue({
          code: 'custom',
          path: ['placeOfSupply'],
          message: 'Place of supply must be a 2-digit state code.',
        });
      }
      const customer = values.customerGstin.trim().toUpperCase();
      if (customer && !GSTIN_PATTERN.test(customer)) {
        ctx.addIssue({
          code: 'custom',
          path: ['customerGstin'],
          message: 'Enter a valid 15-character uppercase Customer GSTIN.',
        });
      }
    }
  });

type SaasInvoiceFormValues = z.infer<typeof SAAS_INVOICE_SCHEMA>;

const KNOWN_FIELDS: readonly Path<SaasInvoiceFormValues>[] = [
  'organizationId',
  'gymId',
  'billingPeriodStart',
  'billingPeriodEnd',
  'dueDate',
  'currency',
  'baseSubscription',
  'neonUsageCost',
  'sanityUsageCost',
  'maintenanceCost',
  'markupRate',
  'isGst',
  'gstRate',
  'supplierGstin',
  'placeOfSupply',
  'customerGstin',
  'sacCode',
  'notes',
];

function getIstMonthEndFromStart(startDateInput: string): string {
  const match = startDateInput.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return startDateInput;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0));
  return lastDay.toISOString().slice(0, 10);
}

export interface SaasInvoiceFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultOrganizationId?: string;
  onCreated?: (invoice: SaasInvoiceView) => void;
}

export function SaasInvoiceFormSheet({
  open,
  onOpenChange,
  defaultOrganizationId = '',
  onCreated,
}: SaasInvoiceFormSheetProps) {
  const idPrefix = useId();

  const form = useForm<SaasInvoiceFormValues>({
    resolver: zodResolver(SAAS_INVOICE_SCHEMA),
    mode: 'onChange',
    defaultValues: {
      organizationId: defaultOrganizationId,
      gymId: '',
      billingPeriodStart: getIstCurrentMonthRangeInputs().from,
      billingPeriodEnd: getIstMonthEndFromStart(getIstCurrentMonthRangeInputs().from),
      dueDate: addDaysToDateInput(getTodayIstDateInput(), 7),
      currency: 'INR',
      baseSubscription: '',
      neonUsageCost: '0',
      sanityUsageCost: '0',
      maintenanceCost: '0',
      markupRate: '0',
      isGst: false,
      gstRate: '18',
      supplierGstin: '',
      placeOfSupply: '',
      customerGstin: '',
      sacCode: '998314',
      notes: '',
    },
  });

  useEffect(() => {
    if (!open) return;
    const monthRange = getIstCurrentMonthRangeInputs();
    form.reset({
      organizationId: defaultOrganizationId,
      gymId: '',
      billingPeriodStart: monthRange.from,
      billingPeriodEnd: getIstMonthEndFromStart(monthRange.from),
      dueDate: addDaysToDateInput(getTodayIstDateInput(), 7),
      currency: 'INR',
      baseSubscription: '',
      neonUsageCost: '0',
      sanityUsageCost: '0',
      maintenanceCost: '0',
      markupRate: '0',
      isGst: false,
      gstRate: '18',
      supplierGstin: '',
      placeOfSupply: '',
      customerGstin: '',
      sacCode: '998314',
      notes: '',
    });
  }, [defaultOrganizationId, form, open]);

  const watchedOrgId = form.watch('organizationId');
  const watchedBase = form.watch('baseSubscription');
  const watchedNeon = form.watch('neonUsageCost');
  const watchedSanity = form.watch('sanityUsageCost');
  const watchedMaint = form.watch('maintenanceCost');
  const watchedMarkup = form.watch('markupRate');
  const watchedIsGst = form.watch('isGst');
  const watchedGstRate = form.watch('gstRate');
  const watchedSupplierGstin = form.watch('supplierGstin');
  const watchedPlaceOfSupply = form.watch('placeOfSupply');
  const watchedCustomerGstin = form.watch('customerGstin');
  const watchedCurrency = form.watch('currency');

  const orgsQuery = useList('/api/v1/organizations', {
    skipTenantHeaders: true,
    query: { limit: 100, offset: 0 },
    enabled: open,
  });

  const gymsQuery = useList('/api/v1/gyms', {
    skipTenantHeaders: true,
    query: { organizationId: watchedOrgId, limit: 100, offset: 0 },
    enabled: open && Boolean(watchedOrgId),
  });

  const breakdownPreview = useMemo(() => {
    const base = Math.max(0, Number(watchedBase) || 0);
    const neon = Math.max(0, Number(watchedNeon) || 0);
    const sanity = Math.max(0, Number(watchedSanity) || 0);
    const maintenance = Math.max(0, Number(watchedMaint) || 0);
    const markupRaw = Number(watchedMarkup);
    const markup = Number.isNaN(markupRaw) || markupRaw < 0 ? 0 : markupRaw;

    const usageBase = round2(neon + sanity);
    const usageWithMarkup = round2(usageBase * (1 + markup));
    const usageMarkup = round2(usageWithMarkup - usageBase);
    const subtotal = round2(base + usageWithMarkup + maintenance);

    const supplierNormalized = watchedSupplierGstin.trim().toUpperCase();
    const gst = computeGstPreview({
      subtotal: String(subtotal),
      discountAmount: '0',
      isGst: watchedIsGst,
      gstRate: watchedGstRate,
      supplierGstin: supplierNormalized,
      supplierStateCode: supplierNormalized.slice(0, 2),
      placeOfSupply: watchedPlaceOfSupply.trim() || supplierNormalized.slice(0, 2),
      customerGstin: watchedCustomerGstin.trim().toUpperCase(),
    });

    return { usageBase, usageMarkup, subtotal, gst };
  }, [
    watchedBase,
    watchedCustomerGstin,
    watchedGstRate,
    watchedIsGst,
    watchedMaint,
    watchedMarkup,
    watchedNeon,
    watchedPlaceOfSupply,
    watchedSanity,
    watchedSupplierGstin,
  ]);

  const createMutation = useMutate<CreateSaasInvoiceDto, SaasInvoiceView>({
    mutationFn: (payload) =>
      typedApiRequest('/api/v1/saas-billing/invoices', {
        method: 'post',
        body: payload,
        skipTenantHeaders: true,
      }),
    invalidateKeys: [
      ['/api/v1/saas-billing/admin/invoices'],
      ['/api/v1/platform/overview'],
      ['/api/v1/audit-logs/platform'],
    ],
    successMessage: (created) => `Draft SaaS invoice ${created.invoiceNumber} created.`,
    silentErrorToast: true,
    onSuccess: (created) => {
      onOpenChange(false);
      onCreated?.(created);
    },
  });

  const handleSubmit = async (values: SaasInvoiceFormValues) => {
    const supplierGstin = values.supplierGstin.trim().toUpperCase();
    const placeOfSupply =
      values.placeOfSupply.trim() || (supplierGstin ? supplierGstin.slice(0, 2) : '');
    const customerGstin = values.customerGstin.trim().toUpperCase();

    const payload: CreateSaasInvoiceDto = {
      organizationId: values.organizationId,
      gymId: values.gymId.trim() ? values.gymId.trim() : null,
      billingPeriodStart: new Date(`${values.billingPeriodStart}T00:00:00.000+05:30`).toISOString(),
      billingPeriodEnd: new Date(`${values.billingPeriodEnd}T23:59:59.999+05:30`).toISOString(),
      dueDate: new Date(`${values.dueDate}T23:59:59.999+05:30`).toISOString(),
      currency: values.currency,
      baseSubscription: Number(values.baseSubscription),
      neonUsageCost: values.neonUsageCost.trim() ? Number(values.neonUsageCost) : 0,
      sanityUsageCost: values.sanityUsageCost.trim() ? Number(values.sanityUsageCost) : 0,
      maintenanceCost: values.maintenanceCost.trim() ? Number(values.maintenanceCost) : 0,
      markupRate: values.markupRate.trim() ? Number(values.markupRate) : 0,
      isGst: values.isGst,
      ...(values.isGst
        ? {
            gstRate: Number(values.gstRate),
            supplierGstin,
            placeOfSupply: placeOfSupply || null,
            customerGstin: customerGstin || null,
            sacCode: values.sacCode.trim() ? values.sacCode.trim() : null,
          }
        : {}),
      notes: values.notes.trim() ? values.notes.trim() : null,
    };

    await createMutation.mutateAsync(payload);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Create SaaS invoice"
      description="Create a draft SaaS invoice for an organization. Final tax and totals are confirmed by the server."
      submitLabel="Create draft invoice"
      savingLabel="Creating..."
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-organizationId`}
            label="Organization"
            required
            error={form.formState.errors.organizationId?.message}
          >
            {(a11y) => (
              <Select
                {...a11y}
                {...form.register('organizationId', {
                  onChange: () => {
                    form.setValue('gymId', '');
                  },
                })}
              >
                <option value="">
                  {orgsQuery.isLoading ? 'Loading organizations...' : 'Select organization'}
                </option>
                {(orgsQuery.data?.items ?? []).map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.slug})
                  </option>
                ))}
              </Select>
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-gymId`}
            label="Gym (optional)"
            error={form.formState.errors.gymId?.message}
          >
            {(a11y) => (
              <Select {...a11y} disabled={!watchedOrgId} {...form.register('gymId')}>
                <option value="">
                  {!watchedOrgId
                    ? 'Select an organization first'
                    : gymsQuery.isLoading
                      ? 'Loading gyms...'
                      : 'Organization-wide (no specific gym)'}
                </option>
                {(gymsQuery.data?.items ?? []).map((gym) => (
                  <option key={gym.id} value={gym.id}>
                    {gym.name} ({gym.slug})
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <FormField
            id={`${idPrefix}-billingPeriodStart`}
            label="Period start"
            required
            error={form.formState.errors.billingPeriodStart?.message}
          >
            {(a11y) => <Input {...a11y} type="date" {...form.register('billingPeriodStart')} />}
          </FormField>

          <FormField
            id={`${idPrefix}-billingPeriodEnd`}
            label="Period end"
            required
            error={form.formState.errors.billingPeriodEnd?.message}
          >
            {(a11y) => <Input {...a11y} type="date" {...form.register('billingPeriodEnd')} />}
          </FormField>

          <FormField
            id={`${idPrefix}-dueDate`}
            label="Due date"
            required
            error={form.formState.errors.dueDate?.message}
          >
            {(a11y) => <Input {...a11y} type="date" {...form.register('dueDate')} />}
          </FormField>

          <FormField
            id={`${idPrefix}-currency`}
            label="Currency"
            required
            error={form.formState.errors.currency?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('currency')}>
                {CURRENCY_OPTIONS.map((curr) => (
                  <option key={curr} value={curr}>
                    {curr}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            id={`${idPrefix}-baseSubscription`}
            label="Base subscription"
            required
            error={form.formState.errors.baseSubscription?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step={0.01}
                placeholder="0.00"
                {...form.register('baseSubscription')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-neonUsageCost`}
            label="Neon usage cost"
            error={form.formState.errors.neonUsageCost?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step={0.01}
                {...form.register('neonUsageCost')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-sanityUsageCost`}
            label="Sanity usage cost"
            error={form.formState.errors.sanityUsageCost?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step={0.01}
                {...form.register('sanityUsageCost')}
              />
            )}
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-maintenanceCost`}
            label="Maintenance cost"
            error={form.formState.errors.maintenanceCost?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                step={0.01}
                {...form.register('maintenanceCost')}
              />
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-markupRate`}
            label="Markup rate (0 to 1)"
            hint="For example, enter 0.15 for 15% usage markup."
            error={form.formState.errors.markupRate?.message}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="number"
                min={0}
                max={1}
                step={0.0001}
                {...form.register('markupRate')}
              />
            )}
          </FormField>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <div>
            <label htmlFor={`${idPrefix}-isGst`} className="text-sm font-medium text-slate-900">
              Apply GST
            </label>
            <p className="text-xs text-slate-500">
              Compute CGST + SGST (same state) or IGST (inter-state).
            </p>
          </div>
          <input
            id={`${idPrefix}-isGst`}
            type="checkbox"
            className="h-4 w-4 rounded border-slate-300 text-teal-700"
            {...form.register('isGst')}
          />
        </div>

        {watchedIsGst ? (
          <div className="grid gap-3 rounded-lg border border-slate-200 p-3.5 sm:grid-cols-2">
            <FormField
              id={`${idPrefix}-gstRate`}
              label="GST rate (%)"
              required
              error={form.formState.errors.gstRate?.message}
            >
              {(a11y) => (
                <Input {...a11y} type="number" min={0} max={100} step={0.01} {...form.register('gstRate')} />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-supplierGstin`}
              label="Supplier GSTIN"
              required
              error={form.formState.errors.supplierGstin?.message}
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  maxLength={15}
                  placeholder="29PLATF1234G1Z9"
                  {...form.register('supplierGstin')}
                />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-placeOfSupply`}
              label="Place of supply"
              hint="2-digit customer state code (defaults to supplier state)"
              error={form.formState.errors.placeOfSupply?.message}
            >
              {(a11y) => (
                <Input {...a11y} maxLength={2} placeholder="29" {...form.register('placeOfSupply')} />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-customerGstin`}
              label="Customer GSTIN (optional)"
              error={form.formState.errors.customerGstin?.message}
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  maxLength={15}
                  placeholder="29ABCDE1234F1Z5"
                  {...form.register('customerGstin')}
                />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-sacCode`}
              label="SAC code"
              error={form.formState.errors.sacCode?.message}
            >
              {(a11y) => <Input {...a11y} placeholder="998314" {...form.register('sacCode')} />}
            </FormField>
          </div>
        ) : null}

        <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-teal-950">
          <p className="font-semibold uppercase tracking-wide text-teal-800">Estimated summary</p>
          <dl className="mt-2 space-y-1">
            <div className="flex justify-between">
              <dt>Usage + markup</dt>
              <dd>{formatMoney(breakdownPreview.usageBase + breakdownPreview.usageMarkup, watchedCurrency)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Taxable subtotal</dt>
              <dd>{formatMoney(breakdownPreview.subtotal, watchedCurrency)}</dd>
            </div>
            {watchedIsGst ? (
              breakdownPreview.gst.isSameState ? (
                <>
                  <div className="flex justify-between">
                    <dt>CGST ({round2(breakdownPreview.gst.gstRate / 2)}%)</dt>
                    <dd>{formatMoney(breakdownPreview.gst.cgst, watchedCurrency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>SGST ({round2(breakdownPreview.gst.gstRate / 2)}%)</dt>
                    <dd>{formatMoney(breakdownPreview.gst.sgst, watchedCurrency)}</dd>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <dt>IGST ({breakdownPreview.gst.gstRate}%)</dt>
                  <dd>{formatMoney(breakdownPreview.gst.igst, watchedCurrency)}</dd>
                </div>
              )
            ) : null}
            <div className="flex justify-between border-t border-teal-200 pt-1 text-sm font-semibold">
              <dt>Estimated total</dt>
              <dd>{formatMoney(breakdownPreview.gst.totalAmount, watchedCurrency)}</dd>
            </div>
          </dl>
        </div>

        <FormField
          id={`${idPrefix}-notes`}
          label="Notes"
          error={form.formState.errors.notes?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              placeholder="Optional SaaS billing cycle notes..."
              {...form.register('notes')}
            />
          )}
        </FormField>
      </div>
    </FormDialog>
  );
}
