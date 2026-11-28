'use client';

import React, { useEffect, useId } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { WORKOUT_PLAN_GOALS } from '@gym-erp/shared';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { DIFFICULTY_OPTIONS, WORKOUT_GOAL_OPTIONS } from './content-shared';

type WorkoutPlanDetail = ApiSchemas['WorkoutPlanDetailViewDto'];
type CreateWorkoutPlanDto = ApiSchemas['CreateWorkoutPlanDto'];
type UpdateWorkoutPlanDto = ApiSchemas['UpdateWorkoutPlanDto'];
const DIFFICULTY_VALUES = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;

const workoutPlanSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Workout plan name is required.')
    .max(120, 'Workout plan name must be at most 120 characters.'),
  goal: z.enum(WORKOUT_PLAN_GOALS),
  difficulty: z.enum(DIFFICULTY_VALUES),
  durationWeeks: z
    .number()
    .int('Duration must be a whole number of weeks.')
    .min(1, 'Duration must be between 1 and 52 weeks.')
    .max(52, 'Duration must be between 1 and 52 weeks.'),
  description: z.string().trim().max(2000, 'Description must be at most 2000 characters.'),
  isActive: z.boolean(),
});

type WorkoutPlanFormValues = z.infer<typeof workoutPlanSchema>;

const KNOWN_FIELDS: readonly Path<WorkoutPlanFormValues>[] = [
  'name',
  'goal',
  'difficulty',
  'durationWeeks',
  'description',
  'isActive',
];

export interface WorkoutPlanFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan?: WorkoutPlanDetail | null;
  onSaved?: (saved: WorkoutPlanDetail) => void;
}

export function WorkoutPlanFormDialog({
  open,
  onOpenChange,
  plan,
  onSaved,
}: WorkoutPlanFormDialogProps) {
  const isEdit = Boolean(plan);
  const idPrefix = useId();

  const form = useForm<WorkoutPlanFormValues>({
    resolver: zodResolver(workoutPlanSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      goal: 'STRENGTH',
      difficulty: 'BEGINNER',
      durationWeeks: 4,
      description: '',
      isActive: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      name: plan?.name ?? '',
      goal: plan?.goal ?? 'STRENGTH',
      difficulty: plan?.difficulty ?? 'BEGINNER',
      durationWeeks: plan?.durationWeeks ?? 4,
      description: plan?.description ?? '',
      isActive: plan?.isActive ?? true,
    });
  }, [form, open, plan]);

  const saveMutation = useMutate<WorkoutPlanFormValues, WorkoutPlanDetail>({
    mutationFn: async (values) => {
      if (!isEdit || !plan) {
        const body: CreateWorkoutPlanDto = {
          name: values.name.trim(),
          goal: values.goal,
          difficulty: values.difficulty,
          durationWeeks: values.durationWeeks,
          description: values.description.trim() ? values.description.trim() : null,
          isActive: values.isActive,
          days: [{ label: 'Day 1', items: [] }],
        };
        return typedApiRequest('/api/v1/workout-plans', { method: 'post', body });
      }

      const body: UpdateWorkoutPlanDto = {
        name: values.name.trim(),
        goal: values.goal,
        difficulty: values.difficulty,
        durationWeeks: values.durationWeeks,
        description: values.description.trim() ? values.description.trim() : null,
        isActive: values.isActive,
      };
      return typedApiRequest('/api/v1/workout-plans/{planId}', {
        method: 'patch',
        params: { planId: plan.apiId },
        body,
      });
    },
    invalidateKeys: [['/api/v1/workout-plans'], ['/api/v1/workout-plans/{planId}']],
    successMessage: isEdit ? 'Workout plan updated.' : 'Workout plan created.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const handleSubmit = async (values: WorkoutPlanFormValues) => {
    await saveMutation.mutateAsync(values);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit workout plan details' : 'Create workout plan'}
      description={
        isEdit
          ? 'Update program title, training goal, difficulty, and schedule duration.'
          : 'Set up the program overview, then add days and exercises in the builder.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Create workout plan'}
      savingLabel={isEdit ? 'Saving...' : 'Creating...'}
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <FormField
          id={`${idPrefix}-name`}
          label="Plan name"
          required
          error={form.formState.errors.name?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="e.g. 4-Day Strength Split"
              {...form.register('name')}
            />
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-goal`}
            label="Goal"
            required
            error={form.formState.errors.goal?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('goal')}>
                {WORKOUT_GOAL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            )}
          </FormField>

          <FormField
            id={`${idPrefix}-difficulty`}
            label="Difficulty"
            required
            error={form.formState.errors.difficulty?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('difficulty')}>
                {DIFFICULTY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
        </div>

        <FormField
          id={`${idPrefix}-durationWeeks`}
          label="Duration (weeks)"
          required
          error={form.formState.errors.durationWeeks?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              type="number"
              min={1}
              max={52}
              {...form.register('durationWeeks', { valueAsNumber: true })}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-description`}
          label="Description"
          error={form.formState.errors.description?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              rows={3}
              placeholder="Who this workout program is designed for"
              {...form.register('description')}
            />
          )}
        </FormField>

        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
          <input
            id={`${idPrefix}-isActive`}
            type="checkbox"
            className="h-4 w-4 rounded border-slate-300 text-teal-700"
            {...form.register('isActive')}
          />
          <label htmlFor={`${idPrefix}-isActive`} className="text-sm font-medium text-slate-900">
            Active workout plan
          </label>
        </div>
      </div>
    </FormDialog>
  );
}
