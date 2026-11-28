export const ID_PREFIXES = {
  USER: 'USER',
  ORG: 'ORG',
  GYM: 'GYM',
  BRANCH: 'BR',
  MEMBER: 'MEM',
  TRAINER: 'TRN',
  SUBSCRIPTION: 'SUB',
  ATTENDANCE: 'ATT',
  INVOICE: 'INV',
  TRANSACTION: 'TXN',
  MEMBER_INVOICE: 'MINV',
  MEMBER_PAYMENT: 'MPAY',
} as const;

export const DEFAULT_CURRENCY = 'INR';
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const EXERCISE_MUSCLE_GROUPS = [
  'CHEST',
  'BACK',
  'SHOULDERS',
  'ARMS',
  'LEGS',
  'CORE',
  'FULL_BODY',
  'CARDIO',
] as const;
export type ExerciseMuscleGroup = (typeof EXERCISE_MUSCLE_GROUPS)[number];

export const WORKOUT_PLAN_GOALS = [
  'STRENGTH',
  'HYPERTROPHY',
  'FAT_LOSS',
  'ENDURANCE',
  'MOBILITY',
  'GENERAL_FITNESS',
] as const;
export type WorkoutPlanGoal = (typeof WORKOUT_PLAN_GOALS)[number];

export const ANNOUNCEMENT_TYPES = ['NOTICE', 'OFFER', 'EVENT'] as const;
export type AnnouncementType = (typeof ANNOUNCEMENT_TYPES)[number];

export const CONTENT_ERROR_MESSAGES = {
  NOT_SETUP: 'Content tools are not set up for your gym yet. Please contact support.',
  UPSTREAM_UNAVAILABLE: 'Content service is not available right now. Try again later.',
  EXERCISE_IN_USE: 'This exercise is used in a workout plan. Mark it inactive instead.',
} as const;
