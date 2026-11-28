import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AnnouncementTarget,
  ANNOUNCEMENT_TYPES,
  type AnnouncementType,
  EXERCISE_MUSCLE_GROUPS,
  type ExerciseMuscleGroup,
  WORKOUT_PLAN_GOALS,
  type WorkoutPlanGoal,
  WorkoutDifficulty,
} from '@gym-erp/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  ValidateIf,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimNullableString = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const parseBooleanQuery = ({ value }: { value: unknown }) => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
};

export function IsHttpsUrl(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isHttpsUrl',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          const trimmed = value.trim();
          if (!trimmed.toLowerCase().startsWith('https://')) return false;
          try {
            const parsed = new URL(trimmed);
            return parsed.protocol === 'https:' && parsed.hostname.length > 0;
          } catch {
            return false;
          }
        },
        defaultMessage(): string {
          return 'Video link must be a valid https:// URL.';
        },
      },
    });
  };
}

export class ContentPaginationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

// ==========================================
// EXERCISES DTOs
// ==========================================

export class CreateExerciseDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Exercise name is required.' })
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ enum: EXERCISE_MUSCLE_GROUPS })
  @IsString()
  @IsIn(EXERCISE_MUSCLE_GROUPS)
  muscleGroup!: ExerciseMuscleGroup;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(120)
  equipment?: string | null;

  @ApiProperty({ enum: WorkoutDifficulty })
  @IsEnum(WorkoutDifficulty)
  difficulty!: WorkoutDifficulty;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  @IsHttpsUrl()
  videoUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 5000 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(5000)
  instructions?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateExerciseDto {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Exercise name cannot be blank.' })
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ enum: EXERCISE_MUSCLE_GROUPS })
  @IsOptional()
  @IsString()
  @IsIn(EXERCISE_MUSCLE_GROUPS)
  muscleGroup?: ExerciseMuscleGroup;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(120)
  equipment?: string | null;

  @ApiPropertyOptional({ enum: WorkoutDifficulty })
  @IsOptional()
  @IsEnum(WorkoutDifficulty)
  difficulty?: WorkoutDifficulty;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  @IsHttpsUrl()
  videoUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 5000 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(5000)
  instructions?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class QueryExercisesDto extends ContentPaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: EXERCISE_MUSCLE_GROUPS })
  @IsOptional()
  @IsString()
  @IsIn(EXERCISE_MUSCLE_GROUPS)
  muscleGroup?: ExerciseMuscleGroup;

  @ApiPropertyOptional({ enum: WorkoutDifficulty })
  @IsOptional()
  @IsEnum(WorkoutDifficulty)
  difficulty?: WorkoutDifficulty;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  isActive?: boolean;
}

export class ExerciseViewDto {
  @ApiProperty()
  apiId!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: EXERCISE_MUSCLE_GROUPS })
  muscleGroup!: ExerciseMuscleGroup;

  @ApiProperty({ type: String, nullable: true })
  equipment!: string | null;

  @ApiProperty({ enum: WorkoutDifficulty })
  difficulty!: WorkoutDifficulty;

  @ApiProperty({ type: String, nullable: true })
  videoUrl!: string | null;

  @ApiProperty({ type: String, nullable: true })
  instructions!: string | null;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PaginatedExercisesViewDto {
  @ApiProperty({ type: [ExerciseViewDto] })
  items!: ExerciseViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}

// ==========================================
// WORKOUT PLANS DTOs
// ==========================================

export class WorkoutPlanItemInputDto {
  @ApiProperty()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Please choose an exercise.' })
  exerciseApiId!: string;

  @ApiProperty({ minimum: 1, maximum: 50 })
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Sets must be between 1 and 50.' })
  @Max(50, { message: 'Sets must be between 1 and 50.' })
  sets!: number;

  @ApiProperty({ minimum: 1, maximum: 500 })
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Reps must be between 1 and 500.' })
  @Max(500, { message: 'Reps must be between 1 and 500.' })
  reps!: number;

