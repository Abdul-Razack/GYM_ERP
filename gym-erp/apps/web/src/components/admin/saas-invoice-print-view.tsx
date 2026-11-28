'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDate, formatDateTime, formatMoney, formatPaymentMethodLabel } from '@/lib/format';

type SaasInvoiceRow = ApiSchemas['SaasInvoiceViewDto'];

export interface SaasInvoicePrintViewProps {
  invoice: SaasInvoiceRow | null;
  active: boolean;
}

const INVOICE_STATUS_LABELS: Record<SaasInvoiceRow['status'], string> = {
  DRAFT: 'Draft',
  PENDING: 'Pending',
  PARTIALLY_PAID: 'Partially paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
  CANCELLED: 'Cancelled',
};

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  SUCCESS: 'Paid',
  FAILED: 'Failed',
  REFUNDED: 'Refunded',
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function SaasInvoicePrintView({ invoice, active }: SaasInvoicePrintViewProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || !active || !invoice) return;
    document.body.classList.add('has-invoice-print');
    return () => {
      document.body.classList.remove('has-invoice-print');
    };
  }, [active, invoice, mounted]);

  if (!mounted || !active || !invoice) {
    return null;
  }

  const base = Number(invoice.baseSubscription);
  const neon = Number(invoice.neonUsageCost);
  const sanity = Number(invoice.sanityUsageCost);
  const maintenance = Number(invoice.maintenanceCost);
  const markupRate = Number(invoice.markupRate);
  const usageBase = round2(neon + sanity);
  const usageMarkup = round2(usageBase * markupRate);
  const taxableAmount = round2(base + usageBase + usageMarkup + maintenance);

  const hasCgstSgst = Number(invoice.cgstAmount) > 0 || Number(invoice.sgstAmount) > 0;
  const halfRate = round2(Number(invoice.gstRate) / 2);
  const markupPctLabel = `${Number((markupRate * 100).toFixed(2))}%`;

  const sheet = (
    <section
      aria-label="Printable SaaS invoice"
      className="invoice-print-sheet bg-white p-8 text-slate-900"
    >
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-slate-300 pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-teal-800">
            Platform Admin · GymERP
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">
            {invoice.isGst ? 'Tax Invoice' : 'SaaS Invoice'}
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-800">
            Invoice #{invoice.invoiceNumber}
          </p>
        </div>

        <div className="space-y-1 text-right text-xs text-slate-700">
          <p>
            <span className="font-semibold">Status:</span>{' '}
            {INVOICE_STATUS_LABELS[invoice.status] ?? invoice.status}
          </p>
          <p>
            <span className="font-semibold">Period:</span> {formatDate(invoice.billingPeriodStart)}{' '}
            to {formatDate(invoice.billingPeriodEnd)}
          </p>
          <p>
            <span className="font-semibold">Due date:</span> {formatDate(invoice.dueDate)}
          </p>
          {invoice.issuedAt ? (
            <p>
              <span className="font-semibold">Issued:</span> {formatDateTime(invoice.issuedAt)}
            </p>
          ) : null}
          {invoice.paidAt ? (
            <p>
              <span className="font-semibold">Paid:</span> {formatDateTime(invoice.paidAt)}
            </p>
          ) : null}
        </div>
      </header>

      <div className="mt-6 grid grid-cols-2 gap-6 border-b border-slate-200 pb-6 text-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Billed To</p>
          <p className="mt-1 font-semibold text-slate-950">{invoice.organizationName}</p>
          <p className="text-xs text-slate-600">
            Gym: {invoice.gymName ? invoice.gymName : 'Organization-wide'}
          </p>
          {invoice.customerGstin ? (
            <p className="mt-1 text-xs text-slate-700">Customer GSTIN: {invoice.customerGstin}</p>
          ) : null}
          {invoice.placeOfSupply ? (
            <p className="text-xs text-slate-700">Place of supply: {invoice.placeOfSupply}</p>
          ) : null}
        </div>

        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Tax & Currency Details
          </p>
          <p className="mt-1 text-xs text-slate-700">Currency: {invoice.currency}</p>
          {invoice.supplierGstin ? (
            <p className="text-xs text-slate-700">Supplier GSTIN: {invoice.supplierGstin}</p>
          ) : null}
          {invoice.sacCode ? (
            <p className="text-xs text-slate-700">SAC Code: {invoice.sacCode}</p>
          ) : null}
        </div>
      </div>

      <table className="mt-6 w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-300 text-left text-xs uppercase tracking-wide text-slate-600">
            <th className="py-2 pr-4">Line item</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          <tr>
            <td className="py-2 pr-4">Base subscription</td>
            <td className="py-2 text-right">{formatMoney(base, invoice.currency)}</td>
          </tr>
          <tr>
            <td className="py-2 pr-4">Neon database usage</td>
            <td className="py-2 text-right">{formatMoney(neon, invoice.currency)}</td>
          </tr>
          <tr>
            <td className="py-2 pr-4">Sanity content usage</td>
            <td className="py-2 text-right">{formatMoney(sanity, invoice.currency)}</td>
          </tr>
          <tr>
            <td className="py-2 pr-4">Platform maintenance</td>
            <td className="py-2 text-right">{formatMoney(maintenance, invoice.currency)}</td>
          </tr>
          <tr>
            <td className="py-2 pr-4">Usage markup ({markupPctLabel})</td>
            <td className="py-2 text-right">{formatMoney(usageMarkup, invoice.currency)}</td>
          </tr>
          <tr className="font-medium text-slate-900">
            <td className="py-2 pr-4">Taxable subtotal</td>
            <td className="py-2 text-right">{formatMoney(taxableAmount, invoice.currency)}</td>
          </tr>

          {invoice.isGst ? (
            hasCgstSgst ? (
              <>
                <tr>
                  <td className="py-2 pr-4">CGST ({halfRate}%)</td>
                  <td className="py-2 text-right">
                    {formatMoney(invoice.cgstAmount, invoice.currency)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">SGST ({halfRate}%)</td>
                  <td className="py-2 text-right">
                    {formatMoney(invoice.sgstAmount, invoice.currency)}
                  </td>
                </tr>
              </>
            ) : (
              <tr>
                <td className="py-2 pr-4">IGST ({Number(invoice.gstRate)}%)</td>
                <td className="py-2 text-right">
                  {formatMoney(invoice.igstAmount, invoice.currency)}
                </td>
              </tr>
            )
          ) : null}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-400 font-bold text-slate-950">
            <td className="py-2.5 pr-4">Total billed</td>
            <td className="py-2.5 text-right">{formatMoney(invoice.totalAmount, invoice.currency)}</td>
          </tr>
          <tr>
            <td className="py-1.5 pr-4 text-slate-700">Amount paid</td>
            <td className="py-1.5 text-right text-slate-700">
              {formatMoney(invoice.amountPaid, invoice.currency)}
            </td>
          </tr>
          <tr className="font-semibold text-slate-950">
            <td className="py-1.5 pr-4">Balance due</td>
            <td className="py-1.5 text-right">{formatMoney(invoice.balanceDue, invoice.currency)}</td>
          </tr>
        </tfoot>
      </table>

      {invoice.notes ? (
        <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
          <p className="font-semibold text-slate-900">Notes</p>
          <p className="mt-1 whitespace-pre-wrap">{invoice.notes}</p>
        </div>
      ) : null}

      {invoice.payments && invoice.payments.length > 0 ? (
        <div className="mt-6">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
            Recorded Payments
          </h2>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-300 text-left text-slate-600">
                <th className="py-1.5 pr-3">Date (IST)</th>
                <th className="py-1.5 pr-3">Method</th>
                <th className="py-1.5 pr-3">Status</th>
                <th className="py-1.5 pr-3">Reference</th>
                <th className="py-1.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoice.payments.map((payment) => (
                <tr key={payment.id}>
                  <td className="py-1.5 pr-3">{formatDateTime(payment.paidAt ?? payment.createdAt)}</td>
                  <td className="py-1.5 pr-3">{formatPaymentMethodLabel(payment.gateway)}</td>
                  <td className="py-1.5 pr-3">{PAYMENT_STATUS_LABELS[payment.status] ?? payment.status}</td>
                  <td className="py-1.5 pr-3">{payment.gatewayRef ?? '—'}</td>
                  <td className="py-1.5 text-right">
                    {formatMoney(payment.amount, payment.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <footer className="mt-8 border-t border-slate-300 pt-4 text-center text-xs text-slate-500">
        Platform SaaS Invoice · GymERP · Dates displayed in Asia/Kolkata · Currency in{' '}
        {invoice.currency}
      </footer>
    </section>
  );

  return createPortal(sheet, document.body);
}

