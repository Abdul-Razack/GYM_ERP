'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus, RefreshCw } from 'lucide-react';
import { AssignmentFormDialog } from '@/components/assignments/assignment-form-dialog';
import { InvoiceDrawer } from '@/components/billing/invoice-drawer';
import { InvoiceFormSheet } from '@/components/billing/invoice-form-sheet';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { SubscriptionDetailDrawer } from '@/components/subscriptions/subscription-detail-drawer';
import { SubscriptionFormDialog } from '@/components/subscriptions/subscription-form-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Tabs, type TabDefinition } from '@/components/ui/tabs';
import { typedApiRequest, useList, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  diffIsoDateDays,
  formatDate,
  formatDateTime,
  formatDaysLeft,
  formatMoney,
  formatPhone,
  getTodayIstDateInput,
  toDateInputValue,
} from '@/lib/format';
import { formatGenderLabel, StatusBadge } from './member-status-badge';

type MemberRecord = ApiSchemas['MemberViewDto'];
type BranchRecord = ApiSchemas['BranchViewDto'];
type SubscriptionRecord = ApiSchemas['SubscriptionViewDto'];
type AttendanceRecord = ApiSchemas['AttendanceRecordViewDto'];
type MemberInvoiceRecord = ApiSchemas['MemberInvoiceViewDto'];
type TrainerAssignmentRecord = ApiSchemas['TrainerAssignmentViewDto'];

const ATTENDANCE_METHOD_LABELS: Record<string, string> = {
  MANUAL: 'Manual desk',
  QR_CODE: 'QR code',
  BIOMETRIC: 'Biometric',
  RFID: 'RFID card',
  FACE_RECOGNITION: 'Face scan',
  MOBILE_APP: 'Mobile app',
};

function DetailField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900">{value}</dd>
    </div>
  );
}

export interface MemberDetailTabsProps {
  member: MemberRecord;
  branches: readonly BranchRecord[];
  canEdit: boolean;
  canViewInvoices: boolean;
  canManageSubscriptions: boolean;
  canManageAssignments: boolean;
  isBranchScoped: boolean;
  scopedBranchId: string | null;
  onEditClick: () => void;
}

