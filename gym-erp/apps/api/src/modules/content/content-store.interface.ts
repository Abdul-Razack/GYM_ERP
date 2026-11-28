import { AnnouncementTarget, WorkoutDifficulty, type AnnouncementType, type ExerciseMuscleGroup, type WorkoutPlanGoal } from '@gym-erp/shared';

export const CONTENT_STORE = Symbol('CONTENT_STORE');

export type ContentDocType = 'exercise' | 'workoutPlan' | 'announcement';

export interface SanityConnectionCredentials {
  projectId: string;
  dataset: string;
  apiKey: string;
}

export interface ContentDocumentBase {
  _id?: string;
  _rev?: string;
  _type: ContentDocType;
  apiId: string;
  gymId: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExerciseDocument extends ContentDocumentBase {
  _type: 'exercise';
  name: string;
  description: string | null;
  muscleGroup: ExerciseMuscleGroup;
  equipment: string | null;
  difficulty: WorkoutDifficulty;
  videoUrl: string | null;
  instructions: string | null;
  isActive: boolean;
}

export interface WorkoutPlanItemStored {
  exerciseApiId: string;
  sets: number;
  reps: number;
  restSeconds: number;
  notes: string | null;
}

export interface WorkoutPlanDayStored {
  label: string;
  items: WorkoutPlanItemStored[];
}

export interface WorkoutPlanDocument extends ContentDocumentBase {
  _type: 'workoutPlan';
  name: string;
  description: string | null;
  goal: WorkoutPlanGoal;
  difficulty: WorkoutDifficulty;
  durationWeeks: number;
  days: WorkoutPlanDayStored[];
  isActive: boolean;
}

export interface AnnouncementDocument extends ContentDocumentBase {
  _type: 'announcement';
  title: string;
  body: string;
  type: AnnouncementType;
  target: AnnouncementTarget;
  branchScope: string;
  startsAt: string;
  endsAt: string;
  isPinned: boolean;
  isActive: boolean;
}

export interface ContentListOptions {
  docType: ContentDocType;
  gymId: string;
  page: number;
  limit: number;
  search?: string;
  muscleGroup?: ExerciseMuscleGroup;
  difficulty?: WorkoutDifficulty;
  goal?: WorkoutPlanGoal;
  type?: AnnouncementType;
  branchScope?: string;
  isActive?: boolean;
  currentOnly?: boolean;
  callerBranchId?: string | null;
  nowIso?: string;
}

export interface ContentListResult<T extends ContentDocumentBase> {
  items: T[];
  total: number;
  groqQuery?: string;
}

export class ContentConnectionBrokenError extends Error {
  public readonly sanitizedReason: string;

  constructor(sanitizedReason: string) {
    super(sanitizedReason);
    this.name = 'ContentConnectionBrokenError';
    this.sanitizedReason = sanitizedReason;
  }
}

export class ContentUpstreamError extends Error {
  public readonly sanitizedReason: string;

  constructor(sanitizedReason: string) {
    super(sanitizedReason);
    this.name = 'ContentUpstreamError';
    this.sanitizedReason = sanitizedReason;
  }
}

export interface ContentStore {
  list<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    options: ContentListOptions,
  ): Promise<ContentListResult<T>>;

  get<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
  ): Promise<T | null>;

  create<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    document: T,
  ): Promise<T>;

  update<T extends ContentDocumentBase>(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
    patch: Partial<T>,
  ): Promise<T | null>;

  delete(
    creds: SanityConnectionCredentials,
    docType: ContentDocType,
    gymId: string,
    apiId: string,
  ): Promise<boolean>;
}

