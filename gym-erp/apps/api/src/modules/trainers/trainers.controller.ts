import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import {
  AuthenticatedTenantContext,
  AuthenticatedUser,
} from '../../auth/auth-provider.interface';
import {
  CurrentTenant,
  CurrentUser,
  RequireSuperAdmin,
  Roles,
  SkipTenant,
} from '../../common/decorators/auth.decorators';
import {
  AddTrainerCertificationDto,
  AddTrainerSpecialtyDto,
  CreateSpecialtyDto,
  CreateTrainerAssignmentDto,
  CreateTrainerDto,
  DeleteTrainerResponseDto,
  PaginatedTrainerAssignmentsViewDto,
  PaginatedTrainersViewDto,
  QueryTrainerAssignmentsDto,
  QueryTrainersDto,
  SpecialtyViewDto,
  TrainerAssignmentViewDto,
  TrainerCertificationViewDto,
  TrainerDetailViewDto,
  TrainerSpecialtyViewDto,
  UpdateTrainerAssignmentDto,
  UpdateTrainerCertificationDto,
  UpdateTrainerDto,
} from './dto/trainer.dto';
import { TrainersService } from './trainers.service';

@ApiTags('Specialties')
@ApiSecurity('x-user-id')
@Controller('specialties')
export class SpecialtiesController {
  constructor(private readonly trainersService: TrainersService) {}

  @Get()
  @SkipTenant()
  @ApiOperation({ summary: 'List global trainer specialties catalog (gym_app_user read)' })
  @ApiOkResponse({ type: [SpecialtyViewDto] })
  findAll() {
    return this.trainersService.listSpecialties();
  }

  @Post()
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Create a global trainer specialty (SUPER_ADMIN only)' })
  @ApiCreatedResponse({ type: SpecialtyViewDto })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateSpecialtyDto) {
    return this.trainersService.createSpecialtyForSuperAdmin(user, dto);
  }
}

@ApiTags('Trainers')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('trainers')
export class TrainersController {
  constructor(private readonly trainersService: TrainersService) {}

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Create a trainer profile in active gym' })
  @ApiCreatedResponse({ type: TrainerDetailViewDto })
  create(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateTrainerDto) {
    return this.trainersService.create(tenant, dto);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'List trainers with active assignments, specialty names, and next expiry' })
  @ApiOkResponse({ type: PaginatedTrainersViewDto })
  findAll(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryTrainersDto) {
    return this.trainersService.findAll(tenant, query);
  }

  @Get(':trainerId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Get trainer profile by ID in active gym' })
  @ApiOkResponse({ type: TrainerDetailViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
  ) {
    return this.trainersService.findOne(tenant, trainerId);
  }

  @Patch(':trainerId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update trainer profile or status' })
  @ApiOkResponse({ type: TrainerDetailViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
    @Body() dto: UpdateTrainerDto,
  ) {
    return this.trainersService.update(tenant, trainerId, dto);
  }

  @Delete(':trainerId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Delete unused trainer (OWNER only, RESTRICT on assignments)' })
  @ApiOkResponse({ type: DeleteTrainerResponseDto })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
  ) {
    return this.trainersService.remove(tenant, trainerId);
  }

  @Post(':trainerId/certifications')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Add certification to trainer' })
  @ApiCreatedResponse({ type: TrainerCertificationViewDto })
  addCertification(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
    @Body() dto: AddTrainerCertificationDto,
  ) {
    return this.trainersService.addCertification(tenant, trainerId, dto);
  }

  @Patch(':trainerId/certifications/:certId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update trainer certification details' })
  @ApiOkResponse({ type: TrainerCertificationViewDto })
  updateCertification(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
    @Param('certId') certId: string,
    @Body() dto: UpdateTrainerCertificationDto,
  ) {
    return this.trainersService.updateCertification(tenant, trainerId, certId, dto);
  }

  @Delete(':trainerId/certifications/:certId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Remove certification from trainer' })
  @ApiOkResponse({ type: DeleteTrainerResponseDto })
  removeCertification(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
    @Param('certId') certId: string,
  ) {
    return this.trainersService.removeCertification(tenant, trainerId, certId);
  }

  @Post(':trainerId/specialties')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Link global specialtyId to trainer' })
  @ApiCreatedResponse({ type: TrainerSpecialtyViewDto })
  addSpecialty(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
    @Body() dto: AddTrainerSpecialtyDto,
  ) {
    return this.trainersService.addSpecialty(tenant, trainerId, dto);
  }

  @Delete(':trainerId/specialties/:specialtyId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Unlink specialtyId from trainer' })
  @ApiOkResponse({ type: DeleteTrainerResponseDto })
  removeSpecialty(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('trainerId') trainerId: string,
    @Param('specialtyId') specialtyId: string,
  ) {
    return this.trainersService.removeSpecialty(tenant, trainerId, specialtyId);
  }
}

@ApiTags('Trainer Assignments')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('trainer-assignments')
export class TrainerAssignmentsController {
  constructor(private readonly trainersService: TrainersService) {}

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Assign a member to a trainer (same-gym + active unique enforced)' })
  @ApiCreatedResponse({ type: TrainerAssignmentViewDto })
  create(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Body() dto: CreateTrainerAssignmentDto,
  ) {
    return this.trainersService.createAssignment(tenant, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'List trainer assignments for caller linked trainer or member profile' })
  @ApiOkResponse({ type: [TrainerAssignmentViewDto] })
  findMine(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    return this.trainersService.findMyAssignments(tenant);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'List trainer-member assignments in active gym' })
  @ApiOkResponse({ type: PaginatedTrainerAssignmentsViewDto })
  findAll(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryTrainerAssignmentsDto,
  ) {
    return this.trainersService.findAllAssignments(tenant, query);
  }

  @Get(':assignmentId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Get trainer assignment by ID' })
  @ApiOkResponse({ type: TrainerAssignmentViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.trainersService.findOneAssignment(tenant, assignmentId);
  }

  @Patch(':assignmentId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Update trainer assignment status, endDate, or notes' })
  @ApiOkResponse({ type: TrainerAssignmentViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: UpdateTrainerAssignmentDto,
  ) {
    return this.trainersService.updateAssignment(tenant, assignmentId, dto);
  }

  @Delete(':assignmentId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Delete trainer assignment' })
  @ApiOkResponse({ type: DeleteTrainerResponseDto })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('assignmentId') assignmentId: string,
  ) {
    return this.trainersService.removeAssignment(tenant, assignmentId);
  }
}
