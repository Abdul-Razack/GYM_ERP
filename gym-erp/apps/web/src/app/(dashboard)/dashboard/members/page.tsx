'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { MemberFormDialog } from '@/components/members/member-form-dialog';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessMembersScreen, canManageMembers } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate, formatPhone } from '@/lib/format';

type MemberRecord = ApiSchemas['MemberViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];

const PAGE_SIZE = 20;

const STATUS_FILTER_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;

function MembersListContent() {
  const router = useRouter();
  const { activeGym, activeBranchId, isBranchScoped } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [formOpen, setFormOpen] = useState(false);

  const roleAllowed = canAccessMembersScreen(activeGym?.role);
  const canCreateOrEdit = canManageMembers(activeGym?.role);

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

  const statusQuery =
    urlState.status === 'ACTIVE' ||
    urlState.status === 'INACTIVE' ||
    urlState.status === 'SUSPENDED'
      ? urlState.status
      : undefined;

  const membersQuery = useList('/api/v1/members', {
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      status: statusQuery,
      branchId: effectiveBranchFilter || undefined,
    },
    branchIdOverride: branchHeaderOverride,
    enabled: roleAllowed,
  });

  const branchesQuery = useList('/api/v1/branches', {
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: roleAllowed,
  });

  const branches: readonly BranchRecord[] = useMemo(
    () => branchesQuery.data ?? [],
    [branchesQuery.data],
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
        options: STATUS_FILTER_OPTIONS,
      },
      {
        paramKey: 'branch',
        label: 'Branch',
        allLabel: 'All branches',
        options: branches.map((b) => ({ value: b.id, label: b.name })),
        hidden: isBranchScoped,
        lockedValue: isBranchScoped ? (activeGym?.branchId ?? '') : effectiveBranchFilter,
      },
    ],
    [activeGym?.branchId, branches, effectiveBranchFilter, isBranchScoped],
  );

  const columns: readonly DataTableColumn<MemberRecord>[] = useMemo(
    () => [
      {
        key: 'memberCode',
        header: 'Member code',
        render: (row) => (
          <Link
            href={`/dashboard/members/${row.id}`}
            className="font-semibold text-teal-800 hover:underline"
          >
            {row.memberCode}
          </Link>
        ),
      },
      {
        key: 'name',
        header: 'Name',
        render: (row) => `${row.firstName} ${row.lastName}`,
      },
      {
        key: 'phone',
        header: 'Phone',
        render: (row) => formatPhone(row.phone),
      },
      {
        key: 'branch',
        header: 'Branch',
        render: (row) =>
          row.branchId ? (branchNameById.get(row.branchId) ?? 'Assigned branch') : 'Unassigned',
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="member" status={row.status} />,
      },
      {
        key: 'plan',
        header: 'Plan',
        render: (row) =>
          (row.activeSubscriptionStatus === 'ACTIVE' || row.activeSubscriptionStatus === 'PAUSED') &&
          row.activePlanName
            ? row.activePlanName
            : '—',
      },
      {
        key: 'expiresOn',
        header: 'Expires on',
        render: (row) =>
          (row.activeSubscriptionStatus === 'ACTIVE' || row.activeSubscriptionStatus === 'PAUSED') &&
          row.activeEndDate
            ? formatDate(row.activeEndDate)
            : '—',
      },
      {
        key: 'joinedAt',
        header: 'Joined on',
        render: (row) => formatDate(row.joinedAt),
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
        title="Members"
        description="Search members, filter by status or branch, and open member profiles."
        headerActions={
          canCreateOrEdit ? (
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add member
            </Button>
          ) : null
        }
        searchLabel="Search members"
        searchPlaceholder="Search by name, phone, or member code..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym members directory"
        columns={columns}
        rows={membersQuery.data?.items ?? []}
        total={membersQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        onRowClick={(row) => router.push(`/dashboard/members/${row.id}`)}
        isLoading={membersQuery.isLoading}
        isFetching={membersQuery.isFetching && !membersQuery.isLoading}
        errorMessage={membersQuery.error?.message ?? null}
        onRetry={() => void membersQuery.refetch()}
        emptyTitle="No matching members"
        emptyDescription={
          urlState.search || urlState.status || effectiveBranchFilter
            ? 'Try clearing your search or changing filters.'
            : 'Add your first gym member to get started.'
        }
      />

      {canCreateOrEdit ? (
        <MemberFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          branches={branches}
          isBranchScoped={isBranchScoped}
          scopedBranchId={activeGym.branchId}
          defaultBranchId={effectiveBranchFilter || null}
        />
      ) : null}
    </>
  );
}

export default function MembersPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading members..." />}>
      <MembersListContent />
    </Suspense>
  );
}

