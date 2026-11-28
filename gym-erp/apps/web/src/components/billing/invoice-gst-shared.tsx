'use client';

import React from 'react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { formatMoney } from '@/lib/format';

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const STATE_CODE_PATTERN = /^[0-9]{2}$/;

export const PAYMENT_METHOD_OPTIONS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
] as const;

export interface InvoiceAmountsFormValues {
  subtotal: string;
  discountAmount: string;
  dueDate: string;
  notes: string;
  isGst: boolean;
  gstRate: string;
  supplierGstin: string;
  supplierStateCode: string;
  placeOfSupply: string;
  customerGstin: string;
  sacCode: string;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function validateMoneyString(
  raw: string,
  options: { allowZero: boolean; requiredMessage: string; positiveMessage: string },
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return options.requiredMessage;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return 'Enter a valid number.';
  if (options.allowZero ? num < 0 : num <= 0) return options.positiveMessage;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return 'Use at most 2 decimal places.';
  return null;
}

export interface GstPreviewResult {
  taxableAmount: number;
  isSameState: boolean;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  taxAmount: number;
  totalAmount: number;
}

/**
 * UI-only live GST estimate shown while filling/editing an invoice.
 * The API recalculates and persists authoritative totals upon submit.
 */
export function computeGstPreview(input: {
  subtotal: string;
  discountAmount: string;
  isGst: boolean;
  gstRate: string;
  supplierStateCode: string;
  placeOfSupply: string;
  supplierGstin?: string;
  customerGstin?: string;
}): GstPreviewResult {
  const sub = Number(input.subtotal);
  const disc = Number(input.discountAmount || '0');
  const safeSub = Number.isFinite(sub) && sub > 0 ? round2(sub) : 0;
  const safeDisc = Number.isFinite(disc) && disc > 0 ? round2(disc) : 0;
  const taxableAmount = Math.max(0, round2(safeSub - safeDisc));

  if (!input.isGst) {
    return {
      taxableAmount,
      isSameState: true,
      gstRate: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      taxAmount: 0,
      totalAmount: taxableAmount,
    };
  }

  const rateNum = Number(input.gstRate || '0');
  const gstRate = Number.isFinite(rateNum) && rateNum >= 0 ? Math.min(100, round2(rateNum)) : 0;
  const supplierState =
    input.supplierStateCode.trim() ||
    (input.supplierGstin?.trim().slice(0, 2) ?? '');
  const customerState =
    input.placeOfSupply.trim() ||
    (input.customerGstin?.trim().slice(0, 2) ?? '') ||
    supplierState;

  const isSameState = !supplierState || !customerState || supplierState === customerState;
  if (isSameState) {
    const half = round2((taxableAmount * gstRate) / 200);
    const taxAmount = round2(half + half);
    return {
      taxableAmount,
      isSameState: true,
      gstRate,
      cgst: half,
      sgst: half,
      igst: 0,
      taxAmount,
      totalAmount: round2(taxableAmount + taxAmount),
    };
  }

  const igst = round2((taxableAmount * gstRate) / 100);
  return {
    taxableAmount,
    isSameState: false,
    gstRate,
    cgst: 0,
    sgst: 0,
    igst,
    taxAmount: igst,
    totalAmount: round2(taxableAmount + igst),
  };
}

export function validateGstAndAmountFields(
  values: InvoiceAmountsFormValues,
  options: { requireSupplierGstin: boolean },
): Array<{ path: keyof InvoiceAmountsFormValues; message: string }> {
  const issues: Array<{ path: keyof InvoiceAmountsFormValues; message: string }> = [];

  const subErr = validateMoneyString(values.subtotal, {
    allowZero: false,
    requiredMessage: 'Amount is required.',
    positiveMessage: 'Amount must be greater than zero.',
  });
  if (subErr) issues.push({ path: 'subtotal', message: subErr });

  const discTrimmed = values.discountAmount.trim();
  if (discTrimmed) {
    const discErr = validateMoneyString(discTrimmed, {
      allowZero: true,
      requiredMessage: '',
      positiveMessage: 'Discount cannot be negative.',
    });
    if (discErr) {
      issues.push({ path: 'discountAmount', message: discErr });
    } else if (!subErr && Number(discTrimmed) > Number(values.subtotal)) {
      issues.push({ path: 'discountAmount', message: 'Discount cannot exceed subtotal.' });
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.dueDate.trim())) {
    issues.push({ path: 'dueDate', message: 'Enter a valid due date.' });
  }

  if (values.isGst) {
    const rateTrimmed = values.gstRate.trim();
    const rateNum = Number(rateTrimmed);
    if (!rateTrimmed || !Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
      issues.push({ path: 'gstRate', message: 'GST rate must be between 0 and 100.' });
    }

    const supGstin = values.supplierGstin.trim();
    if (supGstin) {
      if (!GSTIN_PATTERN.test(supGstin)) {
        issues.push({
          path: 'supplierGstin',
          message: 'Supplier GSTIN must be 15 valid uppercase characters (e.g. 29ABCDE1234F1Z5).',
        });
      }
    } else if (options.requireSupplierGstin) {
      issues.push({
        path: 'supplierGstin',
        message: 'Enter a 15-character supplier GSTIN for this GST invoice.',
      });
    }

    const supState = values.supplierStateCode.trim();
    if (supState && !STATE_CODE_PATTERN.test(supState)) {
      issues.push({
        path: 'supplierStateCode',
        message: 'Supplier state code must be a 2-digit number (e.g. 29).',
      });
    }

    const pos = values.placeOfSupply.trim();
    if (!pos) {
      issues.push({
        path: 'placeOfSupply',
        message: 'Place of supply state code is required for GST invoices.',
      });
    } else if (!STATE_CODE_PATTERN.test(pos)) {
      issues.push({
        path: 'placeOfSupply',
        message: 'Place of supply must be a 2-digit state code (e.g. 29).',
      });
    }

    const custGstin = values.customerGstin.trim();
    if (custGstin && !GSTIN_PATTERN.test(custGstin)) {
      issues.push({
        path: 'customerGstin',
        message: 'Customer GSTIN must be 15 valid uppercase characters (e.g. 27XYZAB5678C1Z2).',
      });
    }
  }

  return issues;
}

export interface InvoiceGstFieldsProps<TValues extends InvoiceAmountsFormValues> {
  idPrefix: string;
  register: UseFormRegister<TValues>;
  errors: FieldErrors<TValues>;
  isGst: boolean;
  hasGymGstin: boolean;
  preview: GstPreviewResult;
  currency: string;
}

export function InvoiceGstFields<TValues extends InvoiceAmountsFormValues>({
  idPrefix,
  register,
  errors,
  isGst,
  hasGymGstin,
  preview,
  currency,
}: InvoiceGstFieldsProps<TValues>) {
  // Narrow type helpers without resorting to any; TValues extends InvoiceAmountsFormValues
  const reg = register as unknown as UseFormRegister<InvoiceAmountsFormValues>;
  const err = errors as unknown as FieldErrors<InvoiceAmountsFormValues>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
        <div>
          <label htmlFor={`${idPrefix}-isGst`} className="text-sm font-medium text-slate-900">
            GST invoice
          </label>
          <p className="text-xs text-slate-500">
            Include CGST + SGST (same state) or IGST (inter-state).
          </p>
        </div>
        <input
          id={`${idPrefix}-isGst`}
          type="checkbox"
          className="h-4 w-4 rounded border-slate-300 text-teal-700"
          {...reg('isGst')}
        />
      </div>

      {isGst ? (
        <div className="space-y-3 rounded-lg border border-slate-200 p-3.5">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField
              id={`${idPrefix}-gstRate`}
              label="GST rate (%)"
              required
              error={err.gstRate?.message}
            >
              {(a11y) => (
                <Input {...a11y} type="number" min={0} max={100} step={0.01} {...reg('gstRate')} />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-supplierStateCode`}
              label="Supplier state code"
              hint="2-digit state code"
              error={err.supplierStateCode?.message}
            >
              {(a11y) => (
                <Input {...a11y} maxLength={2} placeholder="29" {...reg('supplierStateCode')} />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-placeOfSupply`}
              label="Place of supply"
              required
              hint="Customer state code"
              error={err.placeOfSupply?.message}
            >
              {(a11y) => (
                <Input {...a11y} maxLength={2} placeholder="29" {...reg('placeOfSupply')} />
              )}
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField
              id={`${idPrefix}-customerGstin`}
              label="Customer GSTIN (optional)"
              error={err.customerGstin?.message}
            >
              {(a11y) => (
                <Input {...a11y} maxLength={15} placeholder="27XYZAB5678C1Z2" {...reg('customerGstin')} />
              )}
            </FormField>

            <FormField
              id={`${idPrefix}-sacCode`}
              label="SAC code"
              error={err.sacCode?.message}
            >
              {(a11y) => <Input {...a11y} placeholder="999722" {...reg('sacCode')} />}
            </FormField>
          </div>

          {!hasGymGstin ? (
            <FormField
              id={`${idPrefix}-supplierGstin`}
              label="Supplier GSTIN"
              required
              hint="Required when GSTIN is not yet saved in gym settings."
              error={err.supplierGstin?.message}
            >
              {(a11y) => (
                <Input {...a11y} maxLength={15} placeholder="29ABCDE1234F1Z5" {...reg('supplierGstin')} />
              )}
            </FormField>
          ) : null}

          <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-950">
            <p className="font-semibold uppercase tracking-wide text-teal-800">Estimated tax preview</p>
            <dl className="mt-2 space-y-1">
              <div className="flex justify-between">
                <dt>Taxable amount</dt>
                <dd>{formatMoney(preview.taxableAmount, currency)}</dd>
              </div>
              {preview.isSameState ? (
                <>
                  <div className="flex justify-between">
                    <dt>CGST ({round2(preview.gstRate / 2)}%)</dt>
                    <dd>{formatMoney(preview.cgst, currency)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>SGST ({round2(preview.gstRate / 2)}%)</dt>
                    <dd>{formatMoney(preview.sgst, currency)}</dd>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <dt>IGST ({preview.gstRate}%)</dt>
                  <dd>{formatMoney(preview.igst, currency)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-teal-200 pt-1 text-sm font-semibold">
                <dt>Estimated total</dt>
                <dd>{formatMoney(preview.totalAmount, currency)}</dd>
              </div>
            </dl>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
          <div className="flex items-center justify-between font-medium">
            <span>Estimated total (Non-GST)</span>
            <span className="text-sm font-semibold text-slate-900">
              {formatMoney(preview.totalAmount, currency)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

