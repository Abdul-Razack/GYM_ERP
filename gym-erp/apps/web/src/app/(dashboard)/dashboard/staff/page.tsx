'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { type DataTableColumn } from '@/components/shared/data-table';
import {
  ListPage,
  useListUrlState,
  type ListFilterConfig,
} from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import {
  StaffAccessDialog,
  type StaffAccessTarget,
} from '@/components/staff/staff-access-dialog';
import { type AssignableStaffRole } from '@/components/staff/staff-access-fields';
import { StaffAddDialog } from '@/components/staff/staff-add-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessStaffScreen, canManageStaff } from '@/lib/auth/role-policy';
import { useActiveGym, useSession } from '@/lib/auth/session-context';
import { formatDate } from '@/lib/format';

type GymAccessRecord = ApiSchemas['GymAccessViewDto'];
type RevokeResponse = ApiSchemas['RevokeGymAccessResponseDto'];

const PAGE_SIZE = 20;

const ROLE_FILTER_OPTIONS = [
  { value: 'OWNER', label: 'Owner' },
  { value: 'MANAGER', label: 'Manager' },
  { value: 'FRONT_DESK', label: 'Front desk' },
  { value: 'TRAINER', label: 'Trainer' },
  { value: 'NO_ACCESS', label: 'No access' },
] as const;

interface StaffTableRow {
  rowKey: string;
  accessId: string | null;
  userId: string;
  name: string;
  email: string;
  role: AssignableStaffRole | null;
  branchId: string | null;
  branchName: string | null;
  userStatus: ApiSchemas['UserViewDto']['status'];
  createdAt: string;
}

function isAssignableRole(role: string): role is AssignableStaffRole {
  return role === 'OWNER' || role === 'MANAGER' || role === 'FRONT_DESK' || role === 'TRAINER';
}

