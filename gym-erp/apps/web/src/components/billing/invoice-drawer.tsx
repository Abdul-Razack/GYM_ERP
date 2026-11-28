'use client';

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import {
  AlertCircle,
  Ban,
  ClockAlert,
  CreditCard,
  Pencil,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ErrorState } from '@/components/shared/error-state';
import { applyApiFormErrors } from '@/components/shared/form-dialog';
import { Button } from '@/components/ui/button';
import { FieldError, FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/error-messages';
import { typedApiRequest, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canCreateInvoiceOrPayment, canManageInvoices } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatPaymentMethodLabel,
  fromIstDateTimeLocalInput,
  toDateInputValue,
  toIstDateTimeLocalInput,
} from '@/lib/format';
import {
  computeGstPreview,
  InvoiceGstFields,
  PAYMENT_METHOD_OPTIONS,
  round2,
  validateGstAndAmountFields,
  validateMoneyString,
} from './invoice-gst-shared';
import { InvoicePrintView } from './invoice-print-view';

type MemberInvoiceRecord = ApiSchemas['MemberInvoiceViewDto'];
type MemberPaymentRecord = ApiSchemas['MemberPaymentViewDto'];
type MemberPaymentWithInvoice = ApiSchemas['MemberPaymentWithInvoiceViewDto'];
type UpdateMemberInvoiceDto = ApiSchemas['UpdateMemberInvoiceDto'];
type CreateMemberPaymentDto = ApiSchemas['CreateMemberPaymentDto'];

const BILLING_INVALIDATE_KEYS = [
  ['/api/v1/member-invoices'],
  ['/api/v1/member-invoices/{invoiceId}'],
  ['/api/v1/member-invoices/summary'],
  ['/api/v1/member-payments'],
  ['/api/v1/members/{memberId}'],
] as const;

