'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import {
  GymRole,
  WORKOUT_PLAN_GOALS,
  WorkoutDifficulty,
  type WorkoutPlanGoal,
} from '@gym-erp/shared';
import {
  ACTIVE_STATUS_OPTIONS,
  ContentNotSetupState,
  DIFFICULTY_OPTIONS,
  isContentNotSetupError,
  parseStatusFilterBoolean,
  WORKOUT_GOAL_LABELS,
  WORKOUT_GOAL_OPTIONS,
} from '@/components/content/content-shared';
import { WorkoutPlanFormDialog } from '@/components/content/workout-plan-form-dialog';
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
  canManageExercisesAndPlans,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';

type WorkoutPlanSummary = ApiSchemas['WorkoutPlanSummaryViewDto'];

const PAGE_SIZE = 20;
const GOAL_VALUES: readonly string[] = WORKOUT_PLAN_GOALS;
const DIFFICULTY_VALUES: readonly string[] = Object.values(WorkoutDifficulty);

function parseGoalFilter(raw: string): WorkoutPlanGoal | undefined {
  if (!raw || !GOAL_VALUES.includes(raw)) return undefined;
  return raw as WorkoutPlanGoal;
}

function parseDifficultyFilter(raw: string): WorkoutDifficulty | undefined {
  if (!raw || !DIFFICULTY_VALUES.includes(raw)) return undefined;
  return raw as WorkoutDifficulty;
}

function WorkoutPlansListContent() {
  const router = useRouter();
  const { activeGym } = useActiveGym();
  const { state: urlState, setParam } = useListUrlState(PAGE_SIZE);
  const [formOpen, setFormOpen] = useState(false);

  const roleAllowed = canAccessContentScreen(activeGym?.role);
  const canModify = canManageExercisesAndPlans(activeGym?.role);

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const plansQuery = useList('/api/v1/workout-plans', {
    query: {
      page: urlState.page,
      limit: PAGE_SIZE,
      search: urlState.search.trim() || undefined,
      goal: parseGoalFilter(urlState.goal),
      difficulty: parseDifficultyFilter(urlState.difficulty),
      isActive: parseStatusFilterBoolean(urlState.status),
    },
    enabled: roleAllowed,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const items = useMemo(() => plansQuery.data?.items ?? [], [plansQuery.data?.items]);
  const total = plansQuery.data?.total ?? 0;
  const notSetup = isContentNotSetupError(plansQuery.error);

  const filters: readonly ListFilterConfig[] = useMemo(
    () => [
      {
        paramKey: 'goal',
        label: 'Goal',
        allLabel: 'All goals',
        options: WORKOUT_GOAL_OPTIONS,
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

  const columns: readonly DataTableColumn<WorkoutPlanSummary>[] = useMemo(
    () => [
      {
        key: 'name',
        header: 'Workout plan',
        isRowHeader: true,
        render: (row) => (
          <Link
            href={`/dashboard/workout-plans/${row.apiId}`}
            onClick={(event) => event.stopPropagation()}
            className="font-semibold text-teal-800 hover:underline"
          >
            {row.name}
          </Link>
        ),
      },
      {
        key: 'goal',
        header: 'Goal',
        render: (row) => WORKOUT_GOAL_LABELS[row.goal] ?? row.goal,
      },
      {
        key: 'difficulty',
        header: 'Difficulty',
        render: (row) => <StatusBadge kind="difficulty" status={row.difficulty} />,
      },
      {
        key: 'durationWeeks',
        header: 'Duration',
        render: (row) => `${row.durationWeeks} ${row.durationWeeks === 1 ? 'week' : 'weeks'}`,
      },
      {
        key: 'schedule',
        header: 'Schedule',
        render: (row) =>
          `${row.dayCount} ${row.dayCount === 1 ? 'day' : 'days'} · ${row.exerciseCount} ${
            row.exerciseCount === 1 ? 'exercise' : 'exercises'
          }`,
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

  if (!plansQuery.isLoading && notSetup) {
    return (
      <div className="space-y-6">
        <div className="border-b border-slate-200 pb-5">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Workout plans</h1>
          <p className="mt-1 text-sm text-slate-600">
            Design structured day-by-day workout programs using your exercise library.
          </p>
        </div>
        <ContentNotSetupState />
      </div>
    );
  }

  const showAddButton = canModify && !plansQuery.isLoading && !plansQuery.error;

  return (
    <>
      <ListPage
        title="Workout plans"
        description="Design structured day-by-day workout programs using your exercise library."
        headerActions={
          showAddButton ? (
            <Button type="button" onClick={() => setFormOpen(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Create workout plan
            </Button>
          ) : null
        }
        searchLabel="Search workout plans"
        searchPlaceholder="Search by plan name or description..."
        urlState={urlState}
        onParamChange={setParam}
        filters={filters}
        tableCaption="Gym workout plans"
        columns={columns}
        rows={items}
        total={total}
        getRowKey={(row) => row.apiId}
        onRowClick={(row) => router.push(`/dashboard/workout-plans/${row.apiId}`)}
        isLoading={plansQuery.isLoading}
        isFetching={plansQuery.isFetching && !plansQuery.isLoading}
        errorMessage={plansQuery.error?.message ?? null}
        onRetry={() => void plansQuery.refetch()}
        emptyTitle="No matching workout plans"
        emptyDescription={
          urlState.search || urlState.goal || urlState.difficulty || urlState.status
            ? 'Try clearing your search or filters.'
            : canModify
              ? 'Create your first workout plan to build training days.'
              : 'No workout plans have been created yet.'
        }
      />

      {canModify ? (
        <WorkoutPlanFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          onSaved={(created) => {
            router.push(`/dashboard/workout-plans/${created.apiId}`);
          }}
        />
      ) : null}
    </>
  );
}

export default function WorkoutPlansPage() {
  return (
    <Suspense fallback={<ListPageSkeleton label="Loading workout plans..." />}>
      <WorkoutPlansListContent />
    </Suspense>
  );
}

