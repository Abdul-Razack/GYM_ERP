import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { CurrentTenant, Roles } from '../../common/decorators/auth.decorators';
import { ContentService } from './content.service';
import {
  AnnouncementViewDto,
  CreateAnnouncementDto,
  CreateExerciseDto,
  CreateWorkoutPlanDto,
  DeleteContentResponseDto,
  ExerciseViewDto,
  PaginatedAnnouncementsViewDto,
  PaginatedExercisesViewDto,
  PaginatedWorkoutPlansViewDto,
  QueryAnnouncementsDto,
  QueryExercisesDto,
  QueryWorkoutPlansDto,
  UpdateAnnouncementDto,
  UpdateExerciseDto,
  UpdateWorkoutPlanDto,
  WorkoutPlanDetailViewDto,
} from './dto/content.dto';

@ApiTags('Exercises')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('exercises')
export class ExercisesController {
  constructor(private readonly contentService: ContentService) {}

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'List exercises in the active gym content workspace' })
  @ApiOkResponse({ type: PaginatedExercisesViewDto })
  list(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryExercisesDto) {
    return this.contentService.listExercises(tenant, query);
  }

  @Get(':exerciseId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Get a single exercise by apiId' })
  @ApiOkResponse({ type: ExerciseViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('exerciseId') exerciseId: string,
  ) {
    return this.contentService.getExercise(tenant, exerciseId);
  }

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER)
  @ApiOperation({ summary: 'Create an exercise (OWNER, MANAGER, TRAINER)' })
  @ApiCreatedResponse({ type: ExerciseViewDto })
  create(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateExerciseDto) {
    return this.contentService.createExercise(tenant, dto);
  }

  @Patch(':exerciseId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER)
  @ApiOperation({ summary: 'Update an exercise (OWNER, MANAGER, TRAINER)' })
  @ApiOkResponse({ type: ExerciseViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('exerciseId') exerciseId: string,
    @Body() dto: UpdateExerciseDto,
  ) {
    return this.contentService.updateExercise(tenant, exerciseId, dto);
  }

  @Delete(':exerciseId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Delete an unused exercise (OWNER, MANAGER only)' })
  @ApiOkResponse({ type: DeleteContentResponseDto })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('exerciseId') exerciseId: string,
  ) {
    return this.contentService.deleteExercise(tenant, exerciseId);
  }
}

@ApiTags('Workout Plans')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('workout-plans')
export class WorkoutPlansController {
  constructor(private readonly contentService: ContentService) {}

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'List workout plans in the active gym content workspace' })
  @ApiOkResponse({ type: PaginatedWorkoutPlansViewDto })
  list(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryWorkoutPlansDto) {
    return this.contentService.listWorkoutPlans(tenant, query);
  }

  @Get(':planId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Get workout plan detail with resolved exercise names' })
  @ApiOkResponse({ type: WorkoutPlanDetailViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
  ) {
    return this.contentService.getWorkoutPlan(tenant, planId);
  }

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER)
  @ApiOperation({ summary: 'Create a workout plan (OWNER, MANAGER, TRAINER)' })
  @ApiCreatedResponse({ type: WorkoutPlanDetailViewDto })
  create(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateWorkoutPlanDto) {
    return this.contentService.createWorkoutPlan(tenant, dto);
  }

  @Patch(':planId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER)
  @ApiOperation({ summary: 'Update a workout plan (OWNER, MANAGER, TRAINER)' })
  @ApiOkResponse({ type: WorkoutPlanDetailViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
    @Body() dto: UpdateWorkoutPlanDto,
  ) {
    return this.contentService.updateWorkoutPlan(tenant, planId, dto);
  }

  @Post(':planId/duplicate')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER)
  @ApiOperation({ summary: 'Duplicate an existing workout plan (OWNER, MANAGER, TRAINER)' })
  @ApiCreatedResponse({ type: WorkoutPlanDetailViewDto })
  duplicate(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
  ) {
    return this.contentService.duplicateWorkoutPlan(tenant, planId);
  }

  @Delete(':planId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Delete a workout plan (OWNER, MANAGER only)' })
  @ApiOkResponse({ type: DeleteContentResponseDto })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
  ) {
    return this.contentService.deleteWorkoutPlan(tenant, planId);
  }
}

@ApiTags('Announcements')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('announcements')
export class AnnouncementsController {
  constructor(private readonly contentService: ContentService) {}

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'List announcements (supports ?current=true for live items)' })
  @ApiOkResponse({ type: PaginatedAnnouncementsViewDto })
  list(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryAnnouncementsDto) {
    return this.contentService.listAnnouncements(tenant, query);
  }

  @Get(':announcementId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.TRAINER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Get a single announcement by apiId' })
  @ApiOkResponse({ type: AnnouncementViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('announcementId') announcementId: string,
  ) {
    return this.contentService.getAnnouncement(tenant, announcementId);
  }

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Create an announcement (OWNER, MANAGER only)' })
  @ApiCreatedResponse({ type: AnnouncementViewDto })
  create(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateAnnouncementDto) {
    return this.contentService.createAnnouncement(tenant, dto);
  }

  @Patch(':announcementId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update an announcement (OWNER, MANAGER only)' })
  @ApiOkResponse({ type: AnnouncementViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('announcementId') announcementId: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    return this.contentService.updateAnnouncement(tenant, announcementId, dto);
  }

  @Delete(':announcementId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Delete an announcement (OWNER, MANAGER only)' })
  @ApiOkResponse({ type: DeleteContentResponseDto })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('announcementId') announcementId: string,
  ) {
    return this.contentService.deleteAnnouncement(tenant, announcementId);
  }
}

