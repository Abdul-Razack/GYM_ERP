'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckCircle2, PauseCircle, Pencil, X } from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatDate } from '@/lib/format';

type AdminOrganizationRow = ApiSchemas['AdminOrganizationViewDto'];
type AdminGymRow = ApiSchemas['AdminGymViewDto'];
type UpdateOrganizationStatusDto = ApiSchemas['UpdateOrganizationStatusDto'];

export interface OrganizationDetailDrawerProps {
  organization: AdminOrganizationRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEditClick: (org: AdminOrganizationRow) => void;
  onStatusUpdated?: (updated: AdminOrganizationRow) => void;
}

export function OrganizationDetailDrawer({
  organization,
  open,
  onOpenChange,
  onEditClick,
  onStatusUpdated,
}: OrganizationDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const reasonInputId = useId();
  const [pendingStatus, setPendingStatus] = useState<'SUSPENDED' | 'ACTIVE' | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');
    if (open && organization) {
      setPendingStatus(null);
      setStatusReason('');
      setActionError(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, organization]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      dialog.returnValue = '';
      onOpenChange(false);
    };
    const onCancel = (event: Event) => {
      event.preventDefault();
      dialog.close();
    };
    dialog.addEventListener('close', onClose);
    dialog.addEventListener('cancel', onCancel);
    return () => {
      dialog.removeEventListener('close', onClose);
      dialog.removeEventListener('cancel', onCancel);
    };
  }, [onOpenChange]);

  const gymsQuery = useList('/api/v1/gyms', {
    skipTenantHeaders: true,
    query: { organizationId: organization?.id ?? '', limit: 50, offset: 0 },
    enabled: open && Boolean(organization?.id),
  });

  const statusMutation = useMutate<
    { organizationId: string; body: UpdateOrganizationStatusDto },
    AdminOrganizationRow
  >({
    mutationFn: ({ organizationId, body }) =>
      typedApiRequest('/api/v1/organizations/{organizationId}/status', {
        method: 'patch',
        params: { organizationId },
        body,
        skipTenantHeaders: true,
      }),
    invalidateKeys: [
      ['/api/v1/organizations'],
      ['/api/v1/gyms'],
      ['/api/v1/platform/overview'],
      ['/api/v1/audit-logs/platform'],
    ],
    successMessage: (updated) => `${updated.name} status updated to ${updated.status}.`,
    onSuccess: (updated) => {
      setPendingStatus(null);
      setStatusReason('');
      setActionError(null);
      onStatusUpdated?.(updated);
    },
    onError: (err) => setActionError(err.message),
  });

  const gymColumns: readonly DataTableColumn<AdminGymRow>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Gym',
        isRowHeader: true,
        render: (row) => (
          <div>
            <p className="font-semibold text-slate-900">{row.name}</p>
            <p className="text-xs text-slate-500">{row.slug}</p>
          </div>
        ),
      },
      {
        key: 'counts',
        header: 'Branches / Members',
        render: (row) => (
          <span className="text-slate-700">
            {row.branchCount} / {row.memberCount}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="gym" status={row.status} />,
      },
    ],
    [],
  );

  const requiresReason = pendingStatus === 'SUSPENDED';

  return (
    <>
      <dialog ref={dialogRef} aria-labelledby={titleId} className="side-sheet text-slate-900 shadow-2xl">
        {organization ? (
          <div className="flex h-full flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                    {organization.name}
                  </h2>
                  <StatusBadge kind="organization" status={organization.status} />
                </div>
                <p className="mt-0.5 text-xs text-slate-600">{organization.email}</p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onEditClick(organization)}
                >
                  <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Close organization details"
                  onClick={() => onOpenChange(false)}
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {actionError ? <ErrorState message={actionError} /> : null}

              <dl className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Slug</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{organization.slug}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Created on</dt>
                  <dd className="mt-0.5 text-slate-900">{formatDate(organization.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Phone</dt>
                  <dd className="mt-0.5 text-slate-900">{organization.phone ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Address</dt>
                  <dd className="mt-0.5 text-slate-900">{organization.address ?? '—'}</dd>
                </div>
              </dl>

              {organization.status !== 'CANCELLED' ? (
                <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 p-4">
                  {organization.status === 'SUSPENDED' ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setStatusReason('');
                        setPendingStatus('ACTIVE');
                      }}
                    >
                      <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                      Reactivate organization
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setStatusReason('');
                        setPendingStatus('SUSPENDED');
                      }}
                    >
                      <PauseCircle aria-hidden="true" className="h-4 w-4" />
                      Suspend organization
                    </Button>
                  )}
                </div>
              ) : null}

              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Gyms ({gymsQuery.data?.total ?? organization.gymCount})
                </h3>
                {gymsQuery.isLoading ? (
                  <TableSkeleton rows={3} columns={4} label="Loading gyms..." />
                ) : gymsQuery.error ? (
                  <ErrorState message={gymsQuery.error.message} />
                ) : (
                  <DataTable
                    caption="Gyms in organization"
                    columns={gymColumns}
                    rows={gymsQuery.data?.items ?? []}
                    getRowKey={(row) => row.id}
                    emptyTitle="No gyms yet"
                    emptyDescription="No gyms have been provisioned for this organization yet."
                  />
                )}
              </div>
            </div>
          </div>
        ) : null}
      </dialog>

      <ConfirmDialog
        open={Boolean(organization && pendingStatus)}
        title={
          pendingStatus === 'SUSPENDED'
            ? `Suspend ${organization?.name}?`
            : `Reactivate ${organization?.name}?`
        }
        description={
          pendingStatus === 'SUSPENDED'
            ? 'Suspending this organization immediately blocks access across all of its gyms. Data is never deleted.'
            : 'Restores access across all active gyms in this organization. Data is never deleted.'
        }
        confirmLabel={pendingStatus === 'SUSPENDED' ? 'Suspend organization' : 'Reactivate'}
        destructive={pendingStatus === 'SUSPENDED'}
        confirmDisabled={
          statusMutation.isPending || (requiresReason && statusReason.trim().length === 0)
        }
        onConfirm={() => {
          if (!organization || !pendingStatus) return;
          void statusMutation.mutate({
            organizationId: organization.id,
            body: {
              status: pendingStatus,
              ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
            },
          });
        }}
        onCancel={() => {
          setPendingStatus(null);
          setStatusReason('');
        }}
      >
        {pendingStatus ? (
          <div className="space-y-1.5">
            <label htmlFor={reasonInputId} className="block text-xs font-medium text-slate-700">
              {requiresReason ? 'Reason (required)' : 'Note (optional)'}
            </label>
            <Textarea
              id={reasonInputId}
              rows={2}
              value={statusReason}
              onChange={(event) => setStatusReason(event.target.value)}
              placeholder="Explain why this organization status is changing..."
            />
          </div>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

