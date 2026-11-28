'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { GymCreateDialog } from '@/components/admin/gym-create-dialog';
import { GymDetailDrawer } from '@/components/admin/gym-detail-drawer';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDate, formatDateTime } from '@/lib/format';

type AdminGymRow = ApiSchemas['AdminGymViewDto'];

const PAGE_SIZE = 20;

const GYM_STATUS_OPTIONS = [
  { value: 'TRIAL', label: 'Trial' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

function AdminGymsContent() {
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedGymId, setSelectedGymId] = useState<string | null>(null);

  const statusQuery =
    urlState.status === 'TRIAL' ||
    urlState.status === 'ACTIVE' ||
    urlState.status === 'SUSPENDED' ||
    urlState.status === 'CANCELLED'
      ? urlState.status
      : undefined;

  const gymsQuery = useList('/api/v1/gyms', {
    skipTenantHeaders: true,
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      status: statusQuery,
      organizationId: urlState.organization || undefined,
    },
  });

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: GYM_STATUS_OPTIONS,
      },
    ],
    [],
  );

  const columns: readonly DataTableColumn<AdminGymRow>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Gym',
        isRowHeader: true,
        render: (row) => (
          <div>
            <p className="font-semibold text-teal-800">{row.name}</p>
            <p className="text-xs text-slate-500">{row.slug}</p>
          </div>
        ),
      },
      {
        key: 'organizationName',
        header: 'Organization',
        render: (row) => <span className="text-slate-800">{row.organizationName}</span>,
      },
      {
        key: 'owner',
        header: 'Owner',
        render: (row) => (
          <div>
            <p className="font-medium text-slate-900">{row.ownerName ?? 'Unassigned'}</p>
            <p className="text-xs text-slate-500">{row.ownerEmail ?? '—'}</p>
          </div>
        ),
      },
      {
        key: 'branchCount',
        header: 'Branches',
        render: (row) => <span>{row.branchCount}</span>,
      },
      {
        key: 'memberCount',
        header: 'Members',
        render: (row) => <span>{row.memberCount}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="gym" status={row.status} />,
      },
      {
        key: 'createdAt',
        header: 'Created on',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-700">{formatDate(row.createdAt)}</span>
        ),
      },
      {
        key: 'lastActivityAt',
        header: 'Last activity',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-700">
            {formatDateTime(row.lastActivityAt)}
          </span>
        ),
      },
    ],
    [],
  );

  const selectedGym = useMemo(
    () => (gymsQuery.data?.items ?? []).find((item) => item.id === selectedGymId) ?? null,
    [gymsQuery.data?.items, selectedGymId],
  );

  return (
    <>
      <ListPage
        title="Gyms"
        description="Manage platform gyms, statuses, and owner provisioning."
        headerActions={
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            Create gym
          </Button>
        }
        searchLabel="Search gyms"
        searchPlaceholder="Search by gym name, organization, or owner email..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Platform gyms directory"
        columns={columns}
        rows={gymsQuery.data?.items ?? []}
        total={gymsQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        onRowClick={(row) => setSelectedGymId(row.id)}
        isLoading={gymsQuery.isLoading}
        isFetching={gymsQuery.isFetching && !gymsQuery.isLoading}
        errorMessage={gymsQuery.error?.message ?? null}
        onRetry={() => void gymsQuery.refetch()}
        emptyTitle="No matching gyms"
        emptyDescription="Try clearing your search/status filters or create a new gym."
      />

      <GymCreateDialog open={createOpen} onOpenChange={setCreateOpen} />

      <GymDetailDrawer
        gym={selectedGym}
        open={Boolean(selectedGym)}
        onOpenChange={(open) => {
          if (!open) setSelectedGymId(null);
        }}
        onStatusUpdated={() => {
          void gymsQuery.refetch();
        }}
      />
    </>
  );
}

export default function AdminGymsPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading gyms..." />}>
      <AdminGymsContent />
    </Suspense>
  );
}

