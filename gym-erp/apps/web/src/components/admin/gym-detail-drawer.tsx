'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Ban, CheckCircle2, PauseCircle, X } from 'lucide-react';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { Tabs, type TabDefinition } from '@/components/ui/tabs';
import { typedApiRequest, useList, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { formatHumanAction, formatHumanResource } from '@/lib/audit-actions';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';

type AdminGymRow = ApiSchemas['AdminGymViewDto'];
type GymView = ApiSchemas['GymViewDto'];
type UpdateGymStatusDto = ApiSchemas['UpdateGymStatusDto'];
type SaasInvoiceRow = ApiSchemas['SaasInvoiceViewDto'];
type AdminProviderRow = ApiSchemas['AdminProviderConnectionViewDto'];
type PlatformAuditRow = ApiSchemas['PlatformAuditLogItemDto'];

type StatusActionKind = 'SUSPENDED' | 'ACTIVE' | 'CANCELLED' | null;

export interface GymDetailDrawerProps {
  gym: AdminGymRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStatusUpdated?: (updated: GymView) => void;
}

export function GymDetailDrawer({
  gym,
  open,
  onOpenChange,
  onStatusUpdated,
}: GymDetailDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const reasonInputId = useId();
  const [activeTab, setActiveTab] = useState('overview');
  const [pendingAction, setPendingAction] = useState<StatusActionKind>(null);
  const [statusReason, setStatusReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.setAttribute('closedby', 'closerequest');
    if (open && gym) {
      setActionError(null);
      setPendingAction(null);
      setStatusReason('');
      setActiveTab('overview');
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [gym, open]);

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

  const invoicesQuery = useList('/api/v1/saas-billing/admin/invoices', {
    skipTenantHeaders: true,
    query: { gymId: gym?.id ?? '', limit: 20, offset: 0 },
    enabled: open && Boolean(gym?.id) && activeTab === 'invoices',
  });

  const providersQuery = useList('/api/v1/providers/admin', {
    skipTenantHeaders: true,
    query: { gymId: gym?.id ?? '', limit: 20, offset: 0 },
    enabled: open && Boolean(gym?.id) && activeTab === 'providers',
  });

  const activityQuery = useList('/api/v1/audit-logs/platform', {
    skipTenantHeaders: true,
    query: { gymId: gym?.id ?? '', limit: 20, offset: 0 },
    enabled: open && Boolean(gym?.id) && activeTab === 'activity',
  });

  const statusMutation = useMutate<{ gymId: string; body: UpdateGymStatusDto }, GymView>({
    mutationFn: ({ gymId, body }) =>
      typedApiRequest('/api/v1/gyms/{gymId}/status', {
        method: 'patch',
        params: { gymId },
        body,
        skipTenantHeaders: true,
      }),
    invalidateKeys: [
      ['/api/v1/gyms'],
      ['/api/v1/platform/overview'],
      ['/api/v1/audit-logs/platform'],
    ],
    successMessage: (updated) => `${updated.name} status updated to ${updated.status}.`,
    onSuccess: (updated) => {
      setPendingAction(null);
      setStatusReason('');
      setActionError(null);
      onStatusUpdated?.(updated);
    },
    onError: (err) => {
      setActionError(err.message);
    },
  });

  const invoiceColumns: readonly DataTableColumn<SaasInvoiceRow>[] = useMemo(
    () => [
      {
        key: 'invoiceNumber',
        header: 'Invoice',
        isRowHeader: true,
        render: (row) => <span className="font-semibold text-slate-900">{row.invoiceNumber}</span>,
      },
      {
        key: 'totalAmount',
        header: 'Total',
        render: (row) => <span>{formatMoney(row.totalAmount, row.currency)}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="saasInvoice" status={row.status} />,
      },
      {
        key: 'dueDate',
        header: 'Due',
        render: (row) => <span>{formatDate(row.dueDate)}</span>,
      },
    ],
    [],
  );

  const providerColumns: readonly DataTableColumn<AdminProviderRow>[] = useMemo(
    () => [
      {
        key: 'providerType',
        header: 'Provider',
        isRowHeader: true,
        render: (row) => (
          <span className="font-medium text-slate-900">
            {row.providerType === 'NEON' ? 'Neon' : 'Sanity'}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="provider" status={row.status} />,
      },
      {
        key: 'lastTestedAt',
        header: 'Last tested',
        render: (row) => <span>{formatDateTime(row.lastTestedAt)}</span>,
      },
    ],
    [],
  );

  const activityColumns: readonly DataTableColumn<PlatformAuditRow>[] = useMemo(
    () => [
      {
        key: 'createdAt',
        header: 'When',
        render: (row) => (
          <span className="whitespace-nowrap text-xs text-slate-700">
            {formatDateTime(row.createdAt)}
          </span>
        ),
      },
      {
        key: 'who',
        header: 'Who',
        isRowHeader: true,
        render: (row) => <span className="text-sm font-medium">{row.userName ?? 'System'}</span>,
      },
      {
        key: 'what',
        header: 'What happened',
        render: (row) => (
          <span className="text-sm text-slate-800">
            {formatHumanAction(row.action, row.details)}
          </span>
        ),
      },
      {
        key: 'resource',
        header: 'Resource',
        render: (row) => (
          <span className="text-xs text-slate-600">{formatHumanResource(row.resourceType)}</span>
        ),
      },
    ],
    [],
  );

  const requiresReason = pendingAction === 'SUSPENDED' || pendingAction === 'CANCELLED';

  const confirmDialogConfig = useMemo(() => {
    if (!gym || !pendingAction) return null;
    if (pendingAction === 'SUSPENDED') {
      return {
        title: `Suspend ${gym.name}?`,
        description:
          'Staff and members will immediately be blocked from opening this gym. Data is never deleted.',
        confirmLabel: 'Suspend gym',
        destructive: true,
      };
    }
    if (pendingAction === 'CANCELLED') {
      return {
        title: `Cancel ${gym.name}?`,
        description:
          'Warning: Cancelled gyms cannot return to Active, Suspended, or Trial status. Data is never deleted.',
        confirmLabel: 'Cancel gym',
        destructive: true,
      };
    }
    return {
      title: `${gym.status === 'TRIAL' ? 'Activate' : 'Reactivate'} ${gym.name}?`,
      description: 'Gym access will return to Active status immediately. Data is never deleted.',
      confirmLabel: gym.status === 'TRIAL' ? 'Activate gym' : 'Reactivate gym',
      destructive: false,
    };
  }, [gym, pendingAction]);

  const tabs: readonly TabDefinition[] = useMemo(() => {
    if (!gym) return [];
    return [
      {
        id: 'overview',
        label: 'Overview',
        content: (
          <div className="space-y-5">
            {actionError ? <ErrorState message={actionError} /> : null}

            <dl className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Organization</dt>
                <dd className="mt-0.5 font-medium text-slate-900">{gym.organizationName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Slug</dt>
                <dd className="mt-0.5 font-medium text-slate-900">{gym.slug}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Owner</dt>
                <dd className="mt-0.5 font-medium text-slate-900">{gym.ownerName ?? '—'}</dd>
                <dd className="text-xs text-slate-600">{gym.ownerEmail ?? 'No owner assigned'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Contact</dt>
                <dd className="mt-0.5 text-slate-900">{gym.phone ?? '—'}</dd>
                <dd className="text-xs text-slate-600">{gym.email ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Branches / Members</dt>
                <dd className="mt-0.5 font-medium text-slate-900">
                  {gym.branchCount} branches · {gym.memberCount} members
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Currency & Timezone</dt>
                <dd className="mt-0.5 text-slate-900">
                  {gym.currency} · {gym.timezone}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Created on</dt>
                <dd className="mt-0.5 text-slate-900">{formatDate(gym.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Last activity</dt>
                <dd className="mt-0.5 text-slate-900">{formatDateTime(gym.lastActivityAt)}</dd>
              </div>
            </dl>

            <div className="space-y-3 rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Lifecycle actions
              </p>
              {gym.status === 'CANCELLED' ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  Cancelled gyms cannot be reactivated. All historical records remain preserved.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {gym.status === 'SUSPENDED' || gym.status === 'TRIAL' ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setStatusReason('');
                        setPendingAction('ACTIVE');
                      }}
                    >
                      <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                      {gym.status === 'TRIAL' ? 'Activate gym' : 'Reactivate'}
                    </Button>
                  ) : null}

                  {gym.status === 'ACTIVE' || gym.status === 'TRIAL' ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setStatusReason('');
                        setPendingAction('SUSPENDED');
                      }}
                    >
                      <PauseCircle aria-hidden="true" className="h-4 w-4" />
                      Suspend
                    </Button>
                  ) : null}

                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => {
                      setStatusReason('');
                      setPendingAction('CANCELLED');
                    }}
                  >
                    <Ban aria-hidden="true" className="h-4 w-4" />
                    Cancel gym
                  </Button>
                </div>
              )}
            </div>
          </div>
        ),
      },
      {
        id: 'invoices',
        label: 'Invoices',
        content: invoicesQuery.isLoading ? (
          <TableSkeleton rows={3} columns={4} label="Loading SaaS invoices..." />
        ) : invoicesQuery.error ? (
          <ErrorState message={invoicesQuery.error.message} />
        ) : (
          <div className="space-y-3">
            <DataTable
              caption="SaaS invoices for gym"
              columns={invoiceColumns}
              rows={invoicesQuery.data?.items ?? []}
              getRowKey={(row) => row.id}
              emptyTitle="No SaaS invoices"
              emptyDescription="No platform invoices linked directly to this gym yet."
            />
            <Link
              href="/admin/saas-billing"
              className="inline-block text-xs font-medium text-teal-800 hover:underline"
            >
              Manage all SaaS invoices
            </Link>
          </div>
        ),
      },
      {
        id: 'providers',
        label: 'Providers',
        content: providersQuery.isLoading ? (
          <TableSkeleton rows={3} columns={4} label="Loading provider status..." />
        ) : providersQuery.error ? (
          <ErrorState message={providersQuery.error.message} />
        ) : (
          <DataTable
            caption="Provider status for gym"
            columns={providerColumns}
            rows={providersQuery.data?.items ?? []}
            getRowKey={(row) => row.id}
            emptyTitle="No provider connections"
            emptyDescription="No external provider connections have been configured for this gym."
          />
        ),
      },
      {
        id: 'activity',
        label: 'Activity',
        content: activityQuery.isLoading ? (
          <TableSkeleton rows={4} columns={4} label="Loading activity..." />
        ) : activityQuery.error ? (
          <ErrorState message={activityQuery.error.message} />
        ) : (
          <DataTable
            caption="Gym audit activity"
            columns={activityColumns}
            rows={activityQuery.data?.items ?? []}
            getRowKey={(row) => row.id}
            emptyTitle="No recent activity"
            emptyDescription="No platform audit entries recorded for this gym."
          />
        ),
      },
    ];
  }, [
    actionError,
    activityColumns,
    activityQuery.data?.items,
    activityQuery.error,
    activityQuery.isLoading,
    gym,
    invoiceColumns,
    invoicesQuery.data?.items,
    invoicesQuery.error,
    invoicesQuery.isLoading,
    providerColumns,
    providersQuery.data?.items,
    providersQuery.error,
    providersQuery.isLoading,
  ]);

  return (
    <>
      <dialog ref={dialogRef} aria-labelledby={titleId} className="side-sheet text-slate-900 shadow-2xl">
        {gym ? (
          <div className="flex h-full flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                    {gym.name}
                  </h2>
                  <StatusBadge kind="gym" status={gym.status} />
                </div>
                <p className="mt-0.5 text-xs text-slate-600">{gym.organizationName}</p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close gym details"
                onClick={() => onOpenChange(false)}
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              <Tabs
                ariaLabel="Gym sections"
                tabs={tabs}
                activeTab={activeTab}
                onTabChange={setActiveTab}
              />
            </div>
          </div>
        ) : null}
      </dialog>

      <ConfirmDialog
        open={Boolean(confirmDialogConfig)}
        title={confirmDialogConfig?.title ?? ''}
        description={confirmDialogConfig?.description ?? ''}
        confirmLabel={confirmDialogConfig?.confirmLabel ?? 'Confirm'}
        destructive={confirmDialogConfig?.destructive ?? false}
        confirmDisabled={
          statusMutation.isPending || (requiresReason && statusReason.trim().length === 0)
        }
        onConfirm={() => {
          if (!gym || !pendingAction) return;
          void statusMutation.mutate({
            gymId: gym.id,
            body: {
              status: pendingAction,
              ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
            },
          });
        }}
        onCancel={() => {
          setPendingAction(null);
          setStatusReason('');
        }}
      >
        {pendingAction ? (
          <div className="space-y-1.5">
            <label htmlFor={reasonInputId} className="block text-xs font-medium text-slate-700">
              {requiresReason ? 'Reason (required)' : 'Note (optional)'}
            </label>
            <Textarea
              id={reasonInputId}
              rows={2}
              value={statusReason}
              onChange={(event) => setStatusReason(event.target.value)}
              placeholder={
                requiresReason
                  ? 'Explain why this action is being taken...'
                  : 'Optional note for audit trail...'
              }
            />
            {requiresReason && statusReason.trim().length === 0 ? (
              <p className="text-xs text-rose-700">Please enter a reason to continue.</p>
            ) : null}
          </div>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

