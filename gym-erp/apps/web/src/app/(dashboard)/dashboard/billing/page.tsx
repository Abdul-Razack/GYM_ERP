'use client';

import React, { Suspense, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { InvoiceDrawer } from '@/components/billing/invoice-drawer';
import { InvoiceFormSheet } from '@/components/billing/invoice-form-sheet';
import { PAYMENT_METHOD_OPTIONS } from '@/components/billing/invoice-gst-shared';
import { StatusBadge } from '@/components/members/member-status-badge';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { ListPageSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';
import { Tabs, type TabDefinition } from '@/components/ui/tabs';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessBillingScreen, canCreateInvoiceOrPayment } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  formatPaymentMethodLabel,
  getIstCurrentMonthRangeInputs,
  getIstDateRangeUtcIso,
} from '@/lib/format';
import { useUrlQueryUpdater } from '@/lib/use-url-query-updater';

type MemberInvoiceRecord = ApiSchemas['MemberInvoiceViewDto'];
type MemberPaymentRecord = ApiSchemas['MemberPaymentViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];

const PAGE_SIZE = 20;

const INVOICE_STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

const PAYMENT_STATUS_OPTIONS = [
  { value: 'SUCCESS', label: 'Paid' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'REFUNDED', label: 'Refunded' },
] as const;

type InvoiceStatusValue = (typeof INVOICE_STATUS_OPTIONS)[number]['value'];
type PaymentStatusValue = (typeof PAYMENT_STATUS_OPTIONS)[number]['value'];

function isInvoiceStatus(val: string): val is InvoiceStatusValue {
  return INVOICE_STATUS_OPTIONS.some((o) => o.value === val);
}

function isPaymentStatus(val: string): val is PaymentStatusValue {
  return PAYMENT_STATUS_OPTIONS.some((o) => o.value === val);
}

function SummaryMetricCard({
  label,
  value,
  subtext,
  tone = 'default',
  isLoading,
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'default' | 'danger';
  isLoading: boolean;
}) {
  return (
    <Card>
      <CardContent className="py-4">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        {isLoading ? (
          <Skeleton className="mt-2 h-7 w-28" />
        ) : (
          <p
            className={`mt-1 text-2xl font-bold ${
              tone === 'danger' ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {value}
          </p>
        )}
        {subtext ? <p className="mt-0.5 text-xs text-slate-500">{subtext}</p> : null}
      </CardContent>
    </Card>
  );
}

function BillingPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { activeGym, activeBranchId, isBranchScoped } = useActiveGym();

  const roleAllowed = canAccessBillingScreen(activeGym?.role);
  const canCreate = canCreateInvoiceOrPayment(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const activeTab = searchParams.get('tab') === 'payments' ? 'payments' : 'invoices';
  const rawPage = Number(searchParams.get('page') ?? '1');
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const urlSearch = searchParams.get('search') ?? '';
  const urlStatus = searchParams.get('status') ?? '';
  const urlMethod = searchParams.get('method') ?? '';
  const dueFromDate = searchParams.get('dueFrom') ?? '';
  const dueToDate = searchParams.get('dueTo') ?? '';

  const monthDefaults = useMemo(() => getIstCurrentMonthRangeInputs(), []);
  const hasRangeAll = searchParams.get('range') === 'all';
  const hasExplicitFrom = searchParams.has('from');
  const hasExplicitTo = searchParams.has('to');
  const payFromDate = hasRangeAll
    ? ''
    : hasExplicitFrom
      ? (searchParams.get('from') ?? '')
      : monthDefaults.from;
  const payToDate = hasRangeAll
    ? ''
    : hasExplicitTo
      ? (searchParams.get('to') ?? '')
      : monthDefaults.to;

  const hasBranchParam = searchParams.has('branch');
  const urlBranch = searchParams.get('branch') ?? '';

  const [searchDraft, setSearchDraft] = useState(urlSearch);
  const [newInvoiceOpen, setNewInvoiceOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const updateParams = useUrlQueryUpdater(pathname, searchParams, router);

  useEffect(() => {
    setSearchDraft(urlSearch);
  }, [urlSearch]);

  const searchInputId = useId();
  const statusSelectId = useId();
  const methodSelectId = useId();
  const dueFromId = useId();
  const dueToId = useId();
  const payFromId = useId();
  const payToId = useId();
  const branchSelectId = useId();

  useEffect(() => {
    if (searchDraft === urlSearch) return;
    const timer = setTimeout(() => {
      updateParams({ search: searchDraft.trim() ? searchDraft : null });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft, updateParams, urlSearch]);

  const effectiveBranchFilter = isBranchScoped
    ? (activeGym?.branchId ?? '')
    : hasBranchParam
      ? urlBranch
      : (activeBranchId ?? '');

  const branchHeaderOverride = isBranchScoped
    ? (activeGym?.branchId ?? null)
    : hasBranchParam
      ? urlBranch || null
      : undefined;

  const { from: dueFromIso, to: dueToIso } = useMemo(
    () => getIstDateRangeUtcIso(dueFromDate, dueToDate),
    [dueFromDate, dueToDate],
  );

  const { from: payFromIso, to: payToIso } = useMemo(
    () => getIstDateRangeUtcIso(payFromDate, payToDate),
    [payFromDate, payToDate],
  );

  const branchesQuery = useList('/api/v1/branches', {
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: roleAllowed,
  });

  const summaryQuery = useList('/api/v1/member-invoices/summary', {
    query: { branchId: effectiveBranchFilter || undefined },
    branchIdOverride: branchHeaderOverride,
    enabled: roleAllowed,
  });

  const invoicesQuery = useList('/api/v1/member-invoices', {
    query: {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      search: urlSearch.trim() || undefined,
      status: activeTab === 'invoices' && isInvoiceStatus(urlStatus) ? urlStatus : undefined,
      branchId: effectiveBranchFilter || undefined,
      dueFrom: dueFromIso,
      dueTo: dueToIso,
    },
    branchIdOverride: branchHeaderOverride,
    enabled: roleAllowed && activeTab === 'invoices',
  });

  const paymentsQuery = useList('/api/v1/member-payments', {
    query: {
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      search: urlSearch.trim() || undefined,
      status: activeTab === 'payments' && isPaymentStatus(urlStatus) ? urlStatus : undefined,
      method: urlMethod.trim() || undefined,
      branchId: effectiveBranchFilter || undefined,
      from: payFromIso,
      to: payToIso,
    },
    branchIdOverride: branchHeaderOverride,
    enabled: roleAllowed && activeTab === 'payments',
  });

  const branches: readonly BranchRecord[] = branchesQuery.data ?? [];
  const summary = summaryQuery.data;
  const summaryCurrency = summary?.currency ?? 'INR';

  const invoiceColumns: readonly DataTableColumn<MemberInvoiceRecord>[] = useMemo(
    () => [
      {
        key: 'invoiceNumber',
        header: 'Invoice #',
        render: (row) => <span className="font-semibold text-slate-900">{row.invoiceNumber}</span>,
      },
      {
        key: 'member',
        header: 'Member',
        render: (row) => (
          <div>
            <Link
              href={`/dashboard/members/${row.memberId}`}
              onClick={(event) => event.stopPropagation()}
              className="font-semibold text-teal-800 hover:underline"
            >
              {row.memberFirstName} {row.memberLastName}
            </Link>
            <p className="text-xs text-slate-500">{row.memberCode}</p>
          </div>
        ),
      },
      {
        key: 'planName',
        header: 'Plan',
        render: (row) => row.planName ?? '—',
      },
      {
        key: 'totalAmount',
        header: 'Amount',
        render: (row) => formatMoney(row.totalAmount, row.currency),
      },
      {
        key: 'amountPaid',
        header: 'Paid',
        render: (row) => formatMoney(row.amountPaid, row.currency),
      },
      {
        key: 'balanceDue',
        header: 'Balance',
        render: (row) => (
          <span className="font-medium text-slate-900">
            {formatMoney(row.balanceDue, row.currency)}
          </span>
        ),
      },
      {
        key: 'dueDate',
        header: 'Due date',
        render: (row) => formatDate(row.dueDate),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="invoice" status={row.status} />,
      },
      {
        key: 'issuedAt',
        header: 'Issued on',
        render: (row) => formatDate(row.issuedAt),
      },
    ],
    [],
  );

  const paymentColumns: readonly DataTableColumn<MemberPaymentRecord>[] = useMemo(
    () => [
      {
        key: 'date',
        header: 'Date',
        render: (row) => formatDateTime(row.paidAt ?? row.createdAt),
      },
      {
        key: 'invoiceNumber',
        header: 'Invoice #',
        render: (row) => <span className="font-semibold text-slate-900">{row.invoiceNumber}</span>,
      },
      {
        key: 'member',
        header: 'Member',
        render: (row) => (
          <div>
            <span className="font-medium text-slate-900">
              {row.memberFirstName} {row.memberLastName}
            </span>
            <p className="text-xs text-slate-500">{row.memberCode}</p>
          </div>
        ),
      },
      {
        key: 'amount',
        header: 'Amount',
        render: (row) => formatMoney(row.amount, row.currency),
      },
      {
        key: 'method',
        header: 'Method',
        render: (row) => formatPaymentMethodLabel(row.gateway),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="payment" status={row.status} />,
      },
      {
        key: 'reference',
        header: 'Reference',
        render: (row) => row.gatewayRef || '—',
      },
      {
        key: 'refunded',
        header: 'Refunded',
        render: (row) =>
          Number(row.refundedAmount) > 0 ? formatMoney(row.refundedAmount, row.currency) : '—',
      },
    ],
    [],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  const branchFilterControl = !isBranchScoped ? (
    <div className="w-full md:w-48">
      <label htmlFor={branchSelectId} className="mb-1 block text-xs font-medium text-slate-600">
        Branch
      </label>
      <Select
        id={branchSelectId}
        name="branch"
        value={effectiveBranchFilter}
        onChange={(e) => updateParams({ branch: e.target.value })}
      >
        <option value="">All branches</option>
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name}
          </option>
        ))}
      </Select>
    </div>
  ) : null;

  const tabs: TabDefinition[] = [
    {
      id: 'invoices',
      label: 'Invoices',
      content: (
        <div className="space-y-4">
          <search className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
              <div className="flex-1">
                <label
                  htmlFor={searchInputId}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Search invoices
                </label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  />
                  <Input
                    id={searchInputId}
                    name="search"
                    type="search"
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder="Invoice number, member name, or member code..."
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="pl-9"
                  />
                </div>
              </div>

              <div className="w-full lg:w-44">
                <label
                  htmlFor={statusSelectId}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Status
                </label>
                <Select
                  id={statusSelectId}
                  name="status"
                  value={isInvoiceStatus(urlStatus) ? urlStatus : ''}
                  onChange={(e) => updateParams({ status: e.target.value || null })}
                >
                  <option value="">All statuses</option>
                  {INVOICE_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="w-full lg:w-40">
                <label htmlFor={dueFromId} className="mb-1 block text-xs font-medium text-slate-600">
                  Due from
                </label>
                <Input
                  id={dueFromId}
                  name="dueFrom"
                  type="date"
                  value={dueFromDate}
                  onChange={(e) => updateParams({ dueFrom: e.target.value || null })}
                />
              </div>

              <div className="w-full lg:w-40">
                <label htmlFor={dueToId} className="mb-1 block text-xs font-medium text-slate-600">
                  Due to
                </label>
                <Input
                  id={dueToId}
                  name="dueTo"
                  type="date"
                  value={dueToDate}
                  onChange={(e) => updateParams({ dueTo: e.target.value || null })}
                />
              </div>

              {branchFilterControl}
            </div>
          </search>

          {invoicesQuery.error ? (
            <ErrorState
              message={invoicesQuery.error.message}
              onRetry={() => void invoicesQuery.refetch()}
            />
          ) : invoicesQuery.isLoading ? (
            <TableSkeleton rows={6} columns={9} />
          ) : (
            <>
              <DataTable
                caption="Member invoices"
                columns={invoiceColumns}
                rows={invoicesQuery.data?.items ?? []}
                getRowKey={(row) => row.id}
                onRowClick={(row) => setSelectedInvoiceId(row.id)}
                emptyTitle="No matching invoices"
                emptyDescription={
                  urlSearch || urlStatus || dueFromDate || dueToDate || effectiveBranchFilter
                    ? 'Try clearing search text or date filters.'
                    : 'Create your first invoice to start tracking payments.'
                }
              />
              {(invoicesQuery.data?.total ?? 0) > 0 ? (
                <Pagination
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={invoicesQuery.data?.total ?? 0}
                  onPageChange={(nextPage) => updateParams({ page: String(nextPage) }, false)}
                />
              ) : null}
            </>
          )}
        </div>
      ),
    },
    {
      id: 'payments',
      label: 'Payments',
      content: (
        <div className="space-y-4">
          <search className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
              <div className="flex-1">
                <label
                  htmlFor={`${searchInputId}-pay`}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Search payments
                </label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  />
                  <Input
                    id={`${searchInputId}-pay`}
                    name="search"
                    type="search"
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder="Invoice number, member name, code, or reference..."
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="pl-9"
                  />
                </div>
              </div>

              <div className="w-full lg:w-40">
                <label
                  htmlFor={`${statusSelectId}-pay`}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Status
                </label>
                <Select
                  id={`${statusSelectId}-pay`}
                  name="status"
                  value={isPaymentStatus(urlStatus) ? urlStatus : ''}
                  onChange={(e) => updateParams({ status: e.target.value || null })}
                >
                  <option value="">All statuses</option>
                  {PAYMENT_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="w-full lg:w-40">
                <label
                  htmlFor={methodSelectId}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Method
                </label>
                <Select
                  id={methodSelectId}
                  name="method"
                  value={urlMethod}
                  onChange={(e) => updateParams({ method: e.target.value || null })}
                >
                  <option value="">All methods</option>
                  {PAYMENT_METHOD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="w-full lg:w-36">
                <label htmlFor={payFromId} className="mb-1 block text-xs font-medium text-slate-600">
                  From
                </label>
                <Input
                  id={payFromId}
                  name="from"
                  type="date"
                  value={payFromDate}
                  onChange={(e) =>
                    updateParams({
                      from: e.target.value || null,
                      range: !e.target.value && !payToDate ? 'all' : null,
                    })
                  }
                />
              </div>

              <div className="w-full lg:w-36">
                <label htmlFor={payToId} className="mb-1 block text-xs font-medium text-slate-600">
                  To
                </label>
                <Input
                  id={payToId}
                  name="to"
                  type="date"
                  value={payToDate}
                  onChange={(e) =>
                    updateParams({
                      to: e.target.value || null,
                      range: !payFromDate && !e.target.value ? 'all' : null,
                    })
                  }
                />
              </div>

              {branchFilterControl}
            </div>
          </search>

          {paymentsQuery.error ? (
            <ErrorState
              message={paymentsQuery.error.message}
              onRetry={() => void paymentsQuery.refetch()}
            />
          ) : paymentsQuery.isLoading ? (
            <TableSkeleton rows={6} columns={8} />
          ) : (
            <>
              <DataTable
                caption="Member payments"
                columns={paymentColumns}
                rows={paymentsQuery.data?.items ?? []}
                getRowKey={(row) => row.id}
                onRowClick={(row) => setSelectedInvoiceId(row.memberInvoiceId)}
                emptyTitle="No matching payments"
                emptyDescription="Recorded staff payments will appear here."
              />
              {(paymentsQuery.data?.total ?? 0) > 0 ? (
                <Pagination
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={paymentsQuery.data?.total ?? 0}
                  onPageChange={(nextPage) => updateParams({ page: String(nextPage) }, false)}
                />
              ) : null}
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing"
        description="Manage member invoices, record manual payments, and process refunds."
        actions={
          canCreate ? (
            <Button onClick={() => setNewInvoiceOpen(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              New invoice
            </Button>
          ) : null
        }
      />

      {/* Summary bar */}
      {summaryQuery.error ? (
        <ErrorState
          message={summaryQuery.error.message}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : (
        <section aria-label="Monthly billing summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryMetricCard
            label="Billed this month"
            value={summary ? formatMoney(summary.totalBilledThisMonth, summaryCurrency) : '—'}
            isLoading={summaryQuery.isLoading}
          />
          <SummaryMetricCard
            label="Collected this month"
            value={summary ? formatMoney(summary.totalCollectedThisMonth, summaryCurrency) : '—'}
            isLoading={summaryQuery.isLoading}
          />
          <SummaryMetricCard
            label="Outstanding"
            value={summary ? formatMoney(summary.totalOutstanding, summaryCurrency) : '—'}
            isLoading={summaryQuery.isLoading}
          />
          <SummaryMetricCard
            label="Overdue"
            value={summary ? formatMoney(summary.overdueAmount, summaryCurrency) : '—'}
            subtext={
              summary
                ? `${summary.overdueCount} ${summary.overdueCount === 1 ? 'invoice' : 'invoices'}`
                : undefined
            }
            tone={summary && summary.overdueCount > 0 ? 'danger' : 'default'}
            isLoading={summaryQuery.isLoading}
          />
        </section>
      )}

      <Tabs
        ariaLabel="Billing sections"
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(nextTab) => {
          updateParams({
            tab: nextTab === 'invoices' ? null : nextTab,
            status: null,
            method: null,
          });
        }}
      />

      {canCreate ? (
        <InvoiceFormSheet open={newInvoiceOpen} onOpenChange={setNewInvoiceOpen} />
      ) : null}

      {selectedInvoiceId ? (
        <InvoiceDrawer
          open={Boolean(selectedInvoiceId)}
          invoiceId={selectedInvoiceId}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setSelectedInvoiceId(null);
          }}
        />
      ) : null}
    </div>
  );
}

export default function BillingPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading billing..." />}>
      <BillingPageContent />
    </Suspense>
  );
}

