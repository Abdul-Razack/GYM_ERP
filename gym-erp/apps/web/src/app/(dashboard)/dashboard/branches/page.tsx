'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { BranchFormDialog } from '@/components/branches/branch-form-dialog';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { type DataTableColumn } from '@/components/shared/data-table';
import {
  ListPage,
  useListUrlState,
  type ListFilterConfig,
} from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canAccessBranchesScreen,
  canDeleteBranches,
  canManageBranches,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate, formatPhone } from '@/lib/format';

type BranchRecord = ApiSchemas['BranchViewDto'];
type BranchStatus = BranchRecord['status'];

const PAGE_SIZE = 20;

const BRANCH_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;

function BranchesListContent() {
  const router = useRouter();
  const { activeGym, isBranchScoped } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);

  const [formOpen, setFormOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchRecord | null>(null);
  const [branchToDelete, setBranchToDelete] = useState<BranchRecord | null>(null);
  const [deleteErrorBanner, setDeleteErrorBanner] = useState<string | null>(null);

  const roleAllowed = canAccessBranchesScreen(activeGym?.role);
  const canManage = canManageBranches(activeGym?.role, isBranchScoped);
  const canDelete = canDeleteBranches(activeGym?.role, isBranchScoped);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const statusFilter =
    urlState.status === 'ACTIVE' ||
    urlState.status === 'INACTIVE' ||
    urlState.status === 'SUSPENDED'
      ? (urlState.status as BranchStatus)
      : undefined;

  const branchesQuery = useList('/api/v1/branches', {
    query: {
      search: urlState.search.trim() || undefined,
      status: statusFilter,
    },
    enabled: roleAllowed,
  });

  const deleteMutation = useMutate<string, ApiSchemas['DeleteBranchResponseDto']>({
    invalidateKeys: [['/api/v1/branches'], ['branches']],
    successMessage: 'Branch deleted.',
    errorMessage: (error) =>
      error.status === 409 || error.status === 422
        ? 'This branch has members or records and cannot be deleted. Mark it inactive instead.'
        : error.message,
    mutationFn: (branchId) =>
      typedApiRequest('/api/v1/branches/{branchId}', {
        method: 'delete',
        params: { branchId },
      }),
    onSuccess: () => {
      setDeleteErrorBanner(null);
    },
    onError: (error) => {
      const msg =
        error.status === 409 || error.status === 422
          ? 'This branch has members or records and cannot be deleted. Mark it inactive instead.'
          : error.message;
      setDeleteErrorBanner(msg);
    },
  });

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: BRANCH_STATUS_OPTIONS,
      },
    ],
    [],
  );

  const allBranches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);
  const pagedBranches = useMemo(() => {
    const start = (urlState.page - 1) * PAGE_SIZE;
    return allBranches.slice(start, start + PAGE_SIZE);
  }, [allBranches, urlState.page]);

  const columns: readonly DataTableColumn<BranchRecord>[] = useMemo(() => {
    const base: DataTableColumn<BranchRecord>[] = [
      {
        key: 'name',
        header: 'Name',
        isRowHeader: true,
        render: (row) => <span className="font-semibold text-slate-900">{row.name}</span>,
      },
      {
        key: 'address',
        header: 'Address',
        render: (row) => <span className="text-slate-700">{row.address || '—'}</span>,
      },
      {
        key: 'phone',
        header: 'Phone',
        render: (row) => <span className="text-slate-700">{formatPhone(row.phone)}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="branch" status={row.status} />,
      },
      {
        key: 'members',
        header: 'Members',
        render: (row) => <span className="font-medium text-slate-900">{row.memberCount}</span>,
      },
      {
        key: 'staff',
        header: 'Staff',
        render: (row) => <span className="font-medium text-slate-900">{row.staffCount}</span>,
      },
      {
        key: 'createdAt',
        header: 'Created on',
        render: (row) => formatDate(row.createdAt),
      },
    ];

    if (canManage || canDelete) {
      base.push({
        key: 'actions',
        header: 'Actions',
        render: (row) => (
          <div className="flex items-center justify-end gap-2">
            {canManage ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Edit ${row.name}`}
                onClick={() => {
                  setDeleteErrorBanner(null);
                  setEditingBranch(row);
                  setFormOpen(true);
                }}
              >
                Edit
              </Button>
            ) : null}
            {canDelete ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                aria-label={`Delete ${row.name}`}
                onClick={() => {
                  setDeleteErrorBanner(null);
                  setBranchToDelete(row);
                }}
              >
                Delete
              </Button>
            ) : null}
          </div>
        ),
      });
    }

    return base;
  }, [canDelete, canManage]);

  if (!activeGym) {
    return <ListPageSkeleton label="Loading active gym..." />;
  }

  if (!roleAllowed) {
    return <ListPageSkeleton label="Redirecting..." />;
  }

  return (
    <>
      {deleteErrorBanner ? (
        <div
          role="alert"
          className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{deleteErrorBanner}</span>
          <button
            type="button"
            className="text-xs font-medium underline hover:no-underline cursor-pointer"
            onClick={() => setDeleteErrorBanner(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <ListPage
        title="Branches"
        description={
          isBranchScoped
            ? 'Viewing your assigned branch location and member counts.'
            : 'Manage physical gym locations, contact details, and operating status.'
        }
        headerActions={
          canManage ? (
            <Button
              type="button"
              onClick={() => {
                setDeleteErrorBanner(null);
                setEditingBranch(null);
                setFormOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add branch
            </Button>
          ) : null
        }
        searchPlaceholder="Search branches by name, address, or phone..."
        searchLabel="Search branches"
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym branches"
        columns={columns}
        rows={pagedBranches}
        total={allBranches.length}
        getRowKey={(row) => row.id}
        isLoading={branchesQuery.isLoading}
        isFetching={branchesQuery.isFetching && !branchesQuery.isLoading}
        errorMessage={branchesQuery.error?.message}
        onRetry={() => void branchesQuery.refetch()}
        emptyTitle="No branches match your filters"
        emptyDescription={
          canManage
            ? 'Add a new branch or clear your search filter.'
            : 'No branches were found for this filter.'
        }
      />

      <BranchFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditingBranch(null);
        }}
        branch={editingBranch}
      />

      <ConfirmDialog
        open={Boolean(branchToDelete)}
        title={`Delete ${branchToDelete?.name ?? 'branch'}?`}
        description="This permanently deletes the branch if it has no members or records attached."
        confirmLabel="Delete branch"
        destructive
        confirmDisabled={deleteMutation.isPending}
        onCancel={() => setBranchToDelete(null)}
        onConfirm={() => {
          const target = branchToDelete;
          setBranchToDelete(null);
          if (!target) return;
          deleteMutation.mutate(target.id);
        }}
      />
    </>
  );
}

export default function BranchesPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading branches..." />}>
      <BranchesListContent />
    </Suspense>
  );
}
