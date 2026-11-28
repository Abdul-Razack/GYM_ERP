'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApiSchemas } from '@/lib/api/types';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatPaymentMethodLabel,
} from '@/lib/format';
import { round2 } from './invoice-gst-shared';

type MemberInvoiceRecord = ApiSchemas['MemberInvoiceViewDto'];
type GymRecord = ApiSchemas['GymViewDto'];

export interface InvoicePrintViewProps {
  invoice: MemberInvoiceRecord | null;
  gym: GymRecord | null;
  active: boolean;
}

export function InvoicePrintView({ invoice, gym, active }: InvoicePrintViewProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!active || !invoice) {
      document.body.classList.remove('has-invoice-print');
      return;
    }
    document.body.classList.add('has-invoice-print');
    return () => {
      document.body.classList.remove('has-invoice-print');
    };
  }, [active, invoice]);

  if (!mounted || !active || !invoice) {
    return null;
  }

  const taxableAmount = Math.max(0, round2(Number(invoice.subtotal) - Number(invoice.discountAmount)));
  const payments = invoice.payments ?? [];

  const content = (
    <section
      aria-label="Printable invoice"
      className="invoice-print-sheet space-y-6 p-6 text-slate-900"
    >
      <header className="flex items-start justify-between border-b border-slate-300 pb-4">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-slate-900">{gym?.name ?? 'GymERP'}</h1>
          {gym?.address ? <p className="text-xs text-slate-600">{gym.address}</p> : null}
          {gym?.phone || gym?.email ? (
            <p className="text-xs text-slate-600">
              {[gym.phone, gym.email].filter(Boolean).join(' • ')}
            </p>
          ) : null}
          {invoice.isGst && invoice.supplierGstin ? (
            <p className="text-xs font-medium text-slate-800">
              Supplier GSTIN: {invoice.supplierGstin}
            </p>
          ) : null}
          {invoice.isGst && invoice.sacCode ? (
            <p className="text-xs text-slate-700">SAC: {invoice.sacCode}</p>
          ) : null}
        </div>

        <div className="space-y-1 text-right">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {invoice.isGst ? 'Tax Invoice' : 'Invoice'}
          </p>
          <p className="text-lg font-bold">{invoice.invoiceNumber}</p>
          <p className="text-xs text-slate-600">Status: {invoice.status.replace('_', ' ')}</p>
          <p className="text-xs text-slate-600">Issued: {formatDate(invoice.issuedAt)}</p>
          <p className="text-xs text-slate-600">Due: {formatDate(invoice.dueDate)}</p>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-4 text-sm">
        <div>
          <p className="text-xs font-semibold uppercase text-slate-500">Billed To</p>
          <p className="mt-1 font-semibold">
            {invoice.memberFirstName} {invoice.memberLastName}
          </p>
          <p className="text-xs text-slate-600">Member code: {invoice.memberCode}</p>
          {invoice.isGst && invoice.customerGstin ? (
            <p className="mt-1 text-xs text-slate-700">Customer GSTIN: {invoice.customerGstin}</p>
          ) : null}
          {invoice.isGst && invoice.placeOfSupply ? (
            <p className="text-xs text-slate-700">Place of supply: {invoice.placeOfSupply}</p>
          ) : null}
        </div>
        {invoice.planName ? (
          <div className="text-right">
            <p className="text-xs font-semibold uppercase text-slate-500">Plan</p>
            <p className="mt-1 font-medium">{invoice.planName}</p>
          </div>
        ) : null}
      </div>

      <table className="w-full border-collapse border border-slate-300 text-sm">
        <thead className="bg-slate-100 text-xs uppercase text-slate-700">
          <tr>
            <th className="border border-slate-300 px-3 py-2 text-left">Description</th>
            <th className="border border-slate-300 px-3 py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border border-slate-300 px-3 py-2">
              {invoice.notes?.trim() || invoice.planName || 'Membership & gym charges'}
            </td>
            <td className="border border-slate-300 px-3 py-2 text-right">
              {formatMoney(invoice.subtotal, invoice.currency)}
            </td>
          </tr>
          {Number(invoice.discountAmount) > 0 ? (
            <tr>
              <td className="border border-slate-300 px-3 py-2">Discount</td>
              <td className="border border-slate-300 px-3 py-2 text-right">
                -{formatMoney(invoice.discountAmount, invoice.currency)}
              </td>
            </tr>
          ) : null}
          {invoice.isGst ? (
            <>
              <tr>
                <td className="border border-slate-300 px-3 py-2">Taxable value</td>
                <td className="border border-slate-300 px-3 py-2 text-right">
                  {formatMoney(taxableAmount, invoice.currency)}
                </td>
              </tr>
              {Number(invoice.igstAmount) > 0 ? (
                <tr>
                  <td className="border border-slate-300 px-3 py-2">
                    IGST ({round2(Number(invoice.gstRate))}%)
                  </td>
                  <td className="border border-slate-300 px-3 py-2 text-right">
                    {formatMoney(invoice.igstAmount, invoice.currency)}
                  </td>
                </tr>
              ) : (
                <>
                  <tr>
                    <td className="border border-slate-300 px-3 py-2">
                      CGST ({round2(Number(invoice.gstRate) / 2)}%)
                    </td>
                    <td className="border border-slate-300 px-3 py-2 text-right">
                      {formatMoney(invoice.cgstAmount, invoice.currency)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-300 px-3 py-2">
                      SGST ({round2(Number(invoice.gstRate) / 2)}%)
                    </td>
                    <td className="border border-slate-300 px-3 py-2 text-right">
                      {formatMoney(invoice.sgstAmount, invoice.currency)}
                    </td>
                  </tr>
                </>
              )}
            </>
          ) : null}
          <tr className="bg-slate-50 font-semibold">
            <td className="border border-slate-300 px-3 py-2">Total</td>
            <td className="border border-slate-300 px-3 py-2 text-right">
              {formatMoney(invoice.totalAmount, invoice.currency)}
            </td>
          </tr>
          <tr>
            <td className="border border-slate-300 px-3 py-2">Paid</td>
            <td className="border border-slate-300 px-3 py-2 text-right">
              {formatMoney(invoice.amountPaid, invoice.currency)}
            </td>
          </tr>
          <tr className="font-semibold">
            <td className="border border-slate-300 px-3 py-2">Balance due</td>
            <td className="border border-slate-300 px-3 py-2 text-right">
              {formatMoney(invoice.balanceDue, invoice.currency)}
            </td>
          </tr>
        </tbody>
      </table>

      {payments.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase text-slate-500">Payments</p>
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead className="bg-slate-100 uppercase text-slate-700">
              <tr>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Date</th>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Method</th>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Reference</th>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Status</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Amount</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Refunded</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((payment) => (
                <tr key={payment.id}>
                  <td className="border border-slate-300 px-2 py-1.5">
                    {formatDateTime(payment.paidAt ?? payment.createdAt)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    {formatPaymentMethodLabel(payment.gateway)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">
                    {payment.gatewayRef || '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">{payment.status}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right">
                    {formatMoney(payment.amount, invoice.currency)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right">
                    {Number(payment.refundedAmount) > 0
                      ? formatMoney(payment.refundedAmount, invoice.currency)
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-3 text-xs text-slate-600">
        <span>
          {gym?.name ?? 'GymERP'}
          {gym?.phone || gym?.email
            ? ` • ${[gym.phone, gym.email].filter(Boolean).join(' • ')}`
            : ''}
        </span>
        <span>
          Invoice {invoice.invoiceNumber} • Computer-generated receipt • Times in Asia/Kolkata
        </span>
      </footer>
    </section>
  );

  return createPortal(content, document.body);
}

