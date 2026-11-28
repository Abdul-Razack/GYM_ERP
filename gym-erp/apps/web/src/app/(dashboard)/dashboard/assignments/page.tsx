'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { AssignmentFormDialog } from '@/components/assignments/assignment-form-dialog';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessAssignmentsScreen, canManageAssignments } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate } from '@/lib/format';

type AssignmentRecord = ApiSchemas['TrainerAssignmentViewDto'];
type TrainerListItem = ApiSchemas['TrainerListItemViewDto'];

const PAGE_SIZE = 20;

const ASSIGNMENT_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

function AssignmentsListContent() {
  const router = useRouter();
  const { activeGym } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);

  const [formOpen, setFormOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<{
    assignment: AssignmentRecord;
    mode: 'complete' | 'cancel';
  } | null>(null);

  const roleAllowed = canAccessAssignmentsScreen(activeGym?.role);
  const canManage = canManageAssignments(activeGym?.role);
  const isTrainerRole = activeGym?.role === GymRole.TRAINER;

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const statusQuery =
    urlState.status === 'ACTIVE' ||
    urlState.status === 'COMPLETED' ||
    urlState.status === 'CANCELLED'
      ? urlState.status
      : undefined;

  const assignmentsQuery = useList('/api/v1/trainer-assignments', {
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      status: statusQuery,
      trainerId: !isTrainerRole && urlState.trainer ? urlState.trainer : undefined,
    },
    enabled: roleAllowed,
  });

  const trainersQuery = useList('/api/v1/trainers', {
    query: { limit: 100, offset: 0 },
    enabled: roleAllowed && !isTrainerRole,
  });

  const trainers: readonly TrainerListItem[] = useMemo(
    () => trainersQuery.data?.items ?? [],
    [trainersQuery.data?.items],
  );

  const updateMutation = useMutate<
    { assignmentId: string; status: 'COMPLETED' | 'CANCELLED' },
    AssignmentRecord
  >({
    mutationFn: ({ assignmentId, status }) =>
      typedApiRequest('/api/v1/trainer-assignments/{assignmentId}', {
        method: 'patch',
        params: { assignmentId },
        body: {
          status,
          endDate: new Date().toISOString(),
        },
      }),
    invalidateKeys: [
      ['/api/v1/trainer-assignments'],
      ['/api/v1/trainers'],
      ['/api/v1/trainers/{trainerId}'],
      ['/api/v1/members/{memberId}'],
    ],
    successMessage: (_data, vars) =>
      vars.status === 'COMPLETED' ? 'Assignment ended.' : 'Assignment cancelled.',
  });

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: ASSIGNMENT_STATUS_OPTIONS,
      },
      {
        paramKey: 'trainer',
        label: 'Trainer',
        allLabel: 'All trainers',
        options: trainers.map((t) => ({
          value: t.id,
          label: `${t.firstName} ${t.lastName} (${t.trainerCode})`,
        })),
        hidden: isTrainerRole,
      },
    ],
    [isTrainerRole, trainers],
  );

  const columns: readonly DataTableColumn<AssignmentRecord>[] = useMemo(() => {
    const base: DataTableColumn<AssignmentRecord>[] = [
      {
        key: 'trainer',
        header: 'Trainer',
        render: (row) => (
          <div>
            <Link
              href={`/dashboard/trainers/${row.trainerId}`}
              onClick={(event) => event.stopPropagation()}
              className="font-semibold text-teal-800 hover:underline"
            >
              {row.trainerFirstName} {row.trainerLastName}
            </Link>
            <p className="text-xs text-slate-500">{row.trainerCode}</p>
          </div>
        ),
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
        key: 'startDate',
        header: 'Start',
        render: (row) => formatDate(row.startDate),
      },
      {
        key: 'endDate',
        header: 'End',
        render: (row) => formatDate(row.endDate),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="assignment" status={row.status} />,
      },
      {
        key: 'notes',
        header: 'Notes',
        render: (row) => row.notes ?? '—',
      },
    ];

    if (canManage) {
      base.push({
        key: 'actions',
        header: 'Actions',
        render: (row) =>
          row.status === 'ACTIVE' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPendingAction({ assignment: row, mode: 'complete' })}
              >
                End assignment
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPendingAction({ assignment: row, mode: 'cancel' })}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          ),
      });
    }

    return base;
  }, [canManage]);

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  return (
    <>
      <ListPage
        title="Assignments"
        description={
          isTrainerRole
            ? 'Your active and past member coaching assignments.'
            : 'Assign active members to trainers and track active or completed coaching pairs.'
        }
        headerActions={
          canManage ? (
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              New assignment
            </Button>
          ) : null
        }
        searchLabel="Search assignments"
        searchPlaceholder="Search by member name, phone, or member code..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Trainer assignments list"
        columns={columns}
        rows={assignmentsQuery.data?.items ?? []}
        total={assignmentsQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        isLoading={assignmentsQuery.isLoading}
        isFetching={assignmentsQuery.isFetching && !assignmentsQuery.isLoading}
        errorMessage={assignmentsQuery.error?.message ?? null}
        onRetry={() => void assignmentsQuery.refetch()}
        emptyTitle="No matching assignments"
        emptyDescription={
          urlState.search || urlState.status || urlState.trainer
            ? 'Try clearing your search or changing filters.'
            : isTrainerRole
              ? 'No members have been assigned to you yet.'
              : 'Create a trainer-member assignment to get started.'
        }
      />

      {canManage && formOpen ? (
        <AssignmentFormDialog open={formOpen} onOpenChange={setFormOpen} />
      ) : null}

      {canManage && pendingAction ? (
        <ConfirmDialog
          open={Boolean(pendingAction)}
          title={
            pendingAction.mode === 'complete'
              ? `End assignment for ${pendingAction.assignment.memberFirstName} ${pendingAction.assignment.memberLastName}?`
              : `Cancel assignment for ${pendingAction.assignment.memberFirstName} ${pendingAction.assignment.memberLastName}?`
          }
          description={
            pendingAction.mode === 'complete'
              ? "Marks this coaching assignment as completed with today's end date."
              : 'Marks this coaching assignment as cancelled.'
          }
          confirmLabel={pendingAction.mode === 'complete' ? 'End assignment' : 'Cancel assignment'}
          cancelLabel="Keep active"
          destructive={pendingAction.mode === 'cancel'}
          onConfirm={() => {
            const target = pendingAction;
            setPendingAction(null);
            void updateMutation
              .mutateAsync({
                assignmentId: target.assignment.id,
                status: target.mode === 'complete' ? 'COMPLETED' : 'CANCELLED',
              })
              .catch(() => undefined);
          }}
          onCancel={() => setPendingAction(null)}
        />
      ) : null}
    </>
  );
}

export default function AssignmentsPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading assignments..." />}>
      <AssignmentsListContent />
    </Suspense>
  );
}

