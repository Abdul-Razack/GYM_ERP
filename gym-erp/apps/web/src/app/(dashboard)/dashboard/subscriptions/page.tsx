'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { SubscriptionDetailDrawer } from '@/components/subscriptions/subscription-detail-drawer';
import { SubscriptionFormDialog } from '@/components/subscriptions/subscription-form-dialog';
import { InvoiceFormSheet } from '@/components/billing/invoice-form-sheet';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canAccessSubscriptionsScreen,
  canCreateOrFreezeSubscriptions,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate } from '@/lib/format';

type SubscriptionRecord = ApiSchemas['SubscriptionViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];
type PlanRecord = ApiSchemas['PlanViewDto'];

const PAGE_SIZE = 20;

const SUBSCRIPTION_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

type SubscriptionStatusValue = (typeof SUBSCRIPTION_STATUS_OPTIONS)[number]['value'];

function isSubscriptionStatus(val: string): val is SubscriptionStatusValue {
  return SUBSCRIPTION_STATUS_OPTIONS.some((opt) => opt.value === val);
}

function SubscriptionsListContent() {
  const router = useRouter();
  const { activeGym, activeBranchId, isBranchScoped } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedSubscriptionId, setSelectedSubscriptionId] = useState<string | null>(null);
  const [invoiceDraftSub, setInvoiceDraftSub] = useState<SubscriptionRecord | null>(null);

  const roleAllowed = canAccessSubscriptionsScreen(activeGym?.role);
  const canCreate = canCreateOrFreezeSubscriptions(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const effectiveBranchFilter = isBranchScoped
    ? (activeGym?.branchId ?? '')
    : urlState.hasBranchParam
      ? urlState.branch
      : (activeBranchId ?? '');

  const branchHeaderOverride = isBranchScoped
    ? (activeGym?.branchId ?? null)
    : urlState.hasBranchParam
      ? urlState.branch || null
      : undefined;

  const statusQuery = isSubscriptionStatus(urlState.status) ? urlState.status : undefined;

  const subscriptionsQuery = useList('/api/v1/subscriptions', {
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      status: statusQuery,
      planId: urlState.plan || undefined,
      branchId: effectiveBranchFilter || undefined,
    },
    branchIdOverride: branchHeaderOverride,
    enabled: roleAllowed,
  });

  const branchesQuery = useList('/api/v1/branches', {
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: roleAllowed,
  });

  const plansQuery = useList('/api/v1/plans', {
    query: { limit: 100, offset: 0 },
    enabled: roleAllowed,
  });

  const branches: readonly BranchRecord[] = useMemo(
    () => branchesQuery.data ?? [],
    [branchesQuery.data],
  );
  const plans: readonly PlanRecord[] = useMemo(
    () => plansQuery.data?.items ?? [],
    [plansQuery.data?.items],
  );

  const branchNameById = useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch.name])),
    [branches],
  );

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: SUBSCRIPTION_STATUS_OPTIONS,
      },
      {
        paramKey: 'plan',
        label: 'Plan',
        allLabel: 'All plans',
        options: plans.map((plan) => ({ value: plan.id, label: plan.name })),
      },
      {
        paramKey: 'branch',
        label: 'Branch',
        allLabel: 'All branches',
        options: branches.map((branch) => ({ value: branch.id, label: branch.name })),
        hidden: isBranchScoped,
        lockedValue: isBranchScoped ? (activeGym?.branchId ?? '') : effectiveBranchFilter,
      },
    ],
    [activeGym?.branchId, branches, effectiveBranchFilter, isBranchScoped, plans],
  );

  const columns: readonly DataTableColumn<SubscriptionRecord>[] = useMemo(
    () => [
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
        key: 'plan',
        header: 'Plan',
        render: (row) => `${row.planName} — ${row.planVersionName}`,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="subscription" status={row.status} />,
      },
      {
        key: 'startDate',
        header: 'Start date',
        render: (row) => formatDate(row.startDate),
      },
      {
        key: 'endDate',
        header: 'End date',
        render: (row) => formatDate(row.endDate),
      },
      {
        key: 'frozenDays',
        header: 'Frozen days',
        render: (row) => `${row.frozenDaysUsed} / ${row.maxFreezeDays} d`,
      },
      {
        key: 'branch',
        header: 'Branch',
        render: (row) =>
          row.branchId ? (branchNameById.get(row.branchId) ?? 'Assigned branch') : 'Unassigned',
      },
    ],
    [branchNameById],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  return (
    <>
      <ListPage
        title="Subscriptions"
        description="Track active memberships, add new subscriptions, and manage freeze windows."
        headerActions={
          canCreate ? (
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add subscription
            </Button>
          ) : null
        }
        searchLabel="Search subscriptions"
        searchPlaceholder="Search by member name, phone, or member code..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Member subscriptions list"
        columns={columns}
        rows={subscriptionsQuery.data?.items ?? []}
        total={subscriptionsQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        onRowClick={(row) => setSelectedSubscriptionId(row.id)}
        isLoading={subscriptionsQuery.isLoading}
        isFetching={subscriptionsQuery.isFetching && !subscriptionsQuery.isLoading}
        errorMessage={subscriptionsQuery.error?.message ?? null}
        onRetry={() => void subscriptionsQuery.refetch()}
        emptyTitle="No matching subscriptions"
        emptyDescription={
          urlState.search || urlState.status || urlState.plan || effectiveBranchFilter
            ? 'Try clearing your search or changing filters.'
            : 'Assign a membership plan to get started.'
        }
      />

      {canCreate ? (
        <>
          <SubscriptionFormDialog
            open={formOpen}
            onOpenChange={setFormOpen}
            branches={branches}
            isBranchScoped={isBranchScoped}
            scopedBranchId={activeGym.branchId}
            defaultBranchId={effectiveBranchFilter || null}
            onCreateInvoice={(saved) => setInvoiceDraftSub(saved)}
          />
          <InvoiceFormSheet
            open={Boolean(invoiceDraftSub)}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setInvoiceDraftSub(null);
            }}
            defaultMemberId={invoiceDraftSub?.memberId ?? null}
            defaultSubscriptionId={invoiceDraftSub?.id ?? null}
          />
        </>
      ) : null}

      <SubscriptionDetailDrawer
        open={Boolean(selectedSubscriptionId)}
        subscriptionId={selectedSubscriptionId}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setSelectedSubscriptionId(null);
        }}
        branches={branches}
      />
    </>
  );
}

export default function SubscriptionsPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading subscriptions..." />}>
      <SubscriptionsListContent />
    </Suspense>
  );
}