  @ApiProperty({ minimum: 0, maximum: 3600 })
  @Type(() => Number)
  @IsInt()
  @Min(0, { message: 'Rest seconds must be between 0 and 3600.' })
  @Max(3600, { message: 'Rest seconds must be between 0 and 3600.' })
  restSeconds!: number;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class WorkoutPlanDayInputDto {
  @ApiProperty({ maxLength: 100 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Each workout day must have a label.' })
  @MaxLength(100)
  label!: string;

  @ApiProperty({ type: [WorkoutPlanItemInputDto], maxItems: 30 })
  @IsArray()
  @ArrayMaxSize(30, { message: 'A workout day can have at most 30 exercises.' })
  @ValidateNested({ each: true })
  @Type(() => WorkoutPlanItemInputDto)
  items!: WorkoutPlanItemInputDto[];
}

export class CreateWorkoutPlanDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Workout plan name is required.' })
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ enum: WORKOUT_PLAN_GOALS })
  @IsString()
  @IsIn(WORKOUT_PLAN_GOALS)
  goal!: WorkoutPlanGoal;

  @ApiProperty({ enum: WorkoutDifficulty })
  @IsEnum(WorkoutDifficulty)
  difficulty!: WorkoutDifficulty;

  @ApiProperty({ minimum: 1, maximum: 52 })
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Duration must be between 1 and 52 weeks.' })
  @Max(52, { message: 'Duration must be between 1 and 52 weeks.' })
  durationWeeks!: number;

  @ApiProperty({ type: [WorkoutPlanDayInputDto], minItems: 1, maxItems: 14 })
  @IsArray()
  @ArrayMinSize(1, { message: 'A workout plan must have between 1 and 14 days.' })
  @ArrayMaxSize(14, { message: 'A workout plan must have between 1 and 14 days.' })
  @ValidateNested({ each: true })
  @Type(() => WorkoutPlanDayInputDto)
  days!: WorkoutPlanDayInputDto[];

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateWorkoutPlanDto {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Workout plan name cannot be blank.' })
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_o, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ enum: WORKOUT_PLAN_GOALS })
  @IsOptional()
  @IsString()
  @IsIn(WORKOUT_PLAN_GOALS)
  goal?: WorkoutPlanGoal;

  @ApiPropertyOptional({ enum: WorkoutDifficulty })
  @IsOptional()
  @IsEnum(WorkoutDifficulty)
  difficulty?: WorkoutDifficulty;

  @ApiPropertyOptional({ minimum: 1, maximum: 52 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'Duration must be between 1 and 52 weeks.' })
  @Max(52, { message: 'Duration must be between 1 and 52 weeks.' })
  durationWeeks?: number;

  @ApiPropertyOptional({ type: [WorkoutPlanDayInputDto], minItems: 1, maxItems: 14 })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'A workout plan must have between 1 and 14 days.' })
  @ArrayMaxSize(14, { message: 'A workout plan must have between 1 and 14 days.' })
  @ValidateNested({ each: true })
  @Type(() => WorkoutPlanDayInputDto)
  days?: WorkoutPlanDayInputDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class QueryWorkoutPlansDto extends ContentPaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: WORKOUT_PLAN_GOALS })
  @IsOptional()
  @IsString()
  @IsIn(WORKOUT_PLAN_GOALS)
  goal?: WorkoutPlanGoal;

  @ApiPropertyOptional({ enum: WorkoutDifficulty })
  @IsOptional()
  @IsEnum(WorkoutDifficulty)
  difficulty?: WorkoutDifficulty;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  isActive?: boolean;
}

export class WorkoutPlanItemViewDto {
  @ApiProperty()
  exerciseApiId!: string;

  @ApiProperty({ type: String, nullable: true })
  exerciseName!: string | null;

  @ApiProperty()
  exerciseDeleted!: boolean;

  @ApiProperty()
  exerciseIsActive!: boolean;

  @ApiProperty()
  sets!: number;

  @ApiProperty()
  reps!: number;

  @ApiProperty()
  restSeconds!: number;

  @ApiProperty({ type: String, nullable: true })
  notes!: string | null;
}

export class WorkoutPlanDayViewDto {
  @ApiProperty()
  label!: string;

  @ApiProperty({ type: [WorkoutPlanItemViewDto] })
  items!: WorkoutPlanItemViewDto[];
}

