'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDateTime } from '@/lib/format';

type ProviderRow = ApiSchemas['AdminProviderConnectionViewDto'];
type AdminContentCheckResult = ApiSchemas['AdminContentCheckResultDto'];

const PAGE_SIZE = 20;

const PROVIDER_STATUS_OPTIONS = [
  { value: 'CONNECTED', label: 'Connected' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'ERROR', label: 'Error' },
  { value: 'DISCONNECTED', label: 'Disconnected' },
] as const;

const PROVIDER_TYPE_OPTIONS = [
  { value: 'NEON', label: 'Neon' },
  { value: 'SANITY', label: 'Sanity' },
] as const;

function AdminProvidersContent() {
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [contentCheckResults, setContentCheckResults] = useState<
    Record<string, AdminContentCheckResult>
  >({});

  const statusQuery =
    urlState.status === 'CONNECTED' ||
    urlState.status === 'PENDING' ||
    urlState.status === 'ERROR' ||
    urlState.status === 'DISCONNECTED'
      ? urlState.status
      : undefined;

  const providerTypeQuery =
    urlState.role === 'NEON' || urlState.role === 'SANITY' ? urlState.role : undefined;

  const providersQuery = useList('/api/v1/providers/admin', {
    skipTenantHeaders: true,
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      status: statusQuery,
      providerType: providerTypeQuery,
    },
  });

  const testMutation = useMutate<string, ProviderRow>({
    mutationFn: (connectionId) =>
      typedApiRequest('/api/v1/providers/admin/{connectionId}/test', {
        method: 'post',
        params: { connectionId },
        skipTenantHeaders: true,
      }),
    invalidateKeys: [['/api/v1/providers/admin'], ['/api/v1/platform/overview']],
    successMessage: (updated) =>
      `${updated.gymName} (${updated.providerType}) status: ${updated.status}.`,
    onSuccess: () => setTestingId(null),
    onError: () => setTestingId(null),
  });

  const contentCheckMutation = useMutate<string, AdminContentCheckResult>({
    mutationFn: (connectionId) =>
      typedApiRequest('/api/v1/providers/admin/{connectionId}/content-check', {
        method: 'post',
        params: { connectionId },
        skipTenantHeaders: true,
      }),
    successMessage: (result) =>
      result.status === 'WORKING'
        ? 'Content check passed.'
        : 'Content check failed. Review connection status.',
    onSuccess: (result) => {
      setCheckingId(null);
      setContentCheckResults((prev) => ({ ...prev, [result.connectionId]: result }));
    },
    onError: () => {
      setCheckingId(null);
    },
  });

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: PROVIDER_STATUS_OPTIONS,
      },
      {
        paramKey: 'role',
        label: 'Provider',
        allLabel: 'All providers',
        options: PROVIDER_TYPE_OPTIONS,
      },
    ],
    [],
  );

  const columns: readonly DataTableColumn<ProviderRow>[] = useMemo(
    () => [
      {
        key: 'gymName',
        header: 'Gym',
        isRowHeader: true,
        render: (row) => (
          <div>
            <p className="font-semibold text-slate-900">{row.gymName}</p>
            <p className="text-xs text-slate-500">{row.gymSlug}</p>
          </div>
        ),
      },
      {
        key: 'providerType',
        header: 'Provider',
        render: (row) => (
          <span className="font-medium text-slate-800">
            {row.providerType === 'NEON' ? 'Neon' : 'Sanity'}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="provider" status={row.status} />,
      },
      {
        key: 'lastTestedAt',
        header: 'Last tested',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-700">
            {formatDateTime(row.lastTestedAt)}
          </span>
        ),
      },
      {
        key: 'lastErrorMessage',
        header: 'Last error',
        render: (row) => (
          <span className="block max-w-xs truncate text-xs text-slate-600">
            {row.lastErrorMessage ?? '—'}
          </span>
        ),
      },
      {
        key: 'contentCheck',
        header: 'Content check',
        render: (row) => {
          if (row.providerType !== 'SANITY') {
            return <span className="text-xs text-slate-400">—</span>;
          }
          const result = contentCheckResults[row.id];
          if (!result) {
            return <span className="text-xs text-slate-500">Not checked</span>;
          }
          return (
            <div className="space-y-1">
              <Badge variant={result.status === 'WORKING' ? 'success' : 'danger'}>
                {result.status === 'WORKING' ? 'Working' : 'Not working'}
              </Badge>
              {result.message ? (
                <p className="max-w-xs text-xs text-slate-600">{result.message}</p>
              ) : null}
            </div>
          );
        },
      },
      {
        key: 'actions',
        header: 'Actions',
        render: (row) => (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testingId === row.id}
              onClick={(event) => {
                event.stopPropagation();
                setTestingId(row.id);
                void testMutation.mutate(row.id);
              }}
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              {testingId === row.id ? 'Testing...' : 'Test connection'}
            </Button>
            {row.providerType === 'SANITY' ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={checkingId === row.id}
                onClick={(event) => {
                  event.stopPropagation();
                  setCheckingId(row.id);
                  void contentCheckMutation.mutate(row.id);
                }}
              >
                <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                {checkingId === row.id ? 'Checking...' : 'Content check'}
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [checkingId, contentCheckMutation, contentCheckResults, testMutation, testingId],
  );

  return (
    <div className="space-y-4">
      <ListPage
        title="Providers"
        description="Read-only metadata view of external provider connections across gyms."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Platform provider connections"
        columns={columns}
        rows={providersQuery.data?.items ?? []}
        total={providersQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        isLoading={providersQuery.isLoading}
        isFetching={providersQuery.isFetching && !providersQuery.isLoading}
        errorMessage={providersQuery.error?.message ?? null}
        onRetry={() => void providersQuery.refetch()}
        emptyTitle="No provider connections found"
        emptyDescription="Provider connections appear here once a gym configures Neon or Sanity."
      />

      <div
        role="note"
        className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-sm text-teal-950"
      >
        Connections are verified and used for content only. Automatic setup is not enabled yet.
      </div>
    </div>
  );
}

export default function AdminProvidersPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading provider connections..." />}>
      <AdminProvidersContent />
    </Suspense>
  );
}
