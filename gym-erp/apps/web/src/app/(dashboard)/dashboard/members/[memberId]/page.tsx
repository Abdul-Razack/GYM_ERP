'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { MemberDetailTabs } from '@/components/members/member-detail-tabs';
import { MemberFormDialog } from '@/components/members/member-form-dialog';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ErrorState } from '@/components/shared/error-state';
import { DetailPageSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { typedApiRequest, useList, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canAccessMembersScreen,
  canCreateOrFreezeSubscriptions,
  canDeleteMembers,
  canManageAssignments,
  canManageMembers,
  canViewMemberInvoices,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate, getInitials } from '@/lib/format';

type DeleteMemberResult = ApiSchemas['DeleteMemberResponseDto'];

const RELATED_RECORDS_DELETE_MESSAGE =
  'This member has records and cannot be deleted. Mark them inactive instead.';

export default function MemberDetailPage() {
  const params = useParams<{ memberId: string }>();
  const router = useRouter();
  const { activeGym, isBranchScoped } = useActiveGym();

  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const memberId = typeof params.memberId === 'string' ? params.memberId : '';
  const roleAllowed = canAccessMembersScreen(activeGym?.role);
  const canEdit = canManageMembers(activeGym?.role);
  const canDelete = canDeleteMembers(activeGym?.role);
  const canViewInvoices = canViewMemberInvoices(activeGym?.role);
  const canManageSubscriptions = canCreateOrFreezeSubscriptions(activeGym?.role);
  const canAssignTrainer = canManageAssignments(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const memberQuery = useOne('/api/v1/members/{memberId}', {
    params: { memberId },
    enabled: roleAllowed && memberId.length > 0,
  });

  const branchesQuery = useList('/api/v1/branches', {
    branchIdOverride: isBranchScoped ? (activeGym?.branchId ?? null) : null,
    enabled: roleAllowed,
  });

  const deleteMutation = useMutate<string, DeleteMemberResult>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/members/{memberId}', {
        method: 'delete',
        params: { memberId: id },
      }),
    invalidateKeys: [['/api/v1/members']],
    successMessage: 'Member deleted.',
    silentErrorToast: true,
    onSuccess: () => {
      router.replace('/dashboard/members');
    },
    onError: (err) => {
      if (err.status === 409 || err.status === 422) {
        setDeleteError(RELATED_RECORDS_DELETE_MESSAGE);
      } else {
        setDeleteError(err.message);
      }
    },
  });

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  if (memberQuery.isLoading) {
    return <DetailPageSkeleton label="Loading member profile..." />;
  }

  if (memberQuery.error || !memberQuery.data) {
    return (
      <div className="space-y-4">
        <Link
          href="/dashboard/members"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Back to Members
        </Link>
        <ErrorState
          message={memberQuery.error?.message ?? 'Member profile could not be loaded.'}
          onRetry={() => void memberQuery.refetch()}
        />
      </div>
    );
  }

  const member = memberQuery.data;
  const branches = branchesQuery.data ?? [];
  const branchName = member.branchId
    ? (branches.find((b) => b.id === member.branchId)?.name ?? 'Assigned branch')
    : 'Unassigned';

  return (
    <div className="space-y-6">
      <Link
        href="/dashboard/members"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Back to Members
      </Link>

      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-teal-700 text-lg font-bold text-white"
          >
            {getInitials(member.firstName, member.lastName)}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1
                id="page-heading"
                tabIndex={-1}
                className="text-2xl font-bold tracking-tight text-slate-900 focus:outline-none"
              >
                {member.firstName} {member.lastName}
              </h1>
              <StatusBadge kind="member" status={member.status} />
            </div>
            <p className="text-sm text-slate-600">
              {member.memberCode} • {branchName} • Joined {formatDate(member.joinedAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil aria-hidden="true" className="h-4 w-4" />
              Edit member
            </Button>
          ) : null}
          {canDelete ? (
            <Button
              variant="destructive"
              onClick={() => {
                setDeleteError(null);
                setConfirmDeleteOpen(true);
              }}
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Delete member
            </Button>
          ) : null}
        </div>
      </div>

      {deleteError ? <ErrorState title="Unable to delete member" message={deleteError} /> : null}

      <MemberDetailTabs
        member={member}
        branches={branches}
        canEdit={canEdit}
        canViewInvoices={canViewInvoices}
        canManageSubscriptions={canManageSubscriptions}
        canManageAssignments={canAssignTrainer}
        isBranchScoped={isBranchScoped}
        scopedBranchId={activeGym.branchId}
        onEditClick={() => setEditOpen(true)}
      />

      {canEdit ? (
        <MemberFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          member={member}
          branches={branches}
          isBranchScoped={isBranchScoped}
          scopedBranchId={activeGym.branchId}
        />
      ) : null}

      {canDelete ? (
        <ConfirmDialog
          open={confirmDeleteOpen}
          title={`Delete ${member.firstName} ${member.lastName}?`}
          description="This permanently removes the member record. Members with subscriptions, attendance, or invoices cannot be deleted."
          confirmLabel="Delete member"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => {
            setConfirmDeleteOpen(false);
            void deleteMutation.mutateAsync(member.id).catch(() => undefined);
          }}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      ) : null}
    </div>
  );
}

