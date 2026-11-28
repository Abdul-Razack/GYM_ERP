'use client';

import React, { useEffect, useId } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Path } from 'react-hook-form';
import { z } from 'zod';
import { EXERCISE_MUSCLE_GROUPS } from '@gym-erp/shared';
import { FormDialog } from '@/components/shared/form-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { typedApiRequest, useMutate } from '@/lib/api/hooks';
import type { ApiSchemas } from '@/lib/api/types';
import { DIFFICULTY_OPTIONS, MUSCLE_GROUP_OPTIONS } from './content-shared';

type ExerciseView = ApiSchemas['ExerciseViewDto'];
type CreateExerciseDto = ApiSchemas['CreateExerciseDto'];
type UpdateExerciseDto = ApiSchemas['UpdateExerciseDto'];
const DIFFICULTY_VALUES = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;

function isValidOptionalHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (!trimmed.toLowerCase().startsWith('https://')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

const exerciseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Exercise name is required.')
    .max(120, 'Exercise name must be at most 120 characters.'),
  muscleGroup: z.enum(EXERCISE_MUSCLE_GROUPS),
  difficulty: z.enum(DIFFICULTY_VALUES),
  equipment: z.string().trim().max(120, 'Equipment must be at most 120 characters.'),
  videoUrl: z
    .string()
    .trim()
    .max(500, 'Video link must be at most 500 characters.')
    .refine(isValidOptionalHttpsUrl, 'Video link must be a valid https:// URL.'),
  description: z.string().trim().max(2000, 'Description must be at most 2000 characters.'),
  instructions: z.string().trim().max(5000, 'Instructions must be at most 5000 characters.'),
  isActive: z.boolean(),
});

type ExerciseFormValues = z.infer<typeof exerciseSchema>;

const KNOWN_FIELDS: readonly Path<ExerciseFormValues>[] = [
  'name',
  'muscleGroup',
  'difficulty',
  'equipment',
  'videoUrl',
  'description',
  'instructions',
  'isActive',
];

export interface ExerciseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exercise?: ExerciseView | null;
  onSaved?: (saved: ExerciseView) => void;
}

export function ExerciseFormDialog({
  open,
  onOpenChange,
  exercise,
  onSaved,
}: ExerciseFormDialogProps) {
  const isEdit = Boolean(exercise);
  const idPrefix = useId();

  const form = useForm<ExerciseFormValues>({
    resolver: zodResolver(exerciseSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      muscleGroup: 'CHEST',
      difficulty: 'BEGINNER',
      equipment: '',
      videoUrl: '',
      description: '',
      instructions: '',
      isActive: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      name: exercise?.name ?? '',
      muscleGroup: exercise?.muscleGroup ?? 'CHEST',
      difficulty: exercise?.difficulty ?? 'BEGINNER',
      equipment: exercise?.equipment ?? '',
      videoUrl: exercise?.videoUrl ?? '',
      description: exercise?.description ?? '',
      instructions: exercise?.instructions ?? '',
      isActive: exercise?.isActive ?? true,
    });
  }, [exercise, form, open]);

  const saveMutation = useMutate<ExerciseFormValues, ExerciseView>({
    mutationFn: async (values) => {
      const base = {
        name: values.name.trim(),
        muscleGroup: values.muscleGroup,
        difficulty: values.difficulty,
        equipment: values.equipment.trim() ? values.equipment.trim() : null,
        videoUrl: values.videoUrl.trim() ? values.videoUrl.trim() : null,
        description: values.description.trim() ? values.description.trim() : null,
        instructions: values.instructions.trim() ? values.instructions.trim() : null,
        isActive: values.isActive,
      };

      if (!isEdit || !exercise) {
        const body: CreateExerciseDto = base;
        return typedApiRequest('/api/v1/exercises', { method: 'post', body });
      }

      const body: UpdateExerciseDto = base;
      return typedApiRequest('/api/v1/exercises/{exerciseId}', {
        method: 'patch',
        params: { exerciseId: exercise.apiId },
        body,
      });
    },
    invalidateKeys: [['/api/v1/exercises'], ['/api/v1/workout-plans']],
    successMessage: isEdit ? 'Exercise updated.' : 'Exercise added.',
    silentErrorToast: true,
    onSuccess: (saved) => {
      onOpenChange(false);
      onSaved?.(saved);
    },
  });

  const handleSubmit = async (values: ExerciseFormValues) => {
    await saveMutation.mutateAsync(values);
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit exercise' : 'Add exercise'}
      description={
        isEdit
          ? 'Update exercise details, coaching cues, and active availability.'
          : 'Add a movement to your gym exercise library.'
      }
      submitLabel={isEdit ? 'Save changes' : 'Create exercise'}
      savingLabel={isEdit ? 'Saving...' : 'Creating...'}
      form={form}
      knownFields={KNOWN_FIELDS}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <FormField
          id={`${idPrefix}-name`}
          label="Exercise name"
          required
          error={form.formState.errors.name?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="e.g. Incline Dumbbell Press"
              {...form.register('name')}
            />
          )}
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            id={`${idPrefix}-muscleGroup`}
            label="Muscle group"
            required
            error={form.formState.errors.muscleGroup?.message}
          >
            {(a11y) => (
              <Select {...a11y} {...form.register('muscleGroup')}>
                {MUSCLE_GROUP_OPTIONS.map((opt) => (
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
          id={`${idPrefix}-equipment`}
          label="Equipment"
          error={form.formState.errors.equipment?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="e.g. Dumbbells, Barbell, Bodyweight"
              {...form.register('equipment')}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-videoUrl`}
          label="Video link"
          hint="Optional demo video URL starting with https://."
          error={form.formState.errors.videoUrl?.message}
        >
          {(a11y) => (
            <Input
              {...a11y}
              placeholder="https://www.youtube.com/watch?v=..."
              {...form.register('videoUrl')}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-description`}
          label="Summary"
          error={form.formState.errors.description?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              rows={2}
              placeholder="Short overview of target muscles or purpose"
              {...form.register('description')}
            />
          )}
        </FormField>

        <FormField
          id={`${idPrefix}-instructions`}
          label="Step-by-step instructions"
          hint="Plain text coaching steps (one step per line)."
          error={form.formState.errors.instructions?.message}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              rows={4}
              placeholder={'1. Set bench angle\n2. Brace core and press steadily'}
              {...form.register('instructions')}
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
            Active (available when building workout plans)
          </label>
        </div>
      </div>
    </FormDialog>
  );
}