export function MemberDetailTabs({
  member,
  branches,
  canEdit,
  canViewInvoices,
  canManageSubscriptions,
  canManageAssignments,
  isBranchScoped,
  scopedBranchId,
  onEditClick,
}: MemberDetailTabsProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'subscriptions' | 'attendance' | 'invoices'>(
    'overview',
  );
  const [subFormState, setSubFormState] = useState<{
    open: boolean;
    mode: 'add' | 'renew';
  }>({ open: false, mode: 'add' });
  const [selectedSubscriptionId, setSelectedSubscriptionId] = useState<string | null>(null);
  const [assignTrainerOpen, setAssignTrainerOpen] = useState(false);
  const [invoiceFormState, setInvoiceFormState] = useState<{
    open: boolean;
    subscriptionId: string | null;
  }>({ open: false, subscriptionId: null });
  const [invoiceDrawerState, setInvoiceDrawerState] = useState<{
    invoiceId: string | null;
    initialAction: 'payment' | null;
  }>({ invoiceId: null, initialAction: null });

  const branchNameById = useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch.name])),
    [branches],
  );

  const activeAssignmentQuery = useList('/api/v1/trainer-assignments', {
    query: { memberId: member.id, status: 'ACTIVE', limit: 10, offset: 0 },
    enabled: activeTab === 'overview',
  });

  const completePreviousAssignmentMutation = useMutate<string, TrainerAssignmentRecord>({
    mutationFn: (assignmentId) =>
      typedApiRequest('/api/v1/trainer-assignments/{assignmentId}', {
        method: 'patch',
        params: { assignmentId },
        body: {
          status: 'COMPLETED',
          endDate: new Date().toISOString(),
        },
      }),
    invalidateKeys: [
      ['/api/v1/trainer-assignments'],
      ['/api/v1/trainers'],
      ['/api/v1/trainers/{trainerId}'],
      ['/api/v1/members/{memberId}'],
    ],
    silentSuccessToast: true,
  });

  const subscriptionsQuery = useList('/api/v1/subscriptions', {
    query: { memberId: member.id, limit: 100, offset: 0 },
    enabled: activeTab === 'subscriptions',
  });

  const attendanceQuery = useList('/api/v1/attendance', {
    query: { memberId: member.id, limit: 20, offset: 0 },
    enabled: activeTab === 'attendance',
  });

  const invoicesQuery = useList('/api/v1/member-invoices', {
    query: { memberId: member.id, limit: 100, offset: 0 },
    enabled: canViewInvoices && (activeTab === 'overview' || activeTab === 'invoices'),
  });

  const gymQuery = useOne('/api/v1/gyms/{gymId}', {
    params: { gymId: member.gymId },
    enabled: canViewInvoices && activeTab === 'overview',
  });

  const outstandingSummary = useMemo(() => {
    const items = invoicesQuery.data?.items ?? [];
    const currency = items[0]?.currency ?? gymQuery.data?.currency ?? 'INR';
    let total = 0;
    for (const inv of items) {
      if (inv.status !== 'CANCELLED' && inv.status !== 'PAID') {
        total += Number(inv.balanceDue);
      }
    }
    return {
      total: Math.round((total + Number.EPSILON) * 100) / 100,
      currency,
    };
  }, [gymQuery.data?.currency, invoicesQuery.data?.items]);

  const memberSubscriptions = useMemo(
    () => subscriptionsQuery.data?.items ?? [],
    [subscriptionsQuery.data?.items],
  );

  const latestSubscriptionForRenew = useMemo(() => {
    const active = memberSubscriptions.find((s) => s.status === 'ACTIVE');
    return active ?? memberSubscriptions[0] ?? null;
  }, [memberSubscriptions]);

  const renewStartDate = useMemo(() => {
    if (!latestSubscriptionForRenew) return getTodayIstDateInput();
    const todayIst = getTodayIstDateInput();
    const endDatePart = toDateInputValue(latestSubscriptionForRenew.endDate);
    if (
      (latestSubscriptionForRenew.status === 'ACTIVE' ||
        latestSubscriptionForRenew.status === 'PENDING') &&
      endDatePart &&
      diffIsoDateDays(todayIst, endDatePart) > 0
    ) {
      return endDatePart;
    }
    return todayIst;
  }, [latestSubscriptionForRenew]);

  const activeDaysLeftLabel = formatDaysLeft(member.activeEndDate);
  const activeAssignment = activeAssignmentQuery.data?.items[0] ?? null;

  const subscriptionColumns: readonly DataTableColumn<SubscriptionRecord>[] = useMemo(
    () => [
      {
        key: 'plan',
        header: 'Plan',
        render: (sub) => `${sub.planName} — ${sub.planVersionName}`,
      },
      {
        key: 'price',
        header: 'Price',
        render: (sub) => formatMoney(sub.price, sub.currency),
      },
      {
        key: 'startDate',
        header: 'Start date',
        render: (sub) => formatDate(sub.startDate),
      },
      {
        key: 'endDate',
        header: 'End date',
        render: (sub) => formatDate(sub.endDate),
      },
      {
        key: 'frozenDays',
        header: 'Frozen days',
        render: (sub) => `${sub.frozenDaysUsed} / ${sub.maxFreezeDays} d`,
      },
      {
        key: 'status',
        header: 'Status',
        render: (sub) => <StatusBadge kind="subscription" status={sub.status} />,
      },
    ],
    [],
  );

  const attendanceColumns: readonly DataTableColumn<AttendanceRecord>[] = useMemo(
    () => [
      {
        key: 'checkInTime',
        header: 'Check-in',
        render: (row) => formatDateTime(row.checkInTime),
      },
      {
        key: 'checkOutTime',
        header: 'Check-out',
        render: (row) => (row.checkOutTime ? formatDateTime(row.checkOutTime) : 'Active session'),
      },
      {
        key: 'durationMinutes',
        header: 'Duration',
        render: (row) =>
          row.durationMinutes !== null ? `${row.durationMinutes} min` : 'In progress',
      },
      {
        key: 'method',
        header: 'Method',
        render: (row) => ATTENDANCE_METHOD_LABELS[row.method] ?? row.method,
      },
      {
        key: 'branchId',
        header: 'Branch',
        render: (row) => branchNameById.get(row.branchId) ?? 'Assigned branch',
      },
    ],
    [branchNameById],
  );

  const invoiceColumns: readonly DataTableColumn<MemberInvoiceRecord>[] = useMemo(
    () => [
      {
        key: 'invoiceNumber',
        header: 'Invoice #',
        render: (row) => row.invoiceNumber,
      },
      {
        key: 'planName',
        header: 'Plan',
        render: (row) => row.planName ?? '—',
      },
      {
        key: 'totalAmount',
        header: 'Amount',
        render: (row) => formatMoney(row.totalAmount, row.currency),
      },
      {
        key: 'amountPaid',
        header: 'Paid',
        render: (row) => formatMoney(row.amountPaid, row.currency),
      },
      {
        key: 'balanceDue',
        header: 'Balance',
        render: (row) => formatMoney(row.balanceDue, row.currency),
      },
      {
        key: 'dueDate',
        header: 'Due date',
        render: (row) => formatDate(row.dueDate),
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="invoice" status={row.status} />,
      },
      {
        key: 'paidAt',
        header: 'Paid on',
        render: (row) => formatDateTime(row.paidAt),
      },
      {
        key: 'actions',
        header: 'Actions',
        render: (row) =>
          row.status !== 'CANCELLED' && row.status !== 'PAID' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={(event) => {
                event.stopPropagation();
                setInvoiceDrawerState({ invoiceId: row.id, initialAction: 'payment' });
              }}
            >
              Record payment
            </Button>
          ) : (
            '—'
          ),
      },
    ],
    [],
  );

  const tabs: TabDefinition[] = [
    {
      id: 'overview',
      label: 'Overview',
      content: (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle>Member profile</CardTitle>
              {canEdit ? (
                <Button variant="outline" size="sm" onClick={onEditClick}>
                  <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                  Edit profile
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2">
                <DetailField label="Member code" value={member.memberCode} />
                <DetailField
                  label="Branch"
                  value={
                    member.branchId
                      ? (branchNameById.get(member.branchId) ?? 'Assigned branch')
                      : 'Unassigned'
                  }
                />
                <DetailField
                  label="Active plan"
                  value={member.activePlanName ?? 'No active plan'}
                />
                <DetailField
                  label="Expires on"
                  value={
                    member.activeEndDate ? (
                      <span>
                        {formatDate(member.activeEndDate)}
                        {activeDaysLeftLabel ? (
                          <span className="ml-1.5 text-xs text-slate-500">
                            ({activeDaysLeftLabel})
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      '—'
                    )
                  }
                />
                <DetailField label="Phone" value={formatPhone(member.phone)} />
                <DetailField label="Email" value={member.email ?? '—'} />
                <DetailField label="Date of birth" value={formatDate(member.dateOfBirth)} />
                <DetailField label="Gender" value={formatGenderLabel(member.gender)} />
                <DetailField label="Joined on" value={formatDate(member.joinedAt)} />
                <DetailField
                  label="Status"
                  value={<StatusBadge kind="member" status={member.status} />}
                />
                {canViewInvoices ? (
                  <DetailField
                    label="Outstanding balance"
                    value={
                      invoicesQuery.isLoading ? (
                        <span className="text-slate-500">Checking balance...</span>
                      ) : (
                        <span
                          className={
                            outstandingSummary.total > 0
                              ? 'font-semibold text-amber-800'
                              : 'font-medium text-slate-900'
                          }
                        >
                          {formatMoney(outstandingSummary.total, outstandingSummary.currency)}
                        </span>
                      )
                    }
                  />
                ) : null}
                <div className="sm:col-span-2">
                  <DetailField
                    label="Assigned trainer"
                    value={
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {activeAssignmentQuery.isLoading ? (
                          <span className="text-slate-500">Checking assignment...</span>
                        ) : activeAssignment ? (
                          <Link
                            href={`/dashboard/trainers/${activeAssignment.trainerId}`}
                            className="font-medium text-teal-800 hover:underline"
                          >
                            {activeAssignment.trainerFirstName} {activeAssignment.trainerLastName} (
                            {activeAssignment.trainerCode})
                          </Link>
                        ) : (
                          <span>No trainer assigned</span>
                        )}
                        {canManageAssignments && member.status === 'ACTIVE' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setAssignTrainerOpen(true)}
                          >
                            {activeAssignment ? 'Change trainer' : 'Assign trainer'}
                          </Button>
                        ) : null}
                      </div>
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <DetailField label="Address" value={member.address ?? '—'} />
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Emergency contact</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-4">
                <DetailField
                  label="Contact name"
                  value={member.emergencyContactName ?? 'Not provided'}
                />
                <DetailField
                  label="Contact phone"
                  value={formatPhone(member.emergencyContactPhone)}
                />
              </dl>
            </CardContent>
          </Card>
        </div>
      ),
    },
    {
      id: 'subscriptions',
      label: 'Subscriptions',
      content: (
        <div className="space-y-4">
          {canManageSubscriptions && member.status === 'ACTIVE' ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {latestSubscriptionForRenew ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSubFormState({ open: true, mode: 'renew' })}
                >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  Renew
                </Button>
              ) : null}
              <Button
                size="sm"
                onClick={() => setSubFormState({ open: true, mode: 'add' })}
              >
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                Add subscription
              </Button>
            </div>
          ) : null}

          {subscriptionsQuery.error ? (
            <ErrorState
              message={subscriptionsQuery.error.message}
              onRetry={() => void subscriptionsQuery.refetch()}
            />
          ) : subscriptionsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={6} />
          ) : (
            <DataTable
              caption="Member subscriptions"
              columns={subscriptionColumns}
              rows={memberSubscriptions}
              getRowKey={(row) => row.id}
              onRowClick={(row) => setSelectedSubscriptionId(row.id)}
              emptyTitle="No subscriptions yet"
              emptyDescription="Subscriptions assigned to this member will appear here."
            />
          )}
        </div>
      ),
    },
    {
      id: 'attendance',
      label: 'Attendance',
      content: (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-600">Showing recent visits for {member.memberCode}.</p>
            <Link
              href={`/dashboard/attendance?member=${encodeURIComponent(member.memberCode)}`}
              className="text-sm font-semibold text-teal-800 hover:underline"
            >
              View all
            </Link>
          </div>

          {attendanceQuery.error ? (
            <ErrorState
              message={attendanceQuery.error.message}
              onRetry={() => void attendanceQuery.refetch()}
            />
          ) : attendanceQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : (
            <DataTable
              caption="Last 20 member check-ins"
              columns={attendanceColumns}
              rows={attendanceQuery.data?.items ?? []}
              getRowKey={(row) => row.id}
              emptyTitle="No check-ins recorded"
              emptyDescription="The last 20 branch check-ins for this member will appear here."
            />
          )}
        </div>
      ),
    },
  ];

  if (canViewInvoices) {
    tabs.push({
      id: 'invoices',
      label: 'Invoices',
      content: (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600">
              Outstanding balance:{' '}
              <span className="font-semibold text-slate-900">
                {formatMoney(outstandingSummary.total, outstandingSummary.currency)}
              </span>
            </p>
            <Button
              size="sm"
              onClick={() => setInvoiceFormState({ open: true, subscriptionId: null })}
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              New invoice
            </Button>
          </div>

          {invoicesQuery.error ? (
            <ErrorState
              message={invoicesQuery.error.message}
              onRetry={() => void invoicesQuery.refetch()}
            />
          ) : invoicesQuery.isLoading ? (
            <TableSkeleton rows={4} columns={9} />
          ) : (
            <DataTable
              caption="Member invoices"
              columns={invoiceColumns}
              rows={invoicesQuery.data?.items ?? []}
              getRowKey={(row) => row.id}
              onRowClick={(row) =>
                setInvoiceDrawerState({ invoiceId: row.id, initialAction: null })
              }
              emptyTitle="No invoices yet"
              emptyDescription="Billing invoices issued to this member will appear here."
            />
          )}
        </div>
      ),
    });
  }

  return (
    <>
      <Tabs
        ariaLabel="Member sections"
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(next) => setActiveTab(next as typeof activeTab)}
      />

      {canManageSubscriptions && subFormState.open ? (
        <SubscriptionFormDialog
          open={subFormState.open}
          onOpenChange={(nextOpen) => setSubFormState((prev) => ({ ...prev, open: nextOpen }))}
          branches={branches}
          isBranchScoped={isBranchScoped}
          scopedBranchId={scopedBranchId}
          lockedMember={member}
          initialPlanId={
            subFormState.mode === 'renew' ? (latestSubscriptionForRenew?.planId ?? null) : null
          }
          initialStartDate={subFormState.mode === 'renew' ? renewStartDate : null}
          titleOverride={subFormState.mode === 'renew' ? 'Renew subscription' : 'Add subscription'}
          onCreateInvoice={(saved) =>
            setInvoiceFormState({ open: true, subscriptionId: saved.id })
          }
        />
      ) : null}

      {canViewInvoices ? (
        <>
          <InvoiceFormSheet
            open={invoiceFormState.open}
            onOpenChange={(nextOpen) =>
              setInvoiceFormState((prev) => ({ ...prev, open: nextOpen }))
            }
            lockedMember={{
              id: member.id,
              firstName: member.firstName,
              lastName: member.lastName,
              memberCode: member.memberCode,
            }}
            defaultSubscriptionId={invoiceFormState.subscriptionId}
          />
          {invoiceDrawerState.invoiceId ? (
            <InvoiceDrawer
              open={Boolean(invoiceDrawerState.invoiceId)}
              invoiceId={invoiceDrawerState.invoiceId}
              initialAction={invoiceDrawerState.initialAction}
              onOpenChange={(nextOpen) => {
                if (!nextOpen) setInvoiceDrawerState({ invoiceId: null, initialAction: null });
              }}
            />
          ) : null}
        </>
      ) : null}

      {selectedSubscriptionId ? (
        <SubscriptionDetailDrawer
          open={Boolean(selectedSubscriptionId)}
          subscriptionId={selectedSubscriptionId}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setSelectedSubscriptionId(null);
          }}
          branches={branches}
        />
      ) : null}

      {canManageAssignments && assignTrainerOpen ? (
        <AssignmentFormDialog
          open={assignTrainerOpen}
          onOpenChange={setAssignTrainerOpen}
          lockedMember={{
            id: member.id,
            firstName: member.firstName,
            lastName: member.lastName,
            code: member.memberCode,
          }}
          onSaved={(saved) => {
            if (activeAssignment && saved.id !== activeAssignment.id) {
              void completePreviousAssignmentMutation
                .mutateAsync(activeAssignment.id)
                .catch(() => undefined);
            }
          }}
        />
      ) : null}
    </>
  );
}
