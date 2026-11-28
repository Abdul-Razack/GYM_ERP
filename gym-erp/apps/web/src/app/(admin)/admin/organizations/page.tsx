'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { OrganizationDetailDrawer } from '@/components/admin/organization-detail-drawer';
import { OrganizationFormDialog } from '@/components/admin/organization-form-dialog';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDate } from '@/lib/format';

type AdminOrganizationRow = ApiSchemas['AdminOrganizationViewDto'];

const PAGE_SIZE = 20;

const ORG_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

function AdminOrganizationsContent() {
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [formOpen, setFormOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<AdminOrganizationRow | null>(null);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);

  const statusQuery =
    urlState.status === 'ACTIVE' ||
    urlState.status === 'SUSPENDED' ||
    urlState.status === 'CANCELLED'
      ? urlState.status
      : undefined;

  const orgsQuery = useList('/api/v1/organizations', {
    skipTenantHeaders: true,
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      status: statusQuery,
    },
  });

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: ORG_STATUS_OPTIONS,
      },
    ],
    [],
  );

  const columns: readonly DataTableColumn<AdminOrganizationRow>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Name',
        isRowHeader: true,
        render: (row) => (
          <div>
            <p className="font-semibold text-teal-800">{row.name}</p>
            <p className="text-xs text-slate-500">{row.slug}</p>
          </div>
        ),
      },
      {
        key: 'email',
        header: 'Email',
        render: (row) => <span className="text-slate-700">{row.email}</span>,
      },
      {
        key: 'gymCount',
        header: 'Gyms',
        render: (row) => <span>{row.gymCount}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="organization" status={row.status} />,
      },
      {
        key: 'createdAt',
        header: 'Created on',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-700">{formatDate(row.createdAt)}</span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        render: (row) => (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={(event) => {
              event.stopPropagation();
              setEditingOrg(row);
              setFormOpen(true);
            }}
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
            Edit
          </Button>
        ),
      },
    ],
    [],
  );

  const selectedOrg = useMemo(
    () => (orgsQuery.data?.items ?? []).find((item) => item.id === selectedOrgId) ?? null,
    [orgsQuery.data?.items, selectedOrgId],
  );

  return (
    <>
      <ListPage
        title="Organizations"
        description="Manage franchise and gym owner organizations across the platform."
        headerActions={
          <Button
            type="button"
            onClick={() => {
              setEditingOrg(null);
              setFormOpen(true);
            }}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            Add organization
          </Button>
        }
        searchLabel="Search organizations"
        searchPlaceholder="Search by name, slug, or email..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Platform organizations directory"
        columns={columns}
        rows={orgsQuery.data?.items ?? []}
        total={orgsQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        onRowClick={(row) => setSelectedOrgId(row.id)}
        isLoading={orgsQuery.isLoading}
        isFetching={orgsQuery.isFetching && !orgsQuery.isLoading}
        errorMessage={orgsQuery.error?.message ?? null}
        onRetry={() => void orgsQuery.refetch()}
        emptyTitle="No matching organizations"
        emptyDescription="Add an organization or adjust your filters."
      />

      <OrganizationFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        organization={editingOrg}
      />

      <OrganizationDetailDrawer
        organization={selectedOrg}
        open={Boolean(selectedOrg)}
        onOpenChange={(open) => {
          if (!open) setSelectedOrgId(null);
        }}
        onEditClick={(org) => {
          setEditingOrg(org);
          setFormOpen(true);
        }}
        onStatusUpdated={() => {
          void orgsQuery.refetch();
        }}
      />
    </>
  );
}

export default function AdminOrganizationsPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading organizations..." />}>
      <AdminOrganizationsContent />
    </Suspense>
  );
}

