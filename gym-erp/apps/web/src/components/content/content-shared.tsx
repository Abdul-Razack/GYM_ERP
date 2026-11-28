'use client';

import React from 'react';
import {
  ANNOUNCEMENT_TYPES,
  CONTENT_ERROR_MESSAGES,
  EXERCISE_MUSCLE_GROUPS,
  WORKOUT_PLAN_GOALS,
  WorkoutDifficulty,
  type AnnouncementType,
  type ExerciseMuscleGroup,
  type WorkoutPlanGoal,
} from '@gym-erp/shared';
import { EmptyState } from '@/components/shared/empty-state';
import { ApiError } from '@/lib/api/error-messages';
import type { ApiSchemas } from '@/lib/api/types';

export const MUSCLE_GROUP_LABELS: Record<ExerciseMuscleGroup, string> = {
  CHEST: 'Chest',
  BACK: 'Back',
  SHOULDERS: 'Shoulders',
  ARMS: 'Arms',
  LEGS: 'Legs',
  CORE: 'Core',
  FULL_BODY: 'Full body',
  CARDIO: 'Cardio',
};

export const MUSCLE_GROUP_OPTIONS = EXERCISE_MUSCLE_GROUPS.map((value) => ({
  value,
  label: MUSCLE_GROUP_LABELS[value],
}));

export const WORKOUT_GOAL_LABELS: Record<WorkoutPlanGoal, string> = {
  STRENGTH: 'Strength',
  HYPERTROPHY: 'Muscle gain',
  FAT_LOSS: 'Fat loss',
  ENDURANCE: 'Endurance',
  MOBILITY: 'Mobility',
  GENERAL_FITNESS: 'General fitness',
};

export const WORKOUT_GOAL_OPTIONS = WORKOUT_PLAN_GOALS.map((value) => ({
  value,
  label: WORKOUT_GOAL_LABELS[value],
}));

export const DIFFICULTY_LABELS: Record<WorkoutDifficulty, string> = {
  [WorkoutDifficulty.BEGINNER]: 'Beginner',
  [WorkoutDifficulty.INTERMEDIATE]: 'Intermediate',
  [WorkoutDifficulty.ADVANCED]: 'Advanced',
};

export const DIFFICULTY_OPTIONS = [
  { value: WorkoutDifficulty.BEGINNER, label: 'Beginner' },
  { value: WorkoutDifficulty.INTERMEDIATE, label: 'Intermediate' },
  { value: WorkoutDifficulty.ADVANCED, label: 'Advanced' },
] as const;

export const ANNOUNCEMENT_TYPE_LABELS: Record<AnnouncementType, string> = {
  NOTICE: 'Notice',
  OFFER: 'Offer',
  EVENT: 'Event',
};

export const ANNOUNCEMENT_TYPE_OPTIONS = ANNOUNCEMENT_TYPES.map((value) => ({
  value,
  label: ANNOUNCEMENT_TYPE_LABELS[value],
}));

export const ACTIVE_STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
] as const;

export function parseStatusFilterBoolean(value: string): boolean | undefined {
  if (value === 'ACTIVE') return true;
  if (value === 'INACTIVE') return false;
  return undefined;
}

export function isContentNotSetupError(error: ApiError | null | undefined): boolean {
  if (!error) return false;
  if (error.status === 422) {
    return (
      error.message === CONTENT_ERROR_MESSAGES.NOT_SETUP ||
      error.message.toLowerCase().includes('not set up')
    );
  }
  return false;
}

export function ContentNotSetupState() {
  return (
    <EmptyState
      title="Content tools not available"
      description={CONTENT_ERROR_MESSAGES.NOT_SETUP}
    />
  );
}

export function isAnnouncementLiveNow(
  announcement: Pick<ApiSchemas['AnnouncementViewDto'], 'isActive' | 'startsAt' | 'endsAt'>,
  nowMs = Date.now(),
): boolean {
  if (!announcement.isActive) return false;
  const startMs = Date.parse(announcement.startsAt);
  const endMs = Date.parse(announcement.endsAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false;
  return startMs <= nowMs && endMs >= nowMs;
}