function StaffListContent() {
  const router = useRouter();
  const { user } = useSession();
  const { activeGym, isBranchScoped } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);

  const [addOpen, setAddOpen] = useState(false);
  const [accessTarget, setAccessTarget] = useState<StaffAccessTarget | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<StaffTableRow | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const roleAllowed = canAccessStaffScreen(activeGym?.role);
  const canManage = canManageStaff(activeGym?.role, isBranchScoped);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const accessQuery = useList('/api/v1/gym-access', { enabled: roleAllowed });
  const usersQuery = useList('/api/v1/users', { enabled: roleAllowed });
  const branchesQuery = useList('/api/v1/branches', { enabled: roleAllowed });

  const revokeMutation = useMutate<string, RevokeResponse>({
    invalidateKeys: [['/api/v1/gym-access'], ['/api/v1/users'], ['/api/v1/branches']],
    successMessage: 'Staff access revoked.',
    mutationFn: (accessId) =>
      typedApiRequest('/api/v1/gym-access/{accessId}', {
        method: 'delete',
        params: { accessId },
      }),
    onSuccess: () => {
      setBannerMessage(null);
    },
    onError: (error) => {
      setBannerMessage(error.message);
    },
  });

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'role',
        label: 'Role',
        allLabel: 'All roles',
        options: ROLE_FILTER_OPTIONS,
      },
      {
        paramKey: 'branch',
        label: 'Branch',
        allLabel: 'All branches',
        options: [
          { value: 'GYM_WIDE', label: 'All branches (Gym-wide)' },
          ...branches.map((b) => ({ value: b.id, label: b.name })),
        ],
      },
    ],
    [branches],
  );

  const mergedRows = useMemo(() => {
    const accessList: readonly GymAccessRecord[] = accessQuery.data ?? [];
    const userList = usersQuery.data ?? [];
    const userIdsWithAccess = new Set(accessList.map((a) => a.userId));

    const grantedRows: StaffTableRow[] = [];
    for (const access of accessList) {
      if (!isAssignableRole(access.role)) continue;
      grantedRows.push({
        rowKey: access.id,
        accessId: access.id,
        userId: access.userId,
        name: access.userName,
        email: access.userEmail,
        role: access.role,
        branchId: access.branchId,
        branchName: access.branchName,
        userStatus: access.userStatus,
        createdAt: access.createdAt,
      });
    }

    const ungrantedRows: StaffTableRow[] = [];
    for (const orgUser of userList) {
      if (orgUser.platformRole === 'SUPER_ADMIN') continue;
      if (userIdsWithAccess.has(orgUser.id)) continue;
      ungrantedRows.push({
        rowKey: `user-${orgUser.id}`,
        accessId: null,
        userId: orgUser.id,
        name: orgUser.name,
        email: orgUser.email,
        role: null,
        branchId: null,
        branchName: null,
        userStatus: orgUser.status,
        createdAt: orgUser.createdAt,
      });
    }

    return [...grantedRows, ...ungrantedRows].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
  }, [accessQuery.data, usersQuery.data]);

  const filteredRows = useMemo(() => {
    const q = urlState.search.trim().toLowerCase();
    return mergedRows.filter((row) => {
      if (q) {
        const matchesSearch =
          row.name.toLowerCase().includes(q) || row.email.toLowerCase().includes(q);
        if (!matchesSearch) return false;
      }

      if (urlState.role === 'NO_ACCESS') {
        if (row.role !== null) return false;
      } else if (urlState.role && row.role !== urlState.role) {
        return false;
      }

      if (urlState.branch === 'GYM_WIDE') {
        if (row.role === null || row.branchId !== null) return false;
      } else if (urlState.branch && row.branchId !== urlState.branch) {
        return false;
      }

      return true;
    });
  }, [mergedRows, urlState.branch, urlState.role, urlState.search]);

  const pagedRows = useMemo(() => {
    const start = (urlState.page - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, urlState.page]);

  const columns: readonly DataTableColumn<StaffTableRow>[] = useMemo(() => {
    const base: DataTableColumn<StaffTableRow>[] = [
      {
        key: 'name',
        header: 'Name',
        isRowHeader: true,
        render: (row) => (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900">{row.name}</span>
            {row.userId === user?.id ? <Badge variant="neutral">You</Badge> : null}
          </div>
        ),
      },
      {
        key: 'email',
        header: 'Email',
        render: (row) => <span className="text-slate-700">{row.email}</span>,
      },
      {
        key: 'role',
        header: 'Role',
        render: (row) => <StatusBadge kind="role" status={row.role ?? 'NONE'} />,
      },
      {
        key: 'branch',
        header: 'Branch',
        render: (row) =>
          row.role === null ? (
            <span className="text-slate-400">—</span>
          ) : (
            <span className="text-slate-700">{row.branchName ?? 'All branches'}</span>
          ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="userStatus" status={row.userStatus} />,
      },
      {
        key: 'createdAt',
        header: 'Added on',
        render: (row) => formatDate(row.createdAt),
      },
    ];

    if (canManage) {
      base.push({
        key: 'actions',
        header: 'Actions',
        render: (row) =>
          row.accessId ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Edit ${row.name}`}
                onClick={() => {
                  setBannerMessage(null);
                  setAccessTarget({
                    userId: row.userId,
                    accessId: row.accessId,
                    name: row.name,
                    email: row.email,
                    role: row.role,
                    branchId: row.branchId,
                  });
                }}
              >
                Edit
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                aria-label={`Revoke access for ${row.name}`}
                onClick={() => {
                  setBannerMessage(null);
                  setRevokeTarget(row);
                }}
              >
                Revoke access
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              aria-label={`Grant access to ${row.name}`}
              onClick={() =>
                setAccessTarget({
                  userId: row.userId,
                  accessId: null,
                  name: row.name,
                  email: row.email,
                  role: null,
                  branchId: null,
                })
              }
            >
              Grant access
            </Button>
          ),
      });
    }

    return base;
  }, [canManage, user?.id]);

  if (!activeGym) {
    return <ListPageSkeleton label="Loading active gym..." />;
  }

  if (!roleAllowed) {
    return <ListPageSkeleton label="Redirecting..." />;
  }

  const queryError = accessQuery.error?.message || usersQuery.error?.message || null;

  return (
    <>
      {bannerMessage ? (
        <div
          role="alert"
          className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{bannerMessage}</span>
          <button
            type="button"
            className="text-xs font-medium underline hover:no-underline cursor-pointer"
            onClick={() => setBannerMessage(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <ListPage
        title="Staff"
        description={
          canManage
            ? 'Invite team members, manage roles, and set branch-level permissions.'
            : 'Read-only directory of team roles and branch permissions.'
        }
        headerActions={
          canManage ? (
            <Button
              type="button"
              onClick={() => {
                setBannerMessage(null);
                setAddOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add staff
            </Button>
          ) : null
        }
        searchPlaceholder="Search staff by name or email..."
        searchLabel="Search staff"
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym staff and permissions"
        columns={columns}
        rows={pagedRows}
        total={filteredRows.length}
        getRowKey={(row) => row.rowKey}
        isLoading={accessQuery.isLoading || usersQuery.isLoading}
        isFetching={(accessQuery.isFetching || usersQuery.isFetching) && !(accessQuery.isLoading || usersQuery.isLoading)}
        errorMessage={queryError}
        onRetry={() => {
          void accessQuery.refetch();
          void usersQuery.refetch();
        }}
        emptyTitle="No staff members match your filters"
        emptyDescription="Try clearing search or filter selections, or add a new team member."
      />

      <StaffAddDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        branches={branches}
        onSuccess={() => setBannerMessage(null)}
        onPartialFailure={(msg) => setBannerMessage(msg)}
      />

      <StaffAccessDialog
        open={Boolean(accessTarget)}
        onOpenChange={(open) => {
          if (!open) setAccessTarget(null);
        }}
        target={accessTarget}
        branches={branches}
        onCompleted={() => setBannerMessage(null)}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Revoke access for ${revokeTarget?.name ?? 'staff member'}?`}
        description="They will no longer be able to open this gym."
        confirmLabel="Revoke access"
        destructive
        confirmDisabled={revokeMutation.isPending}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => {
          const target = revokeTarget;
          setRevokeTarget(null);
          if (!target?.accessId) return;
          revokeMutation.mutate(target.accessId);
        }}
      />
    </>
  );
}

export default function StaffPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading staff directory..." />}>
      <StaffListContent />
    </Suspense>
  );
}
