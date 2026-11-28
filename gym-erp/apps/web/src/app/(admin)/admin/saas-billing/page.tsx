'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { SaasInvoiceDrawer } from '@/components/admin/saas-invoice-drawer';
import { SaasInvoiceFormSheet } from '@/components/admin/saas-invoice-form-sheet';
import { StatusBadge } from '@/components/members/member-status-badge';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { ListPageSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDate, formatMoney, getIstDateRangeUtcIso } from '@/lib/format';

type SaasInvoiceRow = ApiSchemas['SaasInvoiceViewDto'];

const PAGE_SIZE = 20;

const SAAS_STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

type SaasStatusValue = (typeof SAAS_STATUS_OPTIONS)[number]['value'];

function isSaasStatus(value: string): value is SaasStatusValue {
  return SAAS_STATUS_OPTIONS.some((item) => item.value === value);
}

function AdminSaasBillingContent() {
  const [statusFilter, setStatusFilter] = useState('');
  const [organizationFilter, setOrganizationFilter] = useState('');
  const [isGstFilter, setIsGstFilter] = useState('');
  const [dueFromDate, setDueFromDate] = useState('');
  const [dueToDate, setDueToDate] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);

  const dateRangeInvalid = Boolean(dueFromDate && dueToDate && dueFromDate > dueToDate);
  const { from: dueFrom, to: dueTo } = useMemo(
    () => (dateRangeInvalid ? {} : getIstDateRangeUtcIso(dueFromDate, dueToDate)),
    [dateRangeInvalid, dueFromDate, dueToDate],
  );

  const orgsQuery = useList('/api/v1/organizations', {
    skipTenantHeaders: true,
    query: { limit: 100, offset: 0 },
  });

  const invoicesQuery = useList('/api/v1/saas-billing/admin/invoices', {
    skipTenantHeaders: true,
    query: {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      status: isSaasStatus(statusFilter) ? statusFilter : undefined,
      organizationId: organizationFilter || undefined,
      isGst: isGstFilter === 'true' ? true : isGstFilter === 'false' ? false : undefined,
      dueFrom,
      dueTo,
    },
    enabled: !dateRangeInvalid,
  });

  const columns: readonly DataTableColumn<SaasInvoiceRow>[] = useMemo(
    () => [
      {
        key: 'invoiceNumber',
        header: 'Invoice number',
        isRowHeader: true,
        render: (row) => (
          <div>
            <p className="font-semibold text-teal-800">{row.invoiceNumber}</p>
            <p className="text-xs text-slate-500">{row.isGst ? 'GST' : 'Non-GST'}</p>
          </div>
        ),
      },
      {
        key: 'organizationName',
        header: 'Organization',
        render: (row) => <span className="font-medium text-slate-900">{row.organizationName}</span>,
      },
      {
        key: 'gymName',
        header: 'Gym',
        render: (row) => <span className="text-slate-700">{row.gymName ?? 'Organization-wide'}</span>,
      },
      {
        key: 'period',
        header: 'Period',
        render: (row) => (
          <span className="whitespace-nowrap text-xs text-slate-700">
            {formatDate(row.billingPeriodStart)} – {formatDate(row.billingPeriodEnd)}
          </span>
        ),
      },
      {
        key: 'totalAmount',
        header: 'Total',
        render: (row) => (
          <span className="font-medium text-slate-900">
            {formatMoney(row.totalAmount, row.currency)}
          </span>
        ),
      },
      {
        key: 'amountPaid',
        header: 'Paid',
        render: (row) => <span>{formatMoney(row.amountPaid, row.currency)}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="saasInvoice" status={row.status} />,
      },
      {
        key: 'dueDate',
        header: 'Due date',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-700">{formatDate(row.dueDate)}</span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="SaaS Billing"
        description="Manage platform SaaS invoices, GST tax calculation, payments, and print statements."
        actions={
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            Create invoice
          </Button>
        }
      />

      <Card>
        <CardContent className="grid gap-3 pt-4 md:grid-cols-6 md:items-end">
          <div>
            <label htmlFor="saas-status" className="mb-1 block text-xs font-medium text-slate-600">
              Status
            </label>
            <Select
              id="saas-status"
              name="status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {SAAS_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="saas-org" className="mb-1 block text-xs font-medium text-slate-600">
              Organization
            </label>
            <Select
              id="saas-org"
              name="organizationId"
              value={organizationFilter}
              onChange={(e) => {
                setOrganizationFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All organizations</option>
              {(orgsQuery.data?.items ?? []).map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="saas-gst" className="mb-1 block text-xs font-medium text-slate-600">
              Tax type
            </label>
            <Select
              id="saas-gst"
              name="isGst"
              value={isGstFilter}
              onChange={(e) => {
                setIsGstFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All types</option>
              <option value="true">GST invoices</option>
              <option value="false">Non-GST invoices</option>
            </Select>
          </div>

          <div>
            <label htmlFor="saas-due-from" className="mb-1 block text-xs font-medium text-slate-600">
              Due from (IST)
            </label>
            <Input
              id="saas-due-from"
              name="dueFrom"
              type="date"
              value={dueFromDate}
              onChange={(e) => {
                setDueFromDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div>
            <label htmlFor="saas-due-to" className="mb-1 block text-xs font-medium text-slate-600">
              Due to (IST)
            </label>
            <Input
              id="saas-due-to"
              name="dueTo"
              type="date"
              value={dueToDate}
              onChange={(e) => {
                setDueToDate(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setStatusFilter('');
                setOrganizationFilter('');
                setIsGstFilter('');
                setDueFromDate('');
                setDueToDate('');
                setPage(1);
              }}
            >
              Reset filters
            </Button>
          </div>
        </CardContent>
      </Card>

      {dateRangeInvalid ? (
        <ErrorState message="Due from date must not be after due to date." />
      ) : invoicesQuery.isLoading ? (
        <TableSkeleton rows={6} columns={columns.length} label="Loading SaaS invoices..." />
      ) : invoicesQuery.error ? (
        <ErrorState
          message={invoicesQuery.error.message}
          onRetry={() => void invoicesQuery.refetch()}
        />
      ) : (
        <>
          <DataTable
            caption="Platform SaaS invoices"
            columns={columns}
            rows={invoicesQuery.data?.items ?? []}
            getRowKey={(row) => row.id}
            onRowClick={(row) => setSelectedInvoiceId(row.id)}
            emptyTitle="No matching SaaS invoices"
            emptyDescription="Create a draft SaaS invoice or clear your filters."
          />

          {(invoicesQuery.data?.total ?? 0) > PAGE_SIZE ? (
            <Pagination
              page={page}
              pageSize={PAGE_SIZE}
              total={invoicesQuery.data?.total ?? 0}
              onPageChange={setPage}
            />
          ) : null}
        </>
      )}

      <SaasInvoiceFormSheet open={createOpen} onOpenChange={setCreateOpen} />

      <SaasInvoiceDrawer
        invoiceId={selectedInvoiceId}
        open={Boolean(selectedInvoiceId)}
        onOpenChange={(open) => {
          if (!open) setSelectedInvoiceId(null);
        }}
      />
    </div>
  );
}

export default function AdminSaasBillingPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading SaaS billing..." />}>
      <AdminSaasBillingContent />
    </Suspense>
  );
}