export class WorkoutPlanSummaryViewDto {
  @ApiProperty()
  apiId!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ enum: WORKOUT_PLAN_GOALS })
  goal!: WorkoutPlanGoal;

  @ApiProperty({ enum: WorkoutDifficulty })
  difficulty!: WorkoutDifficulty;

  @ApiProperty()
  durationWeeks!: number;

  @ApiProperty()
  dayCount!: number;

  @ApiProperty()
  exerciseCount!: number;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class WorkoutPlanDetailViewDto extends WorkoutPlanSummaryViewDto {
  @ApiProperty({ type: [WorkoutPlanDayViewDto] })
  days!: WorkoutPlanDayViewDto[];
}

export class PaginatedWorkoutPlansViewDto {
  @ApiProperty({ type: [WorkoutPlanSummaryViewDto] })
  items!: WorkoutPlanSummaryViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}

// ==========================================
// ANNOUNCEMENTS DTOs
// ==========================================

export class CreateAnnouncementDto {
  @ApiProperty({ maxLength: 160 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Title is required.' })
  @MaxLength(160)
  title!: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Announcement message is required.' })
  @MaxLength(2000, { message: 'Announcement message cannot exceed 2000 characters.' })
  body!: string;

  @ApiProperty({ enum: ANNOUNCEMENT_TYPES })
  @IsString()
  @IsIn(ANNOUNCEMENT_TYPES)
  type!: AnnouncementType;

  @ApiPropertyOptional({ enum: AnnouncementTarget, default: AnnouncementTarget.ALL })
  @IsOptional()
  @IsEnum(AnnouncementTarget)
  target?: AnnouncementTarget;

  @ApiProperty({ description: '"ALL" for all branches, or a specific branchId' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Branch scope is required.' })
  branchScope!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  startsAt!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  endsAt!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateAnnouncementDto {
  @ApiPropertyOptional({ maxLength: 160 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Title cannot be blank.' })
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Announcement message cannot be blank.' })
  @MaxLength(2000, { message: 'Announcement message cannot exceed 2000 characters.' })
  body?: string;

  @ApiPropertyOptional({ enum: ANNOUNCEMENT_TYPES })
  @IsOptional()
  @IsString()
  @IsIn(ANNOUNCEMENT_TYPES)
  type?: AnnouncementType;

  @ApiPropertyOptional({ enum: AnnouncementTarget })
  @IsOptional()
  @IsEnum(AnnouncementTarget)
  target?: AnnouncementTarget;

  @ApiPropertyOptional({ description: '"ALL" for all branches, or a specific branchId' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  branchScope?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPinned?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class QueryAnnouncementsDto extends ContentPaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(160)
  search?: string;

  @ApiPropertyOptional({ enum: ANNOUNCEMENT_TYPES })
  @IsOptional()
  @IsString()
  @IsIn(ANNOUNCEMENT_TYPES)
  type?: AnnouncementType;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  branchScope?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'When true, returns only currently live announcements matching branch scope' })
  @IsOptional()
  @Transform(parseBooleanQuery)
  @IsBoolean()
  current?: boolean;
}

export class AnnouncementViewDto {
  @ApiProperty()
  apiId!: string;

  @ApiProperty()
  gymId!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ enum: ANNOUNCEMENT_TYPES })
  type!: AnnouncementType;

  @ApiProperty({ enum: AnnouncementTarget })
  target!: AnnouncementTarget;

  @ApiProperty()
  branchScope!: string;

  @ApiProperty({ type: String, nullable: true })
  branchName!: string | null;

  @ApiProperty({ format: 'date-time' })
  startsAt!: string;

  @ApiProperty({ format: 'date-time' })
  endsAt!: string;

  @ApiProperty()
  isPinned!: boolean;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  createdBy!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PaginatedAnnouncementsViewDto {
  @ApiProperty({ type: [AnnouncementViewDto] })
  items!: AnnouncementViewDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;
}

export class DeleteContentResponseDto {
  @ApiProperty()
  deleted!: boolean;

  @ApiProperty()
  apiId!: string;
}