function buildEditInvoiceSchema(hasGymGstin: boolean) {
  return z
    .object({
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

type EditInvoiceValues = z.infer<ReturnType<typeof buildEditInvoiceSchema>>;

const KNOWN_EDIT_FIELDS: readonly Path<EditInvoiceValues>[] = [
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

function buildPaymentSchema(balanceDue: number, currency: string) {
  return z
    .object({
      amount: z.string(),
      gateway: z.string().trim().min(1, 'Please choose a payment method.'),
      gatewayRef: z.string(),
      paidAt: z.string(),
    })
    .superRefine((values, ctx) => {
      const err = validateMoneyString(values.amount, {
        allowZero: false,
        requiredMessage: 'Payment amount is required.',
        positiveMessage: 'Payment amount must be greater than zero.',
      });
      if (err) {
        ctx.addIssue({ code: 'custom', path: ['amount'], message: err });
        return;
      }
      const num = Number(values.amount);
      if (num > balanceDue) {
        ctx.addIssue({
          code: 'custom',
          path: ['amount'],
          message: `Payment amount cannot exceed the remaining balance (${formatMoney(balanceDue, currency)}).`,
        });
      }
    });
}

type PaymentFormValues = z.infer<ReturnType<typeof buildPaymentSchema>>;

const KNOWN_PAYMENT_FIELDS: readonly Path<PaymentFormValues>[] = [
  'amount',
  'gateway',
  'gatewayRef',
  'paidAt',
];

export interface InvoiceDrawerProps {
  open: boolean;
  invoiceId: string | null;
  initialAction?: 'payment' | null;
  onOpenChange: (open: boolean) => void;
}

export function InvoiceDrawer({
  open,
  invoiceId,
  initialAction = null,
  onOpenChange,
}: InvoiceDrawerProps) {
  const { activeGym } = useActiveGym();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const idPrefix = useId();
  const pressedOutsideRef = useRef(false);

  const canRecordPayment = canCreateInvoiceOrPayment(activeGym?.role);
  const canManage = canManageInvoices(activeGym?.role);

  const [activePanel, setActivePanel] = useState<'none' | 'payment' | 'edit'>('none');
  const [actionError, setActionError] = useState<string | null>(null);

  const [overdueConfirmOpen, setOverdueConfirmOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [refundTarget, setRefundTarget] = useState<MemberPaymentRecord | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const detailQuery = useOne('/api/v1/member-invoices/{invoiceId}', {
    params: { invoiceId: invoiceId ?? '' },
    enabled: open && Boolean(invoiceId),
  });

  const gymQuery = useOne('/api/v1/gyms/{gymId}', {
    params: { gymId: activeGym?.gymId ?? '' },
    enabled: open && Boolean(activeGym?.gymId),
  });

  const invoice = detailQuery.data ?? null;
  const gym = gymQuery.data ?? null;

  const hasGymGstin = Boolean(gym?.gstin || invoice?.supplierGstin);
  const editSchema = useMemo(() => buildEditInvoiceSchema(hasGymGstin), [hasGymGstin]);
  const balanceNumber = invoice ? Number(invoice.balanceDue) : 0;
  const paymentSchema = useMemo(
    () => buildPaymentSchema(balanceNumber, invoice?.currency ?? 'INR'),
    [balanceNumber, invoice?.currency],
  );

  const paymentForm = useForm<PaymentFormValues>({
    resolver: zodResolver(paymentSchema),
    mode: 'onChange',
    reValidateMode: 'onChange',
    defaultValues: {
      amount: '',
      gateway: 'CASH',
      gatewayRef: '',
      paidAt: toIstDateTimeLocalInput(),
    },
  });

  const editForm = useForm<EditInvoiceValues>({
    resolver: zodResolver(editSchema),
    mode: 'onChange',
    reValidateMode: 'onChange',
    defaultValues: {
      subtotal: '',
      discountAmount: '0',
      dueDate: '',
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

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');

    if (open) {
      setActionError(null);
      setOverdueConfirmOpen(false);
      setCancelConfirmOpen(false);
      setCancelReason('');
      setRefundTarget(null);
      setActivePanel(initialAction === 'payment' ? 'payment' : 'none');
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [initialAction, invoiceId, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onOpenChange(false);
    };

    const handleCancel = (event: Event) => {
      event.preventDefault();
      dialog.close();
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
    };
  }, [onOpenChange]);

  const invoiceIdValue = invoice?.id ?? null;
  const invoiceBalanceDue = invoice?.balanceDue ?? '';
  const invoiceUpdatedAt = invoice?.updatedAt ?? '';
  const { reset: resetPayment } = paymentForm;
  const { reset: resetEdit } = editForm;

  // Seed payment form whenever payment panel opens or invoice balance changes
  useLayoutEffect(() => {
    if (!open || !invoiceIdValue || activePanel !== 'payment') return;
    resetPayment({
      amount: Number(invoiceBalanceDue) > 0 ? invoiceBalanceDue : '',
      gateway: 'CASH',
      gatewayRef: '',
      paidAt: toIstDateTimeLocalInput(),
    });
  }, [activePanel, invoiceBalanceDue, invoiceIdValue, open, resetPayment]);

  // Seed edit form when edit panel opens or invoice version changes
  useLayoutEffect(() => {
    if (!open || !invoiceIdValue || !invoice || activePanel !== 'edit') return;
    const fallbackState =
      gym?.gstStateCode ?? (invoice.supplierGstin ? invoice.supplierGstin.slice(0, 2) : '');
    resetEdit({
      subtotal: invoice.subtotal,
      discountAmount: invoice.discountAmount,
      dueDate: toDateInputValue(invoice.dueDate),
      notes: invoice.notes ?? '',
      isGst: invoice.isGst,
      gstRate: invoice.isGst
        ? String(Number(invoice.gstRate))
        : gym?.defaultGstRate && Number(gym.defaultGstRate) > 0
          ? String(Number(gym.defaultGstRate))
          : '18',
      supplierGstin: invoice.supplierGstin ?? gym?.gstin ?? '',
      supplierStateCode: fallbackState,
      placeOfSupply: invoice.placeOfSupply ?? fallbackState,
      customerGstin: invoice.customerGstin ?? '',
      sacCode: invoice.sacCode ?? gym?.defaultSacCode ?? '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePanel, gym?.id, invoiceIdValue, invoiceUpdatedAt, open, resetEdit]);

  const recordPaymentMutation = useMutate<CreateMemberPaymentDto, MemberPaymentWithInvoice>({
    mutationFn: (body) =>
      typedApiRequest('/api/v1/member-payments', {
        method: 'post',
        body,
      }),
    invalidateKeys: BILLING_INVALIDATE_KEYS,
    successMessage: 'Payment recorded.',
    silentErrorToast: true,
    onSuccess: () => {
      setActionError(null);
      setActivePanel((prev) => (prev === 'payment' ? 'none' : prev));
    },
    onError: (err) => {
      const msg = applyApiFormErrors(err, paymentForm.setError, KNOWN_PAYMENT_FIELDS);
      setActionError(msg);
    },
  });

  const editInvoiceMutation = useMutate<UpdateMemberInvoiceDto, MemberInvoiceRecord>({
    mutationFn: (body) =>
      typedApiRequest('/api/v1/member-invoices/{invoiceId}', {
        method: 'patch',
        params: { invoiceId: invoiceId ?? '' },
        body,
      }),
    invalidateKeys: BILLING_INVALIDATE_KEYS,
    successMessage: 'Invoice updated.',
    silentErrorToast: true,
    onSuccess: () => {
      setActionError(null);
      setActivePanel((prev) => (prev === 'edit' ? 'none' : prev));
    },
    onError: (err) => {
      const msg = applyApiFormErrors(err, editForm.setError, KNOWN_EDIT_FIELDS);
      setActionError(msg);
    },
  });

  const markOverdueMutation = useMutate<string, MemberInvoiceRecord>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/member-invoices/{invoiceId}/mark-overdue', {
        method: 'post',
        params: { invoiceId: id },
      }),
    invalidateKeys: BILLING_INVALIDATE_KEYS,
    successMessage: 'Invoice marked as overdue.',
    onSuccess: () => {
      setActionError(null);
    },
    onError: (err) => {
      setActionError(err.message);
    },
  });

  const cancelInvoiceMutation = useMutate<{ id: string; reason: string | null }, MemberInvoiceRecord>({
    mutationFn: ({ id, reason }) =>
      typedApiRequest('/api/v1/member-invoices/{invoiceId}/cancel', {
        method: 'post',
        params: { invoiceId: id },
        body: { reason },
      }),
    invalidateKeys: BILLING_INVALIDATE_KEYS,
    successMessage: 'Invoice cancelled.',
    onSuccess: () => {
      setActionError(null);
      setActivePanel('none');
    },
    onError: (err) => {
      setActionError(err.message);
    },
  });

  const refundMutation = useMutate<
    { paymentId: string; refundAmount: number; reason: string | null },
    MemberPaymentWithInvoice
  >({
    mutationFn: ({ paymentId, refundAmount: amt, reason }) =>
      typedApiRequest('/api/v1/member-payments/{paymentId}/refund', {
        method: 'post',
        params: { paymentId },
        body: { refundAmount: amt, reason },
      }),
    invalidateKeys: BILLING_INVALIDATE_KEYS,
    successMessage: 'Refund recorded.',
    onSuccess: () => {
      setActionError(null);
      setRefundTarget(null);
    },
    onError: (err) => {
      setActionError(err.message);
    },
  });

  const resolvePendingPaymentMutation = useMutate<
    { paymentId: string; status: 'SUCCESS' | 'FAILED' },
    MemberPaymentWithInvoice
  >({
    mutationFn: ({ paymentId, status }) =>
      typedApiRequest('/api/v1/member-payments/{paymentId}', {
        method: 'patch',
        params: { paymentId },
        body: {
          status,
          paidAt: status === 'SUCCESS' ? new Date().toISOString() : null,
        },
      }),
    invalidateKeys: BILLING_INVALIDATE_KEYS,
    successMessage: (_, input) =>
      input.status === 'SUCCESS' ? 'Payment marked as paid.' : 'Payment marked as failed.',
    onError: (err) => {
      setActionError(err.message);
    },
  });

  const handlePaymentSubmit = async (values: PaymentFormValues) => {
    if (!invoice) return;
    setActionError(null);
    const paidAtIso = fromIstDateTimeLocalInput(values.paidAt) ?? new Date().toISOString();
    await recordPaymentMutation
      .mutateAsync({
        memberInvoiceId: invoice.id,
        amount: Number(values.amount),
        gateway: values.gateway,
        gatewayRef: values.gatewayRef.trim() ? values.gatewayRef.trim() : null,
        status: 'SUCCESS',
        paidAt: paidAtIso,
      })
      .catch((err) => {
        if (err instanceof ApiError) setActionError(err.message);
      });
  };

  const handleEditSubmit = async (values: EditInvoiceValues) => {
    if (!invoice) return;
    setActionError(null);
    await editInvoiceMutation
      .mutateAsync({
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
      })
      .catch((err) => {
        if (err instanceof ApiError) setActionError(err.message);
      });
  };

  const editSubtotal = editForm.watch('subtotal');
  const editDiscount = editForm.watch('discountAmount');
  const editIsGst = editForm.watch('isGst');
  const editGstRate = editForm.watch('gstRate');
  const editSupplierGstin = editForm.watch('supplierGstin');
  const editSupplierState = editForm.watch('supplierStateCode');
  const editPlaceOfSupply = editForm.watch('placeOfSupply');
  const editCustomerGstin = editForm.watch('customerGstin');

  const editPreview = useMemo(
    () =>
      computeGstPreview({
        subtotal: editSubtotal,
        discountAmount: editDiscount,
        isGst: editIsGst,
        gstRate: editGstRate,
        supplierStateCode: editSupplierState,
        placeOfSupply: editPlaceOfSupply,
        supplierGstin: editSupplierGstin || gym?.gstin || '',
        customerGstin: editCustomerGstin,
      }),
    [
      editCustomerGstin,
      editDiscount,
      editGstRate,
      editIsGst,
      editPlaceOfSupply,
      editSubtotal,
      editSupplierGstin,
      editSupplierState,
      gym?.gstin,
    ],
  );

  const canPay =
    Boolean(invoice) &&
    canRecordPayment &&
    invoice?.status !== 'CANCELLED' &&
    invoice?.status !== 'PAID';

  const canEdit =
    Boolean(invoice) &&
    canManage &&
    invoice?.status !== 'CANCELLED' &&
    invoice?.status !== 'PAID';

  const canMarkOverdue =
    Boolean(invoice) && canManage && invoice?.status === 'PENDING';

  const canCancel =
    Boolean(invoice) &&
    canManage &&
    invoice?.status !== 'CANCELLED' &&
    invoice?.status !== 'PAID';

  const refundMax = refundTarget
    ? round2(Math.max(0, Number(refundTarget.amount) - Number(refundTarget.refundedAmount)))
    : 0;
  const refundValidationError = useMemo(() => {
    if (!refundTarget) return undefined;
    const err = validateMoneyString(refundAmount, {
      allowZero: false,
      requiredMessage: 'Enter refund amount.',
      positiveMessage: 'Refund amount must be greater than zero.',
    });
    if (err) return err;
    if (Number(refundAmount) > refundMax) {
      return `Refund cannot exceed ${formatMoney(refundMax, invoice?.currency ?? 'INR')}.`;
    }
    return undefined;
  }, [invoice?.currency, refundAmount, refundMax, refundTarget]);

  const payments = invoice?.payments ?? [];
  const taxableAmount = invoice
    ? Math.max(0, round2(Number(invoice.subtotal) - Number(invoice.discountAmount)))
    : 0;

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onPointerDown={(event) => {
          pressedOutsideRef.current = event.target === dialogRef.current;
        }}
        onPointerUp={(event) => {
          if (pressedOutsideRef.current && event.target === dialogRef.current) {
            onOpenChange(false);
          }
          pressedOutsideRef.current = false;
        }}
        className="side-sheet shadow-2xl"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 id={titleId} className="text-lg font-semibold text-slate-900">
                  {invoice ? invoice.invoiceNumber : 'Invoice details'}
                </h1>
                {invoice ? <StatusBadge kind="invoice" status={invoice.status} /> : null}
              </div>
              {invoice ? (
                <p className="text-sm text-slate-600">
                  <Link
                    href={`/dashboard/members/${invoice.memberId}`}
                    className="font-medium text-teal-800 hover:underline"
                  >
                    {invoice.memberFirstName} {invoice.memberLastName}
                  </Link>{' '}
                  • {invoice.memberCode}
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-1">
              {invoice ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.print()}
                  aria-label="Print or save invoice as PDF"
                >
                  <Printer aria-hidden="true" className="h-3.5 w-3.5" />
                  Print / Save as PDF
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close panel"
                onClick={() => onOpenChange(false)}
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {detailQuery.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : detailQuery.error || !invoice ? (
              <ErrorState
                message={detailQuery.error?.message ?? 'Invoice details could not be loaded.'}
                onRetry={() => void detailQuery.refetch()}
              />
            ) : (
              <>
                {actionError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                  >
                    <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                    <span>{actionError}</span>
                  </div>
                ) : null}

                {/* Dates & metadata */}
                <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Issued on</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {formatDate(invoice.issuedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Due date</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {formatDate(invoice.dueDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500">Plan</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {invoice.planName ?? 'Standalone'}
                    </dd>
                  </div>
                  {invoice.paidAt ? (
                    <div>
                      <dt className="text-xs font-medium text-slate-500">Paid on</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {formatDateTime(invoice.paidAt)}
                      </dd>
                    </div>
                  ) : null}
                  {invoice.notes ? (
                    <div className="col-span-2 sm:col-span-3">
                      <dt className="text-xs font-medium text-slate-500">Notes</dt>
                      <dd className="mt-0.5 text-slate-800">{invoice.notes}</dd>
                    </div>
                  ) : null}
                </dl>

                {/* Amount breakdown */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Amount breakdown
                  </h2>
                  <dl className="mt-3 space-y-2">
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Subtotal</dt>
                      <dd className="font-medium text-slate-900">
                        {formatMoney(invoice.subtotal, invoice.currency)}
                      </dd>
                    </div>
                    {Number(invoice.discountAmount) > 0 ? (
                      <div className="flex justify-between">
                        <dt className="text-slate-600">Discount</dt>
                        <dd className="font-medium text-slate-900">
                          -{formatMoney(invoice.discountAmount, invoice.currency)}
                        </dd>
                      </div>
                    ) : null}
                    {invoice.isGst ? (
                      <>
                        <div className="flex justify-between">
                          <dt className="text-slate-600">Taxable amount</dt>
                          <dd className="font-medium text-slate-900">
                            {formatMoney(taxableAmount, invoice.currency)}
                          </dd>
                        </div>
                        {Number(invoice.igstAmount) > 0 ? (
                          <div className="flex justify-between">
                            <dt className="text-slate-600">
                              IGST ({round2(Number(invoice.gstRate))}%)
                            </dt>
                            <dd className="font-medium text-slate-900">
                              {formatMoney(invoice.igstAmount, invoice.currency)}
                            </dd>
                          </div>
                        ) : (
                          <>
                            <div className="flex justify-between">
                              <dt className="text-slate-600">
                                CGST ({round2(Number(invoice.gstRate) / 2)}%)
                              </dt>
                              <dd className="font-medium text-slate-900">
                                {formatMoney(invoice.cgstAmount, invoice.currency)}
                              </dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-slate-600">
                                SGST ({round2(Number(invoice.gstRate) / 2)}%)
                              </dt>
                              <dd className="font-medium text-slate-900">
                                {formatMoney(invoice.sgstAmount, invoice.currency)}
                              </dd>
                            </div>
                          </>
                        )}
                        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
                          {invoice.supplierGstin ? (
                            <span>Supplier GSTIN: {invoice.supplierGstin}</span>
                          ) : null}
                          {invoice.placeOfSupply ? (
                            <span>Place of supply: {invoice.placeOfSupply}</span>
                          ) : null}
                          {invoice.customerGstin ? (
                            <span>Customer GSTIN: {invoice.customerGstin}</span>
                          ) : null}
                          {invoice.sacCode ? <span>SAC: {invoice.sacCode}</span> : null}
                        </div>
                      </>
                    ) : null}
                    <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                      <dt>Total</dt>
                      <dd>{formatMoney(invoice.totalAmount, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between text-emerald-800">
                      <dt>Paid</dt>
                      <dd className="font-medium">
                        {formatMoney(invoice.amountPaid, invoice.currency)}
                      </dd>
                    </div>
                    <div className="flex justify-between text-base font-bold text-slate-900">
                      <dt>Balance due</dt>
                      <dd>{formatMoney(invoice.balanceDue, invoice.currency)}</dd>
                    </div>
                  </dl>
                </div>

                {/* Action buttons */}
                {(canPay || canEdit || canMarkOverdue || canCancel) ? (
                  <div className="flex flex-wrap gap-2">
                    {canPay ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          setActionError(null);
                          setActivePanel((prev) => (prev === 'payment' ? 'none' : 'payment'));
                        }}
                      >
                        <CreditCard aria-hidden="true" className="h-3.5 w-3.5" />
                        Record payment
                      </Button>
                    ) : null}
                    {canEdit ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setActionError(null);
                          setActivePanel((prev) => (prev === 'edit' ? 'none' : 'edit'));
                        }}
                      >
                        <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                        Edit invoice
                      </Button>
                    ) : null}
                    {canMarkOverdue ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setActionError(null);
                          setOverdueConfirmOpen(true);
                        }}
                      >
                        <ClockAlert aria-hidden="true" className="h-3.5 w-3.5" />
                        Mark overdue
                      </Button>
                    ) : null}
                    {canCancel ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setActionError(null);
                          setCancelReason('');
                          setCancelConfirmOpen(true);
                        }}
                      >
                        <Ban aria-hidden="true" className="h-3.5 w-3.5" />
                        Cancel invoice
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {/* Inline Record payment form */}
                {activePanel === 'payment' && canPay ? (
                  <form
                    noValidate
                    onSubmit={paymentForm.handleSubmit(handlePaymentSubmit)}
                    className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">Record payment</h3>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setActivePanel('none')}
                      >
                        Close
                      </Button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField
                        id={`${idPrefix}-pay-amount`}
                        label="Amount"
                        required
                        hint={`Remaining balance: ${formatMoney(invoice.balanceDue, invoice.currency)}`}
                        error={paymentForm.formState.errors.amount?.message}
                      >
                        {(a11y) => (
                          <Input
                            {...a11y}
                            type="number"
                            min={0.01}
                            max={balanceNumber}
                            step={0.01}
                            {...paymentForm.register('amount')}
                          />
                        )}
                      </FormField>

                      <FormField
                        id={`${idPrefix}-pay-method`}
                        label="Method"
                        required
                        error={paymentForm.formState.errors.gateway?.message}
                      >
                        {(a11y) => (
                          <Select {...a11y} {...paymentForm.register('gateway')}>
                            {PAYMENT_METHOD_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </Select>
                        )}
                      </FormField>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField
                        id={`${idPrefix}-pay-ref`}
                        label="Reference number (optional)"
                        error={paymentForm.formState.errors.gatewayRef?.message}
                      >
                        {(a11y) => (
                          <Input
                            {...a11y}
                            placeholder="UPI / receipt / card ref"
                            {...paymentForm.register('gatewayRef')}
                          />
                        )}
                      </FormField>

                      <FormField
                        id={`${idPrefix}-pay-date`}
                        label="Paid date & time"
                        error={paymentForm.formState.errors.paidAt?.message}
                      >
                        {(a11y) => (
                          <Input
                            {...a11y}
                            type="datetime-local"
                            {...paymentForm.register('paidAt')}
                          />
                        )}
                      </FormField>
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setActivePanel('none')}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={recordPaymentMutation.isPending}
                      >
                        {recordPaymentMutation.isPending ? 'Saving...' : 'Save payment'}
                      </Button>
                    </div>
                  </form>
                ) : null}

                {/* Inline Edit invoice form */}
                {activePanel === 'edit' && canEdit ? (
                  <form
                    noValidate
                    onSubmit={editForm.handleSubmit(handleEditSubmit)}
                    className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">Edit invoice</h3>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setActivePanel('none')}
                      >
                        Close
                      </Button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <FormField
                        id={`${idPrefix}-edit-subtotal`}
                        label="Subtotal"
                        required
                        error={editForm.formState.errors.subtotal?.message}
                      >
                        {(a11y) => (
                          <Input
                            {...a11y}
                            type="number"
                            min={0}
                            step={0.01}
                            {...editForm.register('subtotal')}
                          />
                        )}
                      </FormField>

                      <FormField
                        id={`${idPrefix}-edit-discount`}
                        label="Discount"
                        error={editForm.formState.errors.discountAmount?.message}
                      >
                        {(a11y) => (
                          <Input
                            {...a11y}
                            type="number"
                            min={0}
                            step={0.01}
                            {...editForm.register('discountAmount')}
                          />
                        )}
                      </FormField>

                      <FormField
                        id={`${idPrefix}-edit-dueDate`}
                        label="Due date"
                        required
                        error={editForm.formState.errors.dueDate?.message}
                      >
                        {(a11y) => (
                          <Input {...a11y} type="date" {...editForm.register('dueDate')} />
                        )}
                      </FormField>
                    </div>

                    <InvoiceGstFields
                      idPrefix={`${idPrefix}-edit`}
                      register={editForm.register}
                      errors={editForm.formState.errors}
                      isGst={editIsGst}
                      hasGymGstin={hasGymGstin}
                      preview={editPreview}
                      currency={invoice.currency}
                    />

                    <FormField
                      id={`${idPrefix}-edit-notes`}
                      label="Notes"
                      error={editForm.formState.errors.notes?.message}
                    >
                      {(a11y) => <Textarea {...a11y} {...editForm.register('notes')} />}
                    </FormField>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setActivePanel('none')}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={editInvoiceMutation.isPending}>
                        {editInvoiceMutation.isPending ? 'Saving...' : 'Save invoice'}
                      </Button>
                    </div>
                  </form>
                ) : null}

                {/* Payment history */}
                <section aria-label="Payment history" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-900">Payment history</h2>
                    <span className="text-xs text-slate-500">
                      {payments.length} {payments.length === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>

                  {payments.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-center text-sm text-slate-600">
                      No payments recorded yet.
                    </div>
                  ) : (
                    <ul className="space-y-2.5">
                      {payments.map((payment) => {
                        const refundable = round2(
                          Math.max(0, Number(payment.amount) - Number(payment.refundedAmount)),
                        );
                        return (
                          <li
                            key={payment.id}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-slate-900">
                                    {formatMoney(payment.amount, invoice.currency)}
                                  </span>
                                  <span className="text-xs text-slate-600">
                                    via {formatPaymentMethodLabel(payment.gateway)}
                                  </span>
                                  <StatusBadge kind="payment" status={payment.status} />
                                </div>
                                <p className="text-xs text-slate-500">
                                  {formatDateTime(payment.paidAt ?? payment.createdAt)}
                                  {payment.gatewayRef ? ` • Ref: ${payment.gatewayRef}` : ''}
                                </p>
                                {Number(payment.refundedAmount) > 0 ? (
                                  <p className="text-xs font-medium text-amber-800">
                                    Refunded: {formatMoney(payment.refundedAmount, invoice.currency)}
                                  </p>
                                ) : null}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {canManage && payment.status === 'PENDING' ? (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      disabled={resolvePendingPaymentMutation.isPending}
                                      onClick={() =>
                                        void resolvePendingPaymentMutation
                                          .mutateAsync({ paymentId: payment.id, status: 'SUCCESS' })
                                          .catch(() => undefined)
                                      }
                                    >
                                      Mark paid
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={resolvePendingPaymentMutation.isPending}
                                      onClick={() =>
                                        void resolvePendingPaymentMutation
                                          .mutateAsync({ paymentId: payment.id, status: 'FAILED' })
                                          .catch(() => undefined)
                                      }
                                    >
                                      Mark failed
                                    </Button>
                                  </>
                                ) : null}

                                {canManage && payment.status === 'SUCCESS' && refundable > 0 ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setActionError(null);
                                      setRefundTarget(payment);
                                      setRefundAmount(refundable.toFixed(2));
                                      setRefundReason('');
                                    }}
                                  >
                                    <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                                    Refund
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </dialog>

      <InvoicePrintView invoice={invoice} gym={gym} active={open} />

      <ConfirmDialog
        open={overdueConfirmOpen}
        title="Mark invoice as overdue?"
        description="This updates the invoice status from Pending to Overdue."
        confirmLabel="Mark overdue"
        cancelLabel="Cancel"
        onConfirm={() => {
          setOverdueConfirmOpen(false);
          if (invoice) {
            void markOverdueMutation.mutateAsync(invoice.id).catch(() => undefined);
          }
        }}
        onCancel={() => setOverdueConfirmOpen(false)}
      />

      <ConfirmDialog
        open={cancelConfirmOpen}
        title="Cancel invoice?"
        description="Cancelled invoices cannot accept payments. Invoices with active payments must be refunded first."
        confirmLabel="Cancel invoice"
        cancelLabel="Keep invoice"
        destructive
        onConfirm={() => {
          setCancelConfirmOpen(false);
          if (invoice) {
            void cancelInvoiceMutation
              .mutateAsync({
                id: invoice.id,
                reason: cancelReason.trim() ? cancelReason.trim() : null,
              })
              .catch(() => undefined);
          }
        }}
        onCancel={() => setCancelConfirmOpen(false)}
      >
        <div className="space-y-1.5">
          <label
            htmlFor={`${idPrefix}-cancel-reason`}
            className="text-sm font-medium text-slate-800"
          >
            Reason (optional)
          </label>
          <Textarea
            id={`${idPrefix}-cancel-reason`}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason for cancelling this invoice..."
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(refundTarget)}
        title="Refund payment?"
        description={`Refund up to ${formatMoney(refundMax, invoice?.currency ?? 'INR')} back to the member.`}
        confirmLabel="Confirm refund"
        cancelLabel="Cancel"
        destructive
        confirmDisabled={Boolean(refundValidationError)}
        onConfirm={() => {
          if (!refundTarget || refundValidationError) return;
          const targetId = refundTarget.id;
          const amt = Number(refundAmount);
          const reason = refundReason.trim() ? refundReason.trim() : null;
          setRefundTarget(null);
          void refundMutation
            .mutateAsync({ paymentId: targetId, refundAmount: amt, reason })
            .catch(() => undefined);
        }}
        onCancel={() => setRefundTarget(null)}
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor={`${idPrefix}-refund-amount`}
              className="text-sm font-medium text-slate-800"
            >
              Refund amount
            </label>
            <Input
              id={`${idPrefix}-refund-amount`}
              type="number"
              min={0.01}
              max={refundMax}
              step={0.01}
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              aria-invalid={Boolean(refundValidationError)}
            />
            <FieldError id={`${idPrefix}-refund-amount-err`} message={refundValidationError} />
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`${idPrefix}-refund-reason`}
              className="text-sm font-medium text-slate-800"
            >
              Reason (optional)
            </label>
            <Input
              id={`${idPrefix}-refund-reason`}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Reason for refund..."
            />
          </div>
        </div>
      </ConfirmDialog>
    </>
  );
}
