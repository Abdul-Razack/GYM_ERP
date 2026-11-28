'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { PlanFormDialog, pickCurrentPlanVersion } from '@/components/plans/plan-form-dialog';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { DetailPageSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, type TabDefinition } from '@/components/ui/tabs';
import { typedApiRequest, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessPlansScreen, canDeletePlans, canManagePlans } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';

type PlanRecord = ApiSchemas['PlanViewDto'];
type PlanVersionRecord = ApiSchemas['PlanVersionViewDto'];
type DeletePlanResult = ApiSchemas['DeletePlanResponseDto'];
type UpdatePlanDto = ApiSchemas['UpdatePlanDto'];

const PLAN_IN_USE_DELETE_MESSAGE = 'This plan is in use. Mark it inactive instead.';

function DetailField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900">{value}</dd>
    </div>
  );
}

export default function PlanDetailPage() {
  const params = useParams<{ planId: string }>();
  const router = useRouter();
  const { activeGym, isBranchScoped } = useActiveGym();

  const [activeTab, setActiveTab] = useState<'overview' | 'versions'>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const planId = typeof params.planId === 'string' ? params.planId : '';
  const roleAllowed = canAccessPlansScreen(activeGym?.role);
  const canEdit = canManagePlans(activeGym?.role, isBranchScoped);
  const canDelete = canDeletePlans(activeGym?.role, isBranchScoped);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const planQuery = useOne('/api/v1/plans/{planId}', {
    params: { planId },
    enabled: roleAllowed && planId.length > 0,
  });

  const versionsQuery = useOne('/api/v1/plans/{planId}/versions', {
    params: { planId },
    enabled: roleAllowed && planId.length > 0 && activeTab === 'versions',
  });

  const deleteMutation = useMutate<string, DeletePlanResult>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/plans/{planId}', {
        method: 'delete',
        params: { planId: id },
      }),
    invalidateKeys: [['/api/v1/plans']],
    successMessage: 'Plan deleted.',
    silentErrorToast: true,
    onSuccess: () => {
      router.replace('/dashboard/plans');
    },
    onError: (err) => {
      if (err.status === 409 || err.status === 422) {
        setDeleteError(PLAN_IN_USE_DELETE_MESSAGE);
      } else {
        setDeleteError(err.message);
      }
    },
  });

  const deactivateMutation = useMutate<{ id: string; payload: UpdatePlanDto }, PlanRecord>({
    mutationFn: ({ id, payload }) =>
      typedApiRequest('/api/v1/plans/{planId}', {
        method: 'patch',
        params: { planId: id },
        body: payload,
      }),
    invalidateKeys: [['/api/v1/plans'], ['/api/v1/plans/{planId}']],
    successMessage: 'Plan marked inactive.',
    onSuccess: () => {
      setDeleteError(null);
    },
  });

  const versionColumns: readonly DataTableColumn<PlanVersionRecord>[] = useMemo(
    () => [
      {
        key: 'version',
        header: 'Version',
        render: (row) => <span className="font-semibold text-slate-900">v{row.version}</span>,
      },
      {
        key: 'name',
        header: 'Label',
        render: (row) => row.name,
      },
      {
        key: 'price',
        header: 'Price',
        render: (row) => formatMoney(row.price, row.currency),
      },
      {
        key: 'durationDays',
        header: 'Duration',
        render: (row) => `${row.durationDays} days`,
      },
      {
        key: 'maxFreezeDays',
        header: 'Max freeze days',
        render: (row) => `${row.maxFreezeDays} days`,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => (
          <Badge variant={row.isActive ? 'success' : 'neutral'}>
            {row.isActive ? 'Active' : 'Retired'}
          </Badge>
        ),
      },
      {
        key: 'effectiveFrom',
        header: 'Effective from',
        render: (row) => formatDateTime(row.effectiveFrom),
      },
    ],
    [],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  if (planQuery.isLoading) {
    return <DetailPageSkeleton label="Loading membership plan..." />;
  }

  if (planQuery.error || !planQuery.data) {
    return (
      <div className="space-y-4">
        <Link
          href="/dashboard/plans"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Back to Plans
        </Link>
        <ErrorState
          message={planQuery.error?.message ?? 'Membership plan could not be loaded.'}
          onRetry={() => void planQuery.refetch()}
        />
      </div>
    );
  }

  const plan = planQuery.data;
  const currentVersion = pickCurrentPlanVersion(plan);

  const tabs: TabDefinition[] = [
    {
      id: 'overview',
      label: 'Overview',
      content: (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>Plan details</CardTitle>
              {canEdit ? (
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                  <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                  Edit plan
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="grid gap-4 sm:grid-cols-2">
                <DetailField label="Plan name" value={plan.name} />
                <DetailField label="Plan code" value={plan.code} />
                <DetailField
                  label="Status"
                  value={
                    <Badge variant={plan.isActive ? 'success' : 'neutral'}>
                      {plan.isActive ? 'Active' : 'Inactive'}
                    </Badge>
                  }
                />
                <DetailField
                  label="Current version"
                  value={currentVersion ? `v${currentVersion.version}` : 'No version'}
                />
                <DetailField
                  label="Duration"
                  value={currentVersion ? `${currentVersion.durationDays} days` : '—'}
                />
                <DetailField
                  label="Price"
                  value={currentVersion ? formatMoney(currentVersion.price, currentVersion.currency) : '—'}
                />
                <DetailField
                  label="Max freeze days"
                  value={currentVersion ? `${currentVersion.maxFreezeDays} days` : '—'}
                />
                <DetailField label="Updated on" value={formatDateTime(plan.updatedAt)} />
                <div className="sm:col-span-2">
                  <DetailField label="Description" value={plan.description ?? '—'} />
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Pricing policy</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-slate-600">
              <p>Existing members keep the price they bought at.</p>
              <p>
                Updating price, duration, currency, or max freeze days publishes a new version for
                upcoming subscriptions.
              </p>
              {isBranchScoped ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  Plans apply across all branches of your gym and can only be edited by gym-wide
                  managers or owners.
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ),
    },
    {
      id: 'versions',
      label: 'Version history',
      content: versionsQuery.error ? (
        <ErrorState
          message={versionsQuery.error.message}
          onRetry={() => void versionsQuery.refetch()}
        />
      ) : versionsQuery.isLoading ? (
        <TableSkeleton rows={4} columns={7} />
      ) : (
        <DataTable
          caption="Read-only history of pricing versions for this plan"
          columns={versionColumns}
          rows={versionsQuery.data ?? []}
          getRowKey={(row) => row.id}
          emptyTitle="No pricing versions yet"
          emptyDescription="Add a version to publish duration and pricing for this plan."
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Link
        href="/dashboard/plans"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-800 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Back to Plans
      </Link>

      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              id="page-heading"
              tabIndex={-1}
              className="text-2xl font-bold tracking-tight text-slate-900 focus:outline-none"
            >
              {plan.name}
            </h1>
            <Badge variant={plan.isActive ? 'success' : 'neutral'}>
              {plan.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <p className="text-sm text-slate-600">
            {plan.code}
            {currentVersion
              ? ` • v${currentVersion.version} • ${formatMoney(currentVersion.price, currentVersion.currency)} • ${currentVersion.durationDays} days`
              : ''}
            {` • Updated ${formatDate(plan.updatedAt)}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil aria-hidden="true" className="h-4 w-4" />
              Edit plan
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
              Delete plan
            </Button>
          ) : null}
        </div>
      </div>

      {deleteError ? (
        <div className="space-y-3">
          <ErrorState title="Unable to delete plan" message={deleteError} />
          {plan.isActive && canEdit ? (
            <div>
              <Button
                variant="outline"
                size="sm"
                disabled={deactivateMutation.isPending}
                onClick={() =>
                  void deactivateMutation.mutateAsync({
                    id: plan.id,
                    payload: { isActive: false },
                  })
                }
              >
                {deactivateMutation.isPending ? 'Marking inactive...' : 'Mark plan inactive'}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <Tabs
        ariaLabel="Plan sections"
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(next) => setActiveTab(next as typeof activeTab)}
      />

      {canEdit ? (
        <PlanFormDialog open={editOpen} onOpenChange={setEditOpen} plan={plan} />
      ) : null}

      {canDelete ? (
        <ConfirmDialog
          open={confirmDeleteOpen}
          title={`Delete ${plan.name}?`}
          description="Plans with existing subscriptions cannot be deleted. You can mark a plan inactive instead so existing members keep their subscriptions."
          confirmLabel="Delete plan"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => {
            setConfirmDeleteOpen(false);
            void deleteMutation.mutateAsync(plan.id).catch(() => undefined);
          }}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      ) : null}
    </div>
  );
}
