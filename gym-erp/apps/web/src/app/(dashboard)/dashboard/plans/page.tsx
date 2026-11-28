'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { PlanFormDialog, pickCurrentPlanVersion } from '@/components/plans/plan-form-dialog';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessPlansScreen, canManagePlans } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate, formatMoney } from '@/lib/format';

type PlanRecord = ApiSchemas['PlanViewDto'];

const PAGE_SIZE = 20;

const PLAN_STATUS_FILTER_OPTIONS = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
] as const;

function PlansListContent() {
  const router = useRouter();
  const { activeGym, isBranchScoped } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [formOpen, setFormOpen] = useState(false);

  const roleAllowed = canAccessPlansScreen(activeGym?.role);
  const canCreateOrEdit = canManagePlans(activeGym?.role, isBranchScoped);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const isActiveQuery =
    urlState.status === 'true' ? true : urlState.status === 'false' ? false : undefined;

  const plansQuery = useList('/api/v1/plans', {
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      isActive: isActiveQuery,
    },
    enabled: roleAllowed,
  });

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All plans',
        options: PLAN_STATUS_FILTER_OPTIONS,
      },
    ],
    [],
  );

  const columns: readonly DataTableColumn<PlanRecord>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Name',
        render: (row) => (
          <div>
            <Link
              href={`/dashboard/plans/${row.id}`}
              className="font-semibold text-teal-800 hover:underline"
            >
              {row.name}
            </Link>
            <p className="text-xs text-slate-500">{row.code}</p>
          </div>
        ),
      },
      {
        key: 'durationDays',
        header: 'Duration (days)',
        render: (row) => {
          const current = pickCurrentPlanVersion(row);
          return current ? `${current.durationDays} days` : '—';
        },
      },
      {
        key: 'price',
        header: 'Price',
        render: (row) => {
          const current = pickCurrentPlanVersion(row);
          return current ? formatMoney(current.price, current.currency) : '—';
        },
      },
      {
        key: 'maxFreezeDays',
        header: 'Max freeze days',
        render: (row) => {
          const current = pickCurrentPlanVersion(row);
          return current ? `${current.maxFreezeDays} days` : '—';
        },
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => (
          <Badge variant={row.isActive ? 'success' : 'neutral'}>
            {row.isActive ? 'Active' : 'Inactive'}
          </Badge>
        ),
      },
      {
        key: 'currentVersion',
        header: 'Current version',
        render: (row) => {
          const current = pickCurrentPlanVersion(row);
          return current ? `v${current.version}` : '—';
        },
      },
      {
        key: 'updatedAt',
        header: 'Updated on',
        render: (row) => formatDate(row.updatedAt),
      },
    ],
    [],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  return (
    <>
      <ListPage
        title="Membership plans"
        description="Manage plan tiers, billing durations, prices, and freeze allowances."
        headerActions={
          canCreateOrEdit ? (
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add plan
            </Button>
          ) : null
        }
        searchLabel="Search plans"
        searchPlaceholder="Search by plan name or code..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym membership plans"
        columns={columns}
        rows={plansQuery.data?.items ?? []}
        total={plansQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        onRowClick={(row) => router.push(`/dashboard/plans/${row.id}`)}
        isLoading={plansQuery.isLoading}
        isFetching={plansQuery.isFetching && !plansQuery.isLoading}
        errorMessage={plansQuery.error?.message ?? null}
        onRetry={() => void plansQuery.refetch()}
        emptyTitle="No matching plans"
        emptyDescription={
          urlState.search || urlState.status
            ? 'Try clearing your search or status filter.'
            : 'Add your first membership plan to get started.'
        }
      />

      {canCreateOrEdit ? <PlanFormDialog open={formOpen} onOpenChange={setFormOpen} /> : null}
    </>
  );
}

export default function PlansPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading membership plans..." />}>
      <PlansListContent />
    </Suspense>
  );
}

