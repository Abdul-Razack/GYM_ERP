'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { AssignmentFormDialog } from '@/components/assignments/assignment-form-dialog';
import { StatusBadge, formatGenderLabel } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { DataTable, type DataTableColumn } from '@/components/shared/data-table';
import { ErrorState } from '@/components/shared/error-state';
import { DetailPageSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { CertificationFormDialog } from '@/components/trainers/certification-form-dialog';
import { TrainerFormDialog } from '@/components/trainers/trainer-form-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, type TabDefinition } from '@/components/ui/tabs';
import { typedApiRequest, useList, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canDeleteTrainers,
  canManageAssignments,
  canManageTrainers,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import {
  formatDate,
  formatPhone,
  getCertificationStatusBadge,
  getInitials,
} from '@/lib/format';

type TrainerDetail = ApiSchemas['TrainerDetailViewDto'];
type CertificationRecord = ApiSchemas['TrainerCertificationViewDto'];
type AssignmentRecord = ApiSchemas['TrainerAssignmentViewDto'];
type DeleteTrainerResponse = ApiSchemas['DeleteTrainerResponseDto'];

const RELATED_RECORDS_DELETE_MESSAGE =
  'This trainer has records and cannot be deleted. Mark them inactive instead.';

function DetailField({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-sm text-slate-900">{value}</dd>
    </div>
  );
}

export interface TrainerDetailViewProps {
  trainerId: string;
  onDeleted?: () => void;
}

export function TrainerDetailView({ trainerId, onDeleted }: TrainerDetailViewProps) {
  const { activeGym, isBranchScoped } = useActiveGym();

  const [activeTab, setActiveTab] = useState<'overview' | 'certifications' | 'members'>('overview');
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [certDialogState, setCertDialogState] = useState<{
    open: boolean;
    certification: CertificationRecord | null;
  }>({ open: false, certification: null });
  const [certToDelete, setCertToDelete] = useState<CertificationRecord | null>(null);

  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [assignmentAction, setAssignmentAction] = useState<{
    assignment: AssignmentRecord;
    mode: 'complete' | 'cancel';
  } | null>(null);

  const canEdit = canManageTrainers(activeGym?.role, isBranchScoped);
  const canDelete = canDeleteTrainers(activeGym?.role, isBranchScoped);
  const canAssignMembers = canManageAssignments(activeGym?.role);

  const trainerQuery = useOne('/api/v1/trainers/{trainerId}', {
    params: { trainerId },
    enabled: trainerId.length > 0,
  });

  const assignmentsQuery = useList('/api/v1/trainer-assignments', {
    query: { trainerId, limit: 100, offset: 0 },
    enabled: activeTab === 'members' && trainerId.length > 0,
  });

  const deleteTrainerMutation = useMutate<string, DeleteTrainerResponse>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/trainers/{trainerId}', {
        method: 'delete',
        params: { trainerId: id },
      }),
    invalidateKeys: [['/api/v1/trainers']],
    successMessage: 'Trainer deleted.',
    silentErrorToast: true,
    onSuccess: () => {
      onDeleted?.();
    },
    onError: (err) => {
      if (err.status === 409 || err.status === 422) {
        setDeleteError(RELATED_RECORDS_DELETE_MESSAGE);
      } else {
        setDeleteError(err.message);
      }
    },
  });

  const deactivateTrainerMutation = useMutate<string, TrainerDetail>({
    mutationFn: (id) =>
      typedApiRequest('/api/v1/trainers/{trainerId}', {
        method: 'patch',
        params: { trainerId: id },
        body: { status: 'INACTIVE' },
      }),
    invalidateKeys: [['/api/v1/trainers'], ['/api/v1/trainers/{trainerId}']],
    successMessage: 'Trainer marked inactive.',
    onSuccess: () => {
      setDeleteError(null);
    },
  });

  const deleteCertMutation = useMutate<string, DeleteTrainerResponse>({
    mutationFn: (certId) =>
      typedApiRequest('/api/v1/trainers/{trainerId}/certifications/{certId}', {
        method: 'delete',
        params: { trainerId, certId },
      }),
    invalidateKeys: [['/api/v1/trainers'], ['/api/v1/trainers/{trainerId}']],
    successMessage: 'Certification removed.',
  });

  const updateAssignmentMutation = useMutate<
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

  const sortedAssignments = useMemo(() => {
    const items = [...(assignmentsQuery.data?.items ?? [])];
    items.sort((a, b) => {
      if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
      if (a.status !== 'ACTIVE' && b.status === 'ACTIVE') return 1;
      return b.startDate.localeCompare(a.startDate);
    });
    return items;
  }, [assignmentsQuery.data?.items]);

  const certificationColumns: readonly DataTableColumn<CertificationRecord>[] = useMemo(() => {
    const base: DataTableColumn<CertificationRecord>[] = [
      {
        key: 'certificationName',
        header: 'Certification',
        render: (row) => row.certificationName,
      },
      {
        key: 'issuingOrganization',
        header: 'Issuing body',
        render: (row) => row.issuingOrganization ?? '—',
      },
      {
        key: 'issuedAt',
        header: 'Issued on',
        render: (row) => formatDate(row.issuedAt),
      },
      {
        key: 'expiresAt',
        header: 'Expires on',
        render: (row) => formatDate(row.expiresAt),
      },
      {
        key: 'validity',
        header: 'Status',
        render: (row) => {
          const badge = getCertificationStatusBadge(row.expiresAt);
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      },
    ];

    if (canEdit) {
      base.push({
        key: 'actions',
        header: 'Actions',
        render: (row) => (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setCertDialogState({ open: true, certification: row })}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setCertToDelete(row)}
            >
              Delete
            </Button>
          </div>
        ),
      });
    }

    return base;
  }, [canEdit]);

  const memberAssignmentColumns: readonly DataTableColumn<AssignmentRecord>[] = useMemo(() => {
    const base: DataTableColumn<AssignmentRecord>[] = [
      {
        key: 'member',
        header: 'Member',
        render: (row) => (
          <div>
            <Link
              href={`/dashboard/members/${row.memberId}`}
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

    if (canAssignMembers) {
      base.push({
        key: 'actions',
        header: 'Actions',
        render: (row) =>
          row.status === 'ACTIVE' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAssignmentAction({ assignment: row, mode: 'complete' })}
              >
                End assignment
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setAssignmentAction({ assignment: row, mode: 'cancel' })}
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
  }, [canAssignMembers]);

  if (trainerQuery.isLoading) {
    return <DetailPageSkeleton label="Loading trainer profile..." />;
  }

  if (trainerQuery.error || !trainerQuery.data) {
    return (
      <ErrorState
        message={trainerQuery.error?.message ?? 'Trainer profile could not be loaded.'}
        onRetry={() => void trainerQuery.refetch()}
      />
    );
  }

  const trainer = trainerQuery.data;

  const tabs: TabDefinition[] = [
    {
      id: 'overview',
      label: 'Overview',
      content: (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>Trainer overview</CardTitle>
              {canEdit ? (
                <Button variant="ghost" size="sm" onClick={() => setEditOpen(true)}>
                  <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                  Edit trainer
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-2">
                <DetailField label="Trainer code" value={trainer.trainerCode} />
                <DetailField
                  label="Status"
                  value={<StatusBadge kind="trainer" status={trainer.status} />}
                />
                <DetailField label="Phone" value={formatPhone(trainer.phone)} />
                <DetailField label="Email" value={trainer.email ?? '—'} />
                <DetailField label="Date of birth" value={formatDate(trainer.dateOfBirth)} />
                <DetailField label="Gender" value={formatGenderLabel(trainer.gender)} />
                <DetailField label="Hired on" value={formatDate(trainer.hiredAt)} />
                <DetailField label="Active members" value={String(trainer.activeAssignmentCount)} />
                <div className="sm:col-span-2">
                  <DetailField label="Bio" value={trainer.bio ?? '—'} />
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Specialties</CardTitle>
            </CardHeader>
            <CardContent>
              {trainer.specialties.length === 0 ? (
                <p className="text-sm text-slate-600">No specialties assigned yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {trainer.specialties.map((item) => (
                    <Badge key={item.id} variant="neutral">
                      {item.specialty?.name ?? 'Specialty'}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ),
    },
    {
      id: 'certifications',
      label: 'Certifications',
      badge: trainer.certifications.length,
      content: (
        <div className="space-y-4">
          {canEdit ? (
            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={() => setCertDialogState({ open: true, certification: null })}
              >
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                Add certification
              </Button>
            </div>
          ) : null}

          <DataTable
            caption="Trainer certifications"
            columns={certificationColumns}
            rows={trainer.certifications}
            getRowKey={(row) => row.id}
            emptyTitle="No certifications recorded"
            emptyDescription="Certifications and expiry dates for this trainer will appear here."
          />
        </div>
      ),
    },
    {
      id: 'members',
      label: 'Members',
      badge: trainer.activeAssignmentCount,
      content: (
        <div className="space-y-4">
          {canAssignMembers && trainer.status === 'ACTIVE' ? (
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setAssignDialogOpen(true)}>
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                Assign member
              </Button>
            </div>
          ) : null}

          {assignmentsQuery.error ? (
            <ErrorState
              message={assignmentsQuery.error.message}
              onRetry={() => void assignmentsQuery.refetch()}
            />
          ) : assignmentsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={canAssignMembers ? 6 : 5} />
          ) : (
            <DataTable
              caption="Assigned members"
              columns={memberAssignmentColumns}
              rows={sortedAssignments}
              getRowKey={(row) => row.id}
              emptyTitle="No member assignments yet"
              emptyDescription="Active and past coaching assignments for this trainer will appear here."
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-teal-700 text-lg font-bold text-white"
          >
            {getInitials(trainer.firstName, trainer.lastName)}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1
                id="page-heading"
                tabIndex={-1}
                className="text-2xl font-bold tracking-tight text-slate-900 focus:outline-none"
              >
                {trainer.firstName} {trainer.lastName}
              </h1>
              <StatusBadge kind="trainer" status={trainer.status} />
            </div>
            <p className="text-sm text-slate-600">
              {trainer.trainerCode} • Hired {formatDate(trainer.hiredAt)} •{' '}
              {trainer.activeAssignmentCount} active{' '}
              {trainer.activeAssignmentCount === 1 ? 'member' : 'members'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil aria-hidden="true" className="h-4 w-4" />
              Edit trainer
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
              Delete trainer
            </Button>
          ) : null}
        </div>
      </div>

      {deleteError ? (
        <div className="space-y-3">
          <ErrorState title="Unable to delete trainer" message={deleteError} />
          {canEdit && trainer.status !== 'INACTIVE' ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                disabled={deactivateTrainerMutation.isPending}
                onClick={() => void deactivateTrainerMutation.mutateAsync(trainer.id)}
              >
                Mark inactive instead
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <Tabs
        ariaLabel="Trainer sections"
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(next) => setActiveTab(next as typeof activeTab)}
      />

      {canEdit && editOpen ? (
        <TrainerFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          trainer={trainer}
        />
      ) : null}

      {canEdit && certDialogState.open ? (
        <CertificationFormDialog
          open={certDialogState.open}
          onOpenChange={(nextOpen) =>
            setCertDialogState((prev) => ({
              open: nextOpen,
              certification: nextOpen ? prev.certification : null,
            }))
          }
          trainerId={trainer.id}
          certification={certDialogState.certification}
        />
      ) : null}

      {canAssignMembers && assignDialogOpen ? (
        <AssignmentFormDialog
          open={assignDialogOpen}
          onOpenChange={setAssignDialogOpen}
          lockedTrainer={{
            id: trainer.id,
            firstName: trainer.firstName,
            lastName: trainer.lastName,
            code: trainer.trainerCode,
          }}
        />
      ) : null}

      {canDelete && confirmDeleteOpen ? (
        <ConfirmDialog
          open={confirmDeleteOpen}
          title={`Delete ${trainer.firstName} ${trainer.lastName}?`}
          description="This permanently removes the trainer profile. Trainers with past or active assignments cannot be deleted."
          confirmLabel="Delete trainer"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => {
            setConfirmDeleteOpen(false);
            void deleteTrainerMutation.mutateAsync(trainer.id).catch(() => undefined);
          }}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      ) : null}

      {canEdit && certToDelete ? (
        <ConfirmDialog
          open={Boolean(certToDelete)}
          title={`Delete ${certToDelete.certificationName}?`}
          description="This permanently removes this certification from the trainer profile."
          confirmLabel="Delete certification"
          cancelLabel="Cancel"
          destructive
          onConfirm={() => {
            const id = certToDelete.id;
            setCertToDelete(null);
            void deleteCertMutation.mutateAsync(id).catch(() => undefined);
          }}
          onCancel={() => setCertToDelete(null)}
        />
      ) : null}

      {canAssignMembers && assignmentAction ? (
        <ConfirmDialog
          open={Boolean(assignmentAction)}
          title={
            assignmentAction.mode === 'complete'
              ? `End assignment for ${assignmentAction.assignment.memberFirstName} ${assignmentAction.assignment.memberLastName}?`
              : `Cancel assignment for ${assignmentAction.assignment.memberFirstName} ${assignmentAction.assignment.memberLastName}?`
          }
          description={
            assignmentAction.mode === 'complete'
              ? "Marks this coaching assignment as completed with today's end date."
              : 'Marks this coaching assignment as cancelled.'
          }
          confirmLabel={
            assignmentAction.mode === 'complete' ? 'End assignment' : 'Cancel assignment'
          }
          cancelLabel="Keep active"
          destructive={assignmentAction.mode === 'cancel'}
          onConfirm={() => {
            const current = assignmentAction;
            setAssignmentAction(null);
            void updateAssignmentMutation
              .mutateAsync({
                assignmentId: current.assignment.id,
                status: current.mode === 'complete' ? 'COMPLETED' : 'CANCELLED',
              })
              .catch(() => undefined);
          }}
          onCancel={() => setAssignmentAction(null)}
        />
      ) : null}
    </div>
  );
}

