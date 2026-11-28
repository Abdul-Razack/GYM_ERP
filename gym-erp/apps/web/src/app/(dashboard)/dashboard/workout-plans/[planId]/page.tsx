'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  Pencil,
  Plus,
  Printer,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { GymRole } from '@gym-erp/shared';
import {
  ContentNotSetupState,
  isContentNotSetupError,
  MUSCLE_GROUP_LABELS,
  WORKOUT_GOAL_LABELS,
} from '@/components/content/content-shared';
import { WorkoutPlanFormDialog } from '@/components/content/workout-plan-form-dialog';
import { WorkoutPlanPrintView } from '@/components/content/workout-plan-print-view';
import { StatusBadge } from '@/components/members/member-status-badge';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ErrorState } from '@/components/shared/error-state';
import { DetailPageSkeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { typedApiRequest, useList, useMutate, useOne } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import {
  canAccessContentScreen,
  canDeleteExercisesAndPlans,
  canManageExercisesAndPlans,
} from '@/lib/auth/role-policy';
import { useActiveGym } from '@/lib/auth/session-context';
import { formatDateTime } from '@/lib/format';

type WorkoutPlanDetail = ApiSchemas['WorkoutPlanDetailViewDto'];
type UpdateWorkoutPlanDto = ApiSchemas['UpdateWorkoutPlanDto'];
type DeleteContentResponse = ApiSchemas['DeleteContentResponseDto'];
type ExerciseView = ApiSchemas['ExerciseViewDto'];

interface DraftPlanItem {
  clientKey: string;
  exerciseApiId: string;
  exerciseName: string | null;
  exerciseDeleted: boolean;
  exerciseIsActive: boolean;
  sets: number;
  reps: number;
  restSeconds: number;
  notes: string;
}

interface DraftPlanDay {
  clientKey: string;
  label: string;
  items: DraftPlanItem[];
}

function toDraftDays(plan: WorkoutPlanDetail): DraftPlanDay[] {
  return plan.days.map((day, dayIdx) => ({
    clientKey: `day-${dayIdx}-${day.label}`,
    label: day.label,
    items: day.items.map((item, itemIdx) => ({
      clientKey: `item-${dayIdx}-${itemIdx}-${item.exerciseApiId}`,
      exerciseApiId: item.exerciseApiId,
      exerciseName: item.exerciseName,
      exerciseDeleted: item.exerciseDeleted,
      exerciseIsActive: item.exerciseIsActive,
      sets: item.sets,
      reps: item.reps,
      restSeconds: item.restSeconds,
      notes: item.notes ?? '',
    })),
  }));
}

function clampIntInput(raw: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export default function WorkoutPlanDetailPage() {
  const params = useParams<{ planId: string }>();
  const planId = params?.planId ?? '';
  const router = useRouter();
  const idPrefix = useId();
  const { activeGym } = useActiveGym();

  const roleAllowed = canAccessContentScreen(activeGym?.role);
  const canModify = canManageExercisesAndPlans(activeGym?.role);
  const canDelete = canDeleteExercisesAndPlans(activeGym?.role);

  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);
  const [draftDays, setDraftDays] = useState<DraftPlanDay[]>([]);
  const [dirty, setDirty] = useState(false);
  const [syncedKey, setSyncedKey] = useState<string | null>(null);
  const [daySearchByKey, setDaySearchByKey] = useState<Record<string, string>>({});

  useEffect(() => {
    if (activeGym?.role && !roleAllowed) {
      router.replace('/dashboard');
    }
  }, [activeGym?.role, roleAllowed, router]);

  const planQuery = useOne('/api/v1/workout-plans/{planId}', {
    params: { planId },
    enabled: roleAllowed && Boolean(planId),
  });

  const activeExercisesQuery = useList('/api/v1/exercises', {
    query: { isActive: true, page: 1, limit: 100 },
    enabled: roleAllowed && canModify,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const activeExercises: readonly ExerciseView[] = useMemo(
    () => activeExercisesQuery.data?.items ?? [],
    [activeExercisesQuery.data?.items],
  );

  const plan = planQuery.data;

  useEffect(() => {
    if (!plan) return;
    const nextKey = `${plan.apiId}:${plan.updatedAt}`;
    if (syncedKey !== nextKey && !dirty) {
      setDraftDays(toDraftDays(plan));
      setSyncedKey(nextKey);
      setBuilderError(null);
    }
  }, [dirty, plan, syncedKey]);

  const saveBuilderMutation = useMutate<UpdateWorkoutPlanDto, WorkoutPlanDetail>({
    mutationFn: (body) =>
      typedApiRequest('/api/v1/workout-plans/{planId}', {
        method: 'patch',
        params: { planId },
        body,
      }),
    invalidateKeys: [['/api/v1/workout-plans'], ['/api/v1/workout-plans/{planId}']],
    successMessage: 'Workout plan saved.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      setDirty(false);
      setBuilderError(null);
      setDraftDays(toDraftDays(saved));
      setSyncedKey(`${saved.apiId}:${saved.updatedAt}`);
    },
    onError: (err) => {
      setBuilderError(err.message);
    },
  });

  const duplicateMutation = useMutate<void, WorkoutPlanDetail>({
    mutationFn: () =>
      typedApiRequest('/api/v1/workout-plans/{planId}/duplicate', {
        method: 'post',
        params: { planId },
      }),
    invalidateKeys: [['/api/v1/workout-plans']],
    successMessage: (copy) => `Duplicated as "${copy.name}".`,
    onSuccess: (copy) => {
      router.push(`/dashboard/workout-plans/${copy.apiId}`);
    },
  });

  const deleteMutation = useMutate<void, DeleteContentResponse>({
    mutationFn: () =>
      typedApiRequest('/api/v1/workout-plans/{planId}', {
        method: 'delete',
        params: { planId },
      }),
    invalidateKeys: [['/api/v1/workout-plans']],
    successMessage: 'Workout plan deleted.',
    onSuccess: () => {
      setConfirmDeleteOpen(false);
      router.push('/dashboard/workout-plans');
    },
  });

  if (!activeGym || activeGym.role === GymRole.MEMBER || !roleAllowed) {
    return null;
  }

  if (planQuery.isLoading) {
    return <DetailPageSkeleton label="Loading workout plan..." />;
  }

  if (isContentNotSetupError(planQuery.error)) {
    return (
      <div className="space-y-6">
        <Link
          href="/dashboard/workout-plans"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Back to workout plans
        </Link>
        <ContentNotSetupState />
      </div>
    );
  }

  if (planQuery.error || !plan) {
    return (
      <div className="space-y-4">
        <Link
          href="/dashboard/workout-plans"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Back to workout plans
        </Link>
        <ErrorState
          message={planQuery.error?.message ?? 'Workout plan could not be loaded.'}
          onRetry={() => void planQuery.refetch()}
        />
      </div>
    );
  }

  const updateDayLabel = (dayIndex: number, label: string) => {
    setDirty(true);
    setBuilderError(null);
    setDraftDays((prev) =>
      prev.map((day, idx) => (idx === dayIndex ? { ...day, label } : day)),
    );
  };

  const addDay = () => {
    if (draftDays.length >= 14) return;
    setDirty(true);
    setBuilderError(null);
    setDraftDays((prev) => [
      ...prev,
      {
        clientKey: `day-${Date.now()}-${prev.length + 1}`,
        label: `Day ${prev.length + 1}`,
        items: [],
      },
    ]);
  };

  const removeDay = (dayIndex: number) => {
    if (draftDays.length <= 1) return;
    setDirty(true);
    setBuilderError(null);
    setDraftDays((prev) => prev.filter((_, idx) => idx !== dayIndex));
  };

  const addExerciseToDay = (dayIndex: number, exercise: ExerciseView) => {
    setDirty(true);
    setBuilderError(null);
    setDraftDays((prev) =>
      prev.map((day, idx) => {
        if (idx !== dayIndex || day.items.length >= 30) return day;
        return {
          ...day,
          items: [
            ...day.items,
            {
              clientKey: `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              exerciseApiId: exercise.apiId,
              exerciseName: exercise.name,
              exerciseDeleted: false,
              exerciseIsActive: exercise.isActive,
              sets: 3,
              reps: 10,
              restSeconds: 60,
              notes: '',
            },
          ],
        };
      }),
    );
  };

  const removeExerciseFromDay = (dayIndex: number, itemIndex: number) => {
    setDirty(true);
    setBuilderError(null);
    setDraftDays((prev) =>
      prev.map((day, idx) =>
        idx === dayIndex
          ? { ...day, items: day.items.filter((_, i) => i !== itemIndex) }
          : day,
      ),
    );
  };

  const moveExerciseInDay = (dayIndex: number, itemIndex: number, direction: -1 | 1) => {
    setDirty(true);
    setBuilderError(null);
    setDraftDays((prev) =>
      prev.map((day, idx) => {
        if (idx !== dayIndex) return day;
        const targetIndex = itemIndex + direction;
        if (targetIndex < 0 || targetIndex >= day.items.length) return day;
        const nextItems = [...day.items];
        const [moved] = nextItems.splice(itemIndex, 1);
        nextItems.splice(targetIndex, 0, moved);
        return { ...day, items: nextItems };
      }),
    );
  };

  const updateExerciseItemField = (
    dayIndex: number,
    itemIndex: number,
    patch: Partial<Pick<DraftPlanItem, 'sets' | 'reps' | 'restSeconds' | 'notes'>>,
  ) => {
    setDirty(true);
    setBuilderError(null);
    setDraftDays((prev) =>
      prev.map((day, idx) => {
        if (idx !== dayIndex) return day;
        return {
          ...day,
          items: day.items.map((item, i) => (i === itemIndex ? { ...item, ...patch } : item)),
        };
      }),
    );
  };

  const handleSaveBuilder = () => {
    for (const day of draftDays) {
      if (!day.label.trim()) {
        setBuilderError('Each workout day must have a label.');
        return;
      }
      for (const item of day.items) {
        if (item.exerciseDeleted || !item.exerciseName) {
          setBuilderError(
            `Remove deleted exercise entries from "${day.label.trim()}" before saving.`,
          );
          return;
        }
        if (item.sets < 1 || item.sets > 50) {
          setBuilderError('Sets must be between 1 and 50.');
          return;
        }
        if (item.reps < 1 || item.reps > 500) {
          setBuilderError('Reps must be between 1 and 500.');
          return;
        }
        if (item.restSeconds < 0 || item.restSeconds > 3600) {
          setBuilderError('Rest seconds must be between 0 and 3600.');
          return;
        }
      }
    }

    const payload: UpdateWorkoutPlanDto = {
      days: draftDays.map((day) => ({
        label: day.label.trim(),
        items: day.items.map((item) => ({
          exerciseApiId: item.exerciseApiId,
          sets: item.sets,
          reps: item.reps,
          restSeconds: item.restSeconds,
          notes: item.notes.trim() ? item.notes.trim() : null,
        })),
      })),
    };
    void saveBuilderMutation.mutate(payload);
  };

  const displayPlanForPrint: WorkoutPlanDetail = {
    ...plan,
    days: draftDays.map((day) => ({
      label: day.label.trim() || 'Day',
      items: day.items.map((item) => ({
        exerciseApiId: item.exerciseApiId,
        exerciseName: item.exerciseName,
        exerciseDeleted: item.exerciseDeleted,
        exerciseIsActive: item.exerciseIsActive,
        sets: item.sets,
        reps: item.reps,
        restSeconds: item.restSeconds,
        notes: item.notes.trim() ? item.notes.trim() : null,
      })),
    })),
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-2">
          <Link
            href="/dashboard/workout-plans"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            Back to workout plans
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{plan.name}</h1>
            <StatusBadge kind="difficulty" status={plan.difficulty} />
            <Badge variant={plan.isActive ? 'success' : 'neutral'}>
              {plan.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          {plan.description ? (
            <p className="max-w-2xl text-sm text-slate-600">{plan.description}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
            <Printer aria-hidden="true" className="h-4 w-4" />
            Print
          </Button>
          {canModify ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={duplicateMutation.isPending}
                onClick={() => void duplicateMutation.mutate()}
              >
                <Copy aria-hidden="true" className="h-4 w-4" />
                {duplicateMutation.isPending ? 'Duplicating...' : 'Duplicate plan'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(true)}
              >
                <Pencil aria-hidden="true" className="h-4 w-4" />
                Edit details
              </Button>
            </>
          ) : null}
          {canDelete ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Delete plan
            </Button>
          ) : null}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-slate-500">Goal</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {WORKOUT_GOAL_LABELS[plan.goal] ?? plan.goal}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Duration</dt>
          <dd className="mt-1 font-medium text-slate-900">
            {plan.durationWeeks} {plan.durationWeeks === 1 ? 'week' : 'weeks'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Training days</dt>
          <dd className="mt-1 font-medium text-slate-900">{draftDays.length}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Updated on</dt>
          <dd className="mt-1 text-slate-800">{formatDateTime(plan.updatedAt)}</dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Program schedule</h2>
          <p className="text-xs text-slate-600">
            Organize workout days, choose active exercises, and save changes as one program.
          </p>
        </div>
        {canModify ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={draftDays.length >= 14}
              onClick={addDay}
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add day
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saveBuilderMutation.isPending}
              onClick={handleSaveBuilder}
            >
              <Save aria-hidden="true" className="h-4 w-4" />
              {saveBuilderMutation.isPending ? 'Saving workout plan...' : 'Save workout plan'}
            </Button>
          </div>
        ) : null}
      </div>

      {builderError ? <ErrorState message={builderError} /> : null}

      <div className="space-y-4">
        {draftDays.map((day, dayIndex) => {
          const searchValue = daySearchByKey[day.clientKey] ?? '';
          const normalizedSearch = searchValue.trim().toLowerCase();
          const filteredExercises = activeExercises
            .filter((exercise) => {
              if (!normalizedSearch) return true;
              const muscleLabel = (
                MUSCLE_GROUP_LABELS[exercise.muscleGroup] ?? exercise.muscleGroup
              ).toLowerCase();
              const equipment = (exercise.equipment ?? '').toLowerCase();
              return (
                exercise.name.toLowerCase().includes(normalizedSearch) ||
                muscleLabel.includes(normalizedSearch) ||
                equipment.includes(normalizedSearch)
              );
            })
            .slice(0, 12);

          return (
            <Card key={day.clientKey} className="border-slate-200 bg-white">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex flex-1 flex-wrap items-center gap-3">
                  {canModify ? (
                    <div className="min-w-[220px] flex-1 max-w-sm">
                      <label
                        htmlFor={`${idPrefix}-day-${day.clientKey}`}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Day {dayIndex + 1} label
                      </label>
                      <Input
                        id={`${idPrefix}-day-${day.clientKey}`}
                        value={day.label}
                        maxLength={100}
                        onChange={(event) => updateDayLabel(dayIndex, event.target.value)}
                      />
                    </div>
                  ) : (
                    <div>
                      <CardTitle>{day.label}</CardTitle>
                      <p className="text-xs text-slate-600">
                        {day.items.length}{' '}
                        {day.items.length === 1 ? 'exercise' : 'exercises'}
                      </p>
                    </div>
                  )}
                </div>

                {canModify ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={draftDays.length <= 1}
                    onClick={() => removeDay(dayIndex)}
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                    Remove day
                  </Button>
                ) : null}
              </CardHeader>

              <CardContent className="space-y-4 pt-4">
                {day.items.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-sm text-slate-500">
                    No exercises in {day.label || `Day ${dayIndex + 1}`} yet.
                  </p>
                ) : (
                  <ol className="space-y-3">
                    {day.items.map((item, itemIndex) => {
                      const removedFromLibrary = item.exerciseDeleted || !item.exerciseName;
                      const displayTitle = item.exerciseName ?? 'Exercise removed';
                      const itemId = `${idPrefix}-${day.clientKey}-${item.clientKey}`;

                      return (
                        <li
                          key={item.clientKey}
                          data-testid={`day-${dayIndex}-item-${itemIndex}`}
                          className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-slate-500">
                                #{itemIndex + 1}
                              </span>
                              <span className="font-semibold text-slate-900">{displayTitle}</span>
                              {removedFromLibrary ? (
                                <Badge variant="warning">Exercise removed</Badge>
                              ) : !item.exerciseIsActive ? (
                                <Badge variant="neutral">Inactive</Badge>
                              ) : null}
                            </div>

                            {canModify ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={itemIndex === 0}
                                  onClick={() => moveExerciseInDay(dayIndex, itemIndex, -1)}
                                >
                                  <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                                  Up
                                  <span className="sr-only">
                                    {' '}
                                    move {displayTitle} in {day.label}
                                  </span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={itemIndex === day.items.length - 1}
                                  onClick={() => moveExerciseInDay(dayIndex, itemIndex, 1)}
                                >
                                  <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                                  Down
                                  <span className="sr-only">
                                    {' '}
                                    move {displayTitle} in {day.label}
                                  </span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => removeExerciseFromDay(dayIndex, itemIndex)}
                                >
                                  <X aria-hidden="true" className="h-3.5 w-3.5 text-rose-600" />
                                  Remove
                                  <span className="sr-only">
                                    {' '}
                                    {displayTitle} from {day.label}
                                  </span>
                                </Button>
                              </div>
                            ) : null}
                          </div>

                          {canModify ? (
                            <div className="mt-3 grid gap-3 sm:grid-cols-4">
                              <div>
                                <label
                                  htmlFor={`${itemId}-sets`}
                                  className="mb-1 block text-xs font-medium text-slate-600"
                                >
                                  Sets
                                </label>
                                <Input
                                  id={`${itemId}-sets`}
                                  type="number"
                                  min={1}
                                  max={50}
                                  value={item.sets}
                                  onChange={(event) =>
                                    updateExerciseItemField(dayIndex, itemIndex, {
                                      sets: clampIntInput(event.target.value, item.sets, 1, 50),
                                    })
                                  }
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor={`${itemId}-reps`}
                                  className="mb-1 block text-xs font-medium text-slate-600"
                                >
                                  Reps
                                </label>
                                <Input
                                  id={`${itemId}-reps`}
                                  type="number"
                                  min={1}
                                  max={500}
                                  value={item.reps}
                                  onChange={(event) =>
                                    updateExerciseItemField(dayIndex, itemIndex, {
                                      reps: clampIntInput(event.target.value, item.reps, 1, 500),
                                    })
                                  }
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor={`${itemId}-rest`}
                                  className="mb-1 block text-xs font-medium text-slate-600"
                                >
                                  Rest (seconds)
                                </label>
                                <Input
                                  id={`${itemId}-rest`}
                                  type="number"
                                  min={0}
                                  max={3600}
                                  value={item.restSeconds}
                                  onChange={(event) =>
                                    updateExerciseItemField(dayIndex, itemIndex, {
                                      restSeconds: clampIntInput(
                                        event.target.value,
                                        item.restSeconds,
                                        0,
                                        3600,
                                      ),
                                    })
                                  }
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor={`${itemId}-notes`}
                                  className="mb-1 block text-xs font-medium text-slate-600"
                                >
                                  Notes
                                </label>
                                <Input
                                  id={`${itemId}-notes`}
                                  value={item.notes}
                                  maxLength={500}
                                  placeholder="Tempo or cue"
                                  onChange={(event) =>
                                    updateExerciseItemField(dayIndex, itemIndex, {
                                      notes: event.target.value,
                                    })
                                  }
                                />
                              </div>
                            </div>
                          ) : (
                            <p className="mt-2 text-sm text-slate-700">
                              {item.sets} sets × {item.reps} reps · Rest {item.restSeconds}s
                              {item.notes ? ` · ${item.notes}` : ''}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}

                {canModify ? (
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <label
                      htmlFor={`${idPrefix}-picker-${day.clientKey}`}
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
                    >
                      Add exercise to {day.label || `Day ${dayIndex + 1}`}
                    </label>
                    <Input
                      id={`${idPrefix}-picker-${day.clientKey}`}
                      type="search"
                      placeholder="Search active exercises by name or muscle group..."
                      value={searchValue}
                      onChange={(event) =>
                        setDaySearchByKey((prev) => ({
                          ...prev,
                          [day.clientKey]: event.target.value,
                        }))
                      }
                    />
                    <div className="mt-2 max-h-44 overflow-y-auto rounded-md border border-slate-100 divide-y divide-slate-100">
                      {activeExercisesQuery.isLoading ? (
                        <p className="px-3 py-2 text-xs text-slate-500">Loading active exercises...</p>
                      ) : filteredExercises.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-slate-500">
                          No matching active exercises.
                        </p>
                      ) : (
                        filteredExercises.map((exercise) => (
                          <button
                            key={exercise.apiId}
                            type="button"
                            disabled={day.items.length >= 30}
                            onClick={() => addExerciseToDay(dayIndex, exercise)}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-teal-50/70 disabled:opacity-50"
                          >
                            <span className="font-medium text-slate-900">
                              + {exercise.name}
                            </span>
                            <span className="text-xs text-slate-500">
                              {MUSCLE_GROUP_LABELS[exercise.muscleGroup] ?? exercise.muscleGroup}
                              {exercise.equipment ? ` · ${exercise.equipment}` : ''}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {canModify ? (
        <WorkoutPlanFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          plan={plan}
        />
      ) : null}

      {canDelete ? (
        <ConfirmDialog
          open={confirmDeleteOpen}
          title="Delete workout plan?"
          description={`Permanently delete "${plan.name}"? This removes the workout schedule and cannot be undone.`}
          confirmLabel="Delete plan"
          destructive
          confirmDisabled={deleteMutation.isPending}
          onCancel={() => setConfirmDeleteOpen(false)}
          onConfirm={() => void deleteMutation.mutate()}
        />
      ) : null}

      <WorkoutPlanPrintView plan={displayPlanForPrint} gymName={activeGym.gymName} active />
    </div>
  );
}
