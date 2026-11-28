'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import {
  EXERCISE_MUSCLE_GROUPS,
  GymRole,
  WorkoutDifficulty,
  type ExerciseMuscleGroup,
} from '@gym-erp/shared';
import {
  ACTIVE_STATUS_OPTIONS,
  ContentNotSetupState,
  DIFFICULTY_OPTIONS,
  isContentNotSetupError,
  MUSCLE_GROUP_LABELS,
  MUSCLE_GROUP_OPTIONS,
  parseStatusFilterBoolean,
} from '@/components/content/content-shared';
import { ExerciseDetailDrawer } from '@/components/content/exercise-detail-drawer';
import { ExerciseFormDialog } from '@/components/content/exercise-form-dialog';
import { StatusBadge } from '@/components/members/member-status-badge';
import { type DataTableColumn } from '@/components/shared/data-table';
import { ListPage, useListUrlState, type ListFilterConfig } from '@/components/shared/list-page';
import { ListPageSkeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useList } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canAccessContentScreen,
  canDeleteExercisesAndPlans,
  canManageExercisesAndPlans,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';

type ExerciseView = ApiSchemas['ExerciseViewDto'];

const PAGE_SIZE = 20;
const DIFFICULTY_VALUES: readonly string[] = Object.values(WorkoutDifficulty);
const MUSCLE_VALUES: readonly string[] = EXERCISE_MUSCLE_GROUPS;

function parseMuscleGroupFilter(raw: string): ExerciseMuscleGroup | undefined {
  if (!raw || !MUSCLE_VALUES.includes(raw)) return undefined;
  return raw as ExerciseMuscleGroup;
}

function parseDifficultyFilter(raw: string): WorkoutDifficulty | undefined {
  if (!raw || !DIFFICULTY_VALUES.includes(raw)) return undefined;
  return raw as WorkoutDifficulty;
}

function ExercisesListContent() {
  const router = useRouter();
  const { activeGym } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);

  const [selectedExercise, setSelectedExercise] = useState<ExerciseView | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingExercise, setEditingExercise] = useState<ExerciseView | null>(null);

  const roleAllowed = canAccessContentScreen(activeGym?.role);
  const canModify = canManageExercisesAndPlans(activeGym?.role);
  const canDelete = canDeleteExercisesAndPlans(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const exercisesQuery = useList('/api/v1/exercises', {
    query: {
      page: urlState.page,
      limit: PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      muscleGroup: parseMuscleGroupFilter(urlState.muscleGroup),
      difficulty: parseDifficultyFilter(urlState.difficulty),
      isActive: parseStatusFilterBoolean(urlState.status),
    },
    enabled: roleAllowed,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const items = useMemo(() => exercisesQuery.data?.items ?? [], [exercisesQuery.data?.items]);
  const total = exercisesQuery.data?.total ?? 0;
  const notSetup = isContentNotSetupError(exercisesQuery.error);

  const activeDrawerExercise = useMemo(() => {
    if (!selectedExercise) return null;
    return items.find((item) => item.apiId === selectedExercise.apiId) ?? selectedExercise;
  }, [items, selectedExercise]);

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'muscleGroup',
        label: 'Muscle group',
        allLabel: 'All muscles',
        options: MUSCLE_GROUP_OPTIONS,
      },
      {
        paramKey: 'difficulty',
        label: 'Difficulty',
        allLabel: 'All levels',
        options: DIFFICULTY_OPTIONS,
      },
      {
        paramKey: 'status',
        label: 'Status',
        allLabel: 'All statuses',
        options: ACTIVE_STATUS_OPTIONS,
      },
    ],
    [],
  );

  const columns: readonly DataTableColumn<ExerciseView>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Exercise',
        isRowHeader: true,
        render: (row) => <span className="font-semibold text-slate-900">{row.name}</span>,
      },
      {
        key: 'muscleGroup',
        header: 'Muscle group',
        render: (row) => MUSCLE_GROUP_LABELS[row.muscleGroup] ?? row.muscleGroup,
      },
      {
        key: 'equipment',
        header: 'Equipment',
        render: (row) => row.equipment ?? 'Bodyweight',
      },
      {
        key: 'difficulty',
        header: 'Difficulty',
        render: (row) => <StatusBadge kind="difficulty" status={row.difficulty} />,
      },
      {
        key: 'isActive',
        header: 'Status',
        render: (row) => (
          <Badge variant={row.isActive ? 'success' : 'neutral'}>
            {row.isActive ? 'Active' : 'Inactive'}
          </Badge>
        ),
      },
      {
        key: 'updatedAt',
        header: 'Updated on',
        render: (row) => (
          <span className="whitespace-nowrap text-slate-600">{formatDateTime(row.updatedAt)}</span>
        ),
      },
    ],
    [],
  );

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  if (!exercisesQuery.isLoading && notSetup) {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Exercise library</h1>
          <p className="mt-1 text-sm text-slate-600">
            Browse movements, muscle targets, and coaching cues for workout programs.
          </p>
        </div>
        <ContentNotSetupState />
      </div>
    );
  }

  const showAddButton = canModify && !exercisesQuery.isLoading && !exercisesQuery.error;

  return (
    <>
      <ListPage
        title="Exercise library"
        description="Browse movements, muscle targets, and coaching cues for workout programs."
        headerActions={
          showAddButton ? (
            <Button
              type="button"
              onClick={() => {
                setEditingExercise(null);
                setFormOpen(true);
              }}
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add exercise
            </Button>
          ) : null
        }
        searchLabel="Search exercises"
        searchPlaceholder="Search by exercise name, muscle group, or equipment..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym exercise library"
        columns={columns}
        rows={items}
        total={total}
        getRowKey={(row) => row.apiId}
        onRowClick={(row) => {
          setSelectedExercise(row);
          setDrawerOpen(true);
        }}
        isLoading={exercisesQuery.isLoading}
        isFetching={exercisesQuery.isFetching && !exercisesQuery.isLoading}
        errorMessage={exercisesQuery.error?.message ?? null}
        onRetry={() => void exercisesQuery.refetch()}
        emptyTitle="No matching exercises"
        emptyDescription={
          urlState.search || urlState.muscleGroup || urlState.difficulty || urlState.status
            ? 'Try clearing your search or filters.'
            : canModify
              ? 'Add your first exercise so trainers can build workout plans.'
              : 'No exercises have been added to this gym library yet.'
        }
      />

      <ExerciseDetailDrawer
        exercise={activeDrawerExercise}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        canEdit={canModify}
        canDelete={canDelete}
        onEditClick={(exercise) => {
          setDrawerOpen(false);
          setEditingExercise(exercise);
          setFormOpen(true);
        }}
      />

      {canModify ? (
        <ExerciseFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          exercise={editingExercise}
          onSaved={(saved) => {
            setSelectedExercise(saved);
          }}
        />
      ) : null}
    </>
  );
}

export default function ExercisesPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading exercise library..." />}>
      <ExercisesListContent />
    </Suspense>
  );
}

