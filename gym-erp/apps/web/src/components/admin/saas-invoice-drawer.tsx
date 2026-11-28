'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Ban,
  ClockAlert,
  CreditCard,
  Printer,
  Send,
  X,
} from 'lucide-react';
import { PAYMENT_METHOD_OPTIONS, round2 } from '@/components/billing/invoice-gst-shared';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ErrorState } from '@/components/shared/error-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/error-messages';
import { typedApiRequest, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatPaymentMethodLabel,
  fromIstDateTimeLocalInput,
  toIstDateTimeLocalInput,
} from '@/lib/format';
import { SaasInvoicePrintView } from './saas-invoice-print-view';

type SaasInvoiceView = ApiSchemas['SaasInvoiceViewDto'];
type CreateSaasPaymentDto = ApiSchemas['CreateSaasPaymentDto'];
type SaasPaymentWithInvoice = ApiSchemas['SaasPaymentWithInvoiceViewDto'];

const INVALIDATE_KEYS = [
  ['/api/v1/saas-billing/admin/invoices'],
  ['/api/v1/saas-billing/admin/invoices/{invoiceId}'],
  ['/api/v1/platform/overview'],
  ['/api/v1/audit-logs/platform'],
] as const;

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  SUCCESS: 'Paid',
  FAILED: 'Failed',
  REFUNDED: 'Refunded',
};

function toPlainBillingError(err: ApiError): string {
  if (
    err.message.includes('already has SUCCESS') ||
    err.message.includes('PARTIALLY_PAID') ||
    err.message.includes('in PAID status')
  ) {
    return 'Cannot cancel an invoice that already has recorded payments.';
  }
  return err.message;
}

