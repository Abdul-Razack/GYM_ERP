'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState } from '@/components/shared/error-state';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { DetailPageSkeleton, ListPageSkeleton } from '@/components/ui/skeleton';
import { TrainerDetailView } from '@/components/trainers/trainer-detail-view';
import { TrainerFormDialog } from '@/components/trainers/trainer-form-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { canAccessTrainersScreen, canManageTrainers } from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDate, formatPhone, getCertificationStatusBadge } from '@/lib/format';

type TrainerListItem = ApiSchemas['TrainerListItemViewDto'];
type SpecialtyRecord = ApiSchemas['SpecialtyViewDto'];

const PAGE_SIZE = 20;

const TRAINER_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;

function TrainerOwnProfileView() {
  const trainersQuery = useList('/api/v1/trainers', {
    query: { limit: 10, offset: 0 },
  });

  if (trainersQuery.isLoading) {
    return <DetailPageSkeleton label="Loading your trainer profile..." />;
  }

  if (trainersQuery.error) {
    return (
      <ErrorState
        message={trainersQuery.error.message}
        onRetry={() => void trainersQuery.refetch()}
      />
    );
  }

  const ownTrainer = trainersQuery.data?.items[0] ?? null;

  if (!ownTrainer) {
    return (
      <EmptyState
        title="No trainer profile linked"
        description="Ask a gym owner or manager to link your user account to a trainer profile."
      />
    );
  }

  return <TrainerDetailView trainerId={ownTrainer.id} />;
}

function TrainersListContent() {
  const router = useRouter();
  const { activeGym, isBranchScoped } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [formOpen, setFormOpen] = useState(false);

  const roleAllowed = canAccessTrainersScreen(activeGym?.role);
  const canCreate = canManageTrainers(activeGym?.role, isBranchScoped);
  const isTrainerRole = activeGym?.role === GymRole.TRAINER;

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const statusQuery =
    urlState.status === 'ACTIVE' ||
    urlState.status === 'INACTIVE' ||
    urlState.status === 'SUSPENDED'
      ? urlState.status
      : undefined;

  const trainersQuery = useList('/api/v1/trainers', {
    query: {
      limit: PAGE_SIZE,
      offset: (urlState.page - 1) * PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      status: statusQuery,
      specialtyId: urlState.specialty || undefined,
    },
    enabled: roleAllowed && !isTrainerRole,
  });

  const specialtiesQuery = useList('/api/v1/specialties', {
    enabled: roleAllowed && !isTrainerRole,
  });

  const specialties: readonly SpecialtyRecord[] = useMemo(
    () => specialtiesQuery.data ?? [],
    [specialtiesQuery.data],
  );

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: TRAINER_STATUS_OPTIONS,
      },
      {
        paramKey: 'specialty',
        label: 'Specialty',
        allLabel: 'All specialties',
        options: specialties.map((item) => ({ value: item.id, label: item.name })),
      },
    ],
    [specialties],
  );

  const columns: readonly DataTableColumn<TrainerListItem>[] = useMemo(
    () => [
      {
        key: 'trainerCode',
        header: 'Trainer code',
        render: (row) => (
          <Link
            href={`/dashboard/trainers/${row.id}`}
            className="font-semibold text-teal-800 hover:underline"
          >
            {row.trainerCode}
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
        key: 'specialties',
        header: 'Specialties',
        render: (row) => {
          if (row.specialties.length === 0) return '—';
          const visible = row.specialties.slice(0, 3);
          const extra = row.specialties.length - visible.length;
          return (
            <div className="flex flex-wrap items-center gap-1">
              {visible.map((name) => (
                <Badge key={name} variant="neutral">
                  {name}
                </Badge>
              ))}
              {extra > 0 ? <Badge variant="neutral">+{extra}</Badge> : null}
            </div>
          );
        },
      },
      {
        key: 'activeAssignmentCount',
        header: 'Active members',
        render: (row) => String(row.activeAssignmentCount),
      },
      {
        key: 'nextCertExpiry',
        header: 'Next certificate expiry',
        render: (row) => {
          if (!row.nextCertExpiry) return '—';
          const badge = getCertificationStatusBadge(row.nextCertExpiry);
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span>{formatDate(row.nextCertExpiry)}</span>
              <Badge variant={badge.variant}>{badge.label}</Badge>
            </div>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => <StatusBadge kind="trainer" status={row.status} />,
      },
      {
        key: 'hiredAt',
        header: 'Hired on',
        render: (row) => formatDate(row.hiredAt),
      },
    ],
    [],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  if (isTrainerRole) {
    return <TrainerOwnProfileView />;
  }

  return (
    <>
      <ListPage
        title="Trainers"
        description="Manage coaching profiles, specialties, certifications, and active member counts."
        headerActions={
          canCreate ? (
            <Button onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add trainer
            </Button>
          ) : null
        }
        searchLabel="Search trainers"
        searchPlaceholder="Search by name, code, or phone..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym trainers directory"
        columns={columns}
        rows={trainersQuery.data?.items ?? []}
        total={trainersQuery.data?.total ?? 0}
        getRowKey={(row) => row.id}
        onRowClick={(row) => router.push(`/dashboard/trainers/${row.id}`)}
        isLoading={trainersQuery.isLoading}
        isFetching={trainersQuery.isFetching && !trainersQuery.isLoading}
        errorMessage={trainersQuery.error?.message ?? null}
        onRetry={() => void trainersQuery.refetch()}
        emptyTitle="No matching trainers"
        emptyDescription={
          urlState.search || urlState.status || urlState.specialty
            ? 'Try clearing your search or changing filters.'
            : 'Add your first trainer to get started.'
        }
      />

      {canCreate && formOpen ? (
        <TrainerFormDialog open={formOpen} onOpenChange={setFormOpen} />
      ) : null}
    </>
  );
}

export default function TrainersPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading trainers..." />}>
      <TrainersListContent />
    </Suspense>
  );
}

