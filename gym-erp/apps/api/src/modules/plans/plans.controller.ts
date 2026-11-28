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
import {
  CreatePlanDto,
  CreatePlanVersionDto,
  DeletePlanResponseDto,
  PaginatedPlansViewDto,
  PlanVersionViewDto,
  PlanViewDto,
  QueryPlansDto,
  UpdatePlanDto,
  UpdatePlanVersionDto,
} from './dto/plan.dto';
import { PlansService } from './plans.service';

@ApiTags('Plans')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('plans')
export class PlansController {
  constructor(private readonly plansService: PlansService) {}

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Create a membership plan in active gym' })
  @ApiCreatedResponse({ type: PlanViewDto })
  createPlan(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreatePlanDto) {
    return this.plansService.createPlan(tenant, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List membership plans and versions in active gym' })
  @ApiOkResponse({ type: PaginatedPlansViewDto })
  findAllPlans(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryPlansDto) {
    return this.plansService.findAllPlans(tenant, query);
  }

  @Get(':planId')
  @ApiOperation({ summary: 'Get membership plan and version history by ID' })
  @ApiOkResponse({ type: PlanViewDto })
  findOnePlan(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
  ) {
    return this.plansService.findOnePlan(tenant, planId);
  }

  @Patch(':planId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update membership plan metadata or active state' })
  @ApiOkResponse({ type: PlanViewDto })
  updatePlan(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
    @Body() dto: UpdatePlanDto,
  ) {
    return this.plansService.updatePlan(tenant, planId, dto);
  }

  @Delete(':planId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Delete unused membership plan (OWNER only, RESTRICT enforced)' })
  @ApiOkResponse({ type: DeletePlanResponseDto })
  removePlan(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
  ) {
    return this.plansService.removePlan(tenant, planId);
  }

  @Post(':planId/versions')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Publish next immutable pricing/duration version for a plan' })
  @ApiCreatedResponse({ type: PlanVersionViewDto })
  createVersion(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
    @Body() dto: CreatePlanVersionDto,
  ) {
    return this.plansService.createVersion(tenant, planId, dto);
  }

  @Get(':planId/versions')
  @ApiOperation({ summary: 'List versions of a membership plan' })
  @ApiOkResponse({ type: [PlanVersionViewDto] })
  findAllVersions(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
  ) {
    return this.plansService.findAllVersions(tenant, planId);
  }

  @Get(':planId/versions/:versionId')
  @ApiOperation({ summary: 'Get specific version of a membership plan' })
  @ApiOkResponse({ type: PlanVersionViewDto })
  findOneVersion(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.plansService.findOneVersion(tenant, planId, versionId);
  }

  @Patch(':planId/versions/:versionId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Retire or set effectiveTo on a plan version (pricing immutable)' })
  @ApiOkResponse({ type: PlanVersionViewDto })
  updateVersion(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
    @Param('versionId') versionId: string,
    @Body() dto: UpdatePlanVersionDto,
  ) {
    return this.plansService.updateVersion(tenant, planId, versionId, dto);
  }

  @Delete(':planId/versions/:versionId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Delete unused plan version (OWNER only, RESTRICT enforced)' })
  @ApiOkResponse({ type: DeletePlanResponseDto })
  removeVersion(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('planId') planId: string,
    @Param('versionId') versionId: string,
  ) {
    return this.plansService.removeVersion(tenant, planId, versionId);
  }
}