export interface SaasInvoiceDrawerProps {
  invoiceId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SaasInvoiceDrawer({ invoiceId, open, onOpenChange }: SaasInvoiceDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const idPrefix = useId();

  const [actionError, setActionError] = useState<string | null>(null);
  const [overdueConfirmOpen, setOverdueConfirmOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentGateway, setPaymentGateway] = useState<string>('BANK_TRANSFER');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentPaidAt, setPaymentPaidAt] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const detailQuery = useOne('/api/v1/saas-billing/admin/invoices/{invoiceId}', {
    params: { invoiceId: invoiceId ?? '' },
    skipTenantHeaders: true,
    enabled: open && Boolean(invoiceId),
  });
  const invoice = detailQuery.data ?? null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');
    if (open && invoiceId) {
      setActionError(null);
      setPaymentError(null);
      setPaymentOpen(false);
      setOverdueConfirmOpen(false);
      setCancelConfirmOpen(false);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [invoiceId, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      dialog.returnValue = '';
      onOpenChange(false);
    };
    const onCancel = (event: Event) => {
      event.preventDefault();
      dialog.close();
    };
    dialog.addEventListener('close', onClose);
    dialog.addEventListener('cancel', onCancel);
    return () => {
      dialog.removeEventListener('close', onClose);
      dialog.removeEventListener('cancel', onCancel);
    };
  }, [onOpenChange]);

  const issueMutation = useMutate<string, SaasInvoiceView>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/saas-billing/invoices/{invoiceId}/issue', {
        method: 'post',
        params: { invoiceId: id },
        skipTenantHeaders: true,
      }),
    invalidateKeys: INVALIDATE_KEYS,
    successMessage: (updated) => `Invoice ${updated.invoiceNumber} issued.`,
    onError: (err) => setActionError(toPlainBillingError(err)),
  });

  const markOverdueMutation = useMutate<string, SaasInvoiceView>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/saas-billing/invoices/{invoiceId}/mark-overdue', {
        method: 'post',
        params: { invoiceId: id },
        skipTenantHeaders: true,
      }),
    invalidateKeys: INVALIDATE_KEYS,
    successMessage: 'Invoice marked as overdue.',
    onError: (err) => setActionError(toPlainBillingError(err)),
  });

  const cancelMutation = useMutate<string, SaasInvoiceView>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/saas-billing/invoices/{invoiceId}/cancel', {
        method: 'post',
        params: { invoiceId: id },
        skipTenantHeaders: true,
      }),
    invalidateKeys: INVALIDATE_KEYS,
    successMessage: 'Invoice cancelled.',
    onError: (err) => setActionError(toPlainBillingError(err)),
  });

  const paymentMutation = useMutate<CreateSaasPaymentDto, SaasPaymentWithInvoice>({
    mutationFn: (body) =>
      typedApiRequest('/api/v1/saas-billing/payments', {
        method: 'post',
        body,
        skipTenantHeaders: true,
      }),
    invalidateKeys: INVALIDATE_KEYS,
    successMessage: 'SaaS payment recorded.',
    silentErrorToast: true,
    onSuccess: () => {
      setPaymentOpen(false);
      setPaymentError(null);
      setPaymentRef('');
    },
    onError: (err) => setPaymentError(toPlainBillingError(err)),
  });

  const handleOpenPayment = () => {
    if (!invoice) return;
    setActionError(null);
    setPaymentError(null);
    setPaymentAmount(String(Number(invoice.balanceDue) > 0 ? Number(invoice.balanceDue) : ''));
    setPaymentGateway('BANK_TRANSFER');
    setPaymentRef('');
    setPaymentPaidAt(toIstDateTimeLocalInput());
    setPaymentOpen(true);
  };

  const handleSubmitPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!invoice) return;
    setPaymentError(null);

    const amount = Number(paymentAmount);
    if (!paymentAmount.trim() || Number.isNaN(amount) || amount <= 0) {
      setPaymentError('Enter a payment amount greater than zero.');
      return;
    }

    const paidAtIso = paymentPaidAt ? fromIstDateTimeLocalInput(paymentPaidAt) : undefined;
    await paymentMutation
      .mutateAsync({
        invoiceId: invoice.id,
        amount: round2(amount),
        currency: invoice.currency as CreateSaasPaymentDto['currency'],
        gateway: paymentGateway,
        gatewayRef: paymentRef.trim() ? paymentRef.trim() : null,
        status: 'SUCCESS',
        ...(paidAtIso ? { paidAt: paidAtIso } : {}),
      })
      .catch(() => undefined);
  };

  const canIssue = invoice?.status === 'DRAFT';
  const canRecordPayment = Boolean(
    invoice &&
      (invoice.status === 'PENDING' ||
        invoice.status === 'PARTIALLY_PAID' ||
        invoice.status === 'OVERDUE') &&
      Number(invoice.balanceDue) > 0,
  );
  const canMarkOverdue =
    invoice?.status === 'PENDING' || invoice?.status === 'PARTIALLY_PAID';
  const canCancel = Boolean(invoice && invoice.status !== 'CANCELLED');

  const usageBase = invoice
    ? round2(Number(invoice.neonUsageCost) + Number(invoice.sanityUsageCost))
    : 0;
  const usageMarkup = invoice ? round2(usageBase * Number(invoice.markupRate)) : 0;
  const taxableSubtotal = invoice
    ? round2(
        Number(invoice.baseSubscription) +
          usageBase +
          usageMarkup +
          Number(invoice.maintenanceCost),
      )
    : 0;

  return (
    <>
      <dialog ref={dialogRef} aria-labelledby={titleId} className="side-sheet text-slate-900 shadow-2xl">
        <div className="flex h-full flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                  {invoice ? invoice.invoiceNumber : 'SaaS invoice details'}
                </h2>
                {invoice ? <StatusBadge kind="saasInvoice" status={invoice.status} /> : null}
              </div>
              {invoice ? (
                <p className="mt-0.5 text-xs text-slate-600">
                  {invoice.organizationName}
                  {invoice.gymName ? ` · ${invoice.gymName}` : ' · Organization-wide'}
                </p>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              {invoice ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => window.print()}
                >
                  <Printer aria-hidden="true" className="h-4 w-4" />
                  Print
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close SaaS invoice details"
                onClick={() => onOpenChange(false)}
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {detailQuery.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-32 w-full" />
              </div>
            ) : detailQuery.error ? (
              <ErrorState message={detailQuery.error.message} onRetry={() => void detailQuery.refetch()} />
            ) : invoice ? (
              <>
                {actionError ? <ErrorState message={actionError} /> : null}

                <div className="flex flex-wrap gap-2">
                  {canIssue ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={issueMutation.isPending}
                      onClick={() => {
                        setActionError(null);
                        void issueMutation.mutateAsync(invoice.id).catch(() => undefined);
                      }}
                    >
                      <Send aria-hidden="true" className="h-4 w-4" />
                      {issueMutation.isPending ? 'Issuing...' : 'Issue invoice'}
                    </Button>
                  ) : null}

                  {canRecordPayment ? (
                    <Button type="button" size="sm" onClick={handleOpenPayment}>
                      <CreditCard aria-hidden="true" className="h-4 w-4" />
                      Record payment
                    </Button>
                  ) : null}

                  {canMarkOverdue ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setActionError(null);
                        setOverdueConfirmOpen(true);
                      }}
                    >
                      <ClockAlert aria-hidden="true" className="h-4 w-4" />
                      Mark overdue
                    </Button>
                  ) : null}

                  {canCancel ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setActionError(null);
                        setCancelConfirmOpen(true);
                      }}
                    >
                      <Ban aria-hidden="true" className="h-4 w-4" />
                      Cancel invoice
                    </Button>
                  ) : null}
                </div>

                {paymentOpen ? (
                  <form
                    onSubmit={handleSubmitPayment}
                    className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide text-teal-900">
                      Record SaaS payment (Balance due: {formatMoney(invoice.balanceDue, invoice.currency)})
                    </p>
                    {paymentError ? <ErrorState message={paymentError} /> : null}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`${idPrefix}-pay-amount`}
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Amount ({invoice.currency})
                        </label>
                        <Input
                          id={`${idPrefix}-pay-amount`}
                          name="paymentAmount"
                          type="number"
                          min={0.01}
                          step={0.01}
                          value={paymentAmount}
                          onChange={(e) => setPaymentAmount(e.target.value)}
                          required
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`${idPrefix}-pay-gateway`}
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Payment method
                        </label>
                        <Select
                          id={`${idPrefix}-pay-gateway`}
                          name="paymentMethod"
                          value={paymentGateway}
                          onChange={(e) => setPaymentGateway(e.target.value)}
                        >
                          {PAYMENT_METHOD_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </Select>
                      </div>

                      <div>
                        <label
                          htmlFor={`${idPrefix}-pay-ref`}
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Reference (optional)
                        </label>
                        <Input
                          id={`${idPrefix}-pay-ref`}
                          name="paymentRef"
                          value={paymentRef}
                          onChange={(e) => setPaymentRef(e.target.value)}
                          placeholder="UTR / bank reference"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`${idPrefix}-pay-date`}
                          className="mb-1 block text-xs font-medium text-slate-700"
                        >
                          Paid at (IST)
                        </label>
                        <Input
                          id={`${idPrefix}-pay-date`}
                          name="paidAt"
                          type="datetime-local"
                          value={paymentPaidAt}
                          onChange={(e) => setPaymentPaidAt(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setPaymentOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={paymentMutation.isPending}>
                        {paymentMutation.isPending ? 'Saving...' : 'Save payment'}
                      </Button>
                    </div>
                  </form>
                ) : null}

                <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Billing period</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {formatDate(invoice.billingPeriodStart)} – {formatDate(invoice.billingPeriodEnd)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Due date</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{formatDate(invoice.dueDate)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Issued at</dt>
                    <dd className="mt-0.5 text-slate-800">{formatDateTime(invoice.issuedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Paid at</dt>
                    <dd className="mt-0.5 text-slate-800">{formatDateTime(invoice.paidAt)}</dd>
                  </div>
                </dl>

                <div className="rounded-xl border border-slate-200 p-4 text-sm">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Charges breakdown
                  </h3>
                  <dl className="mt-3 space-y-1.5">
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Base subscription</dt>
                      <dd>{formatMoney(invoice.baseSubscription, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Neon usage</dt>
                      <dd>{formatMoney(invoice.neonUsageCost, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Sanity usage</dt>
                      <dd>{formatMoney(invoice.sanityUsageCost, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">Maintenance</dt>
                      <dd>{formatMoney(invoice.maintenanceCost, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-slate-600">
                        Usage markup ({Number((Number(invoice.markupRate) * 100).toFixed(2))}%)
                      </dt>
                      <dd>{formatMoney(usageMarkup, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 font-medium text-slate-900">
                      <dt>Taxable subtotal</dt>
                      <dd>{formatMoney(taxableSubtotal, invoice.currency)}</dd>
                    </div>
                    {invoice.isGst ? (
                      <>
                        {Number(invoice.cgstAmount) > 0 || Number(invoice.sgstAmount) > 0 ? (
                          <>
                            <div className="flex justify-between">
                              <dt className="text-slate-600">
                                CGST ({round2(Number(invoice.gstRate) / 2)}%)
                              </dt>
                              <dd>{formatMoney(invoice.cgstAmount, invoice.currency)}</dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="text-slate-600">
                                SGST ({round2(Number(invoice.gstRate) / 2)}%)
                              </dt>
                              <dd>{formatMoney(invoice.sgstAmount, invoice.currency)}</dd>
                            </div>
                          </>
                        ) : (
                          <div className="flex justify-between">
                            <dt className="text-slate-600">IGST ({Number(invoice.gstRate)}%)</dt>
                            <dd>{formatMoney(invoice.igstAmount, invoice.currency)}</dd>
                          </div>
                        )}
                        <div className="flex justify-between text-xs text-slate-500">
                          <dt>
                            GSTIN {invoice.supplierGstin ?? '—'} · POS {invoice.placeOfSupply ?? '—'}
                          </dt>
                          <dd>SAC {invoice.sacCode ?? '—'}</dd>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between text-xs text-slate-500">
                        <dt>Tax</dt>
                        <dd>Non-GST invoice</dd>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-bold text-slate-950">
                      <dt>Total</dt>
                      <dd>{formatMoney(invoice.totalAmount, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between text-slate-700">
                      <dt>Amount paid</dt>
                      <dd>{formatMoney(invoice.amountPaid, invoice.currency)}</dd>
                    </div>
                    <div className="flex justify-between font-semibold text-slate-950">
                      <dt>Balance due</dt>
                      <dd>{formatMoney(invoice.balanceDue, invoice.currency)}</dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl border border-slate-200 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Payments
                  </h3>
                  {!invoice.payments || invoice.payments.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-500">No payments recorded yet.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-slate-100 text-sm">
                      {invoice.payments.map((payment) => (
                        <li key={payment.id} className="flex items-center justify-between py-2">
                          <div>
                            <p className="font-medium text-slate-900">
                              {formatPaymentMethodLabel(payment.gateway)} ·{' '}
                              {PAYMENT_STATUS_LABELS[payment.status] ?? payment.status}
                            </p>
                            <p className="text-xs text-slate-500">
                              {formatDateTime(payment.paidAt ?? payment.createdAt)}
                              {payment.gatewayRef ? ` · Ref: ${payment.gatewayRef}` : ''}
                            </p>
                          </div>
                          <span className="font-semibold text-slate-900">
                            {formatMoney(payment.amount, payment.currency)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </dialog>

      <SaasInvoicePrintView invoice={invoice} active={open} />

      <ConfirmDialog
        open={overdueConfirmOpen}
        title="Mark SaaS invoice as overdue?"
        description="This updates the invoice status from Pending to Overdue. All invoice and payment data is preserved."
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
        title="Cancel SaaS invoice?"
        description="Cancelled invoices cannot receive payments. Invoices that already have recorded payments cannot be cancelled. Data is never deleted."
        confirmLabel="Cancel invoice"
        cancelLabel="Keep invoice"
        destructive
        onConfirm={() => {
          setCancelConfirmOpen(false);
          if (invoice) {
            void cancelMutation.mutateAsync(invoice.id).catch(() => undefined);
          }
        }}
        onCancel={() => setCancelConfirmOpen(false)}
      />
    </>
  );
}

