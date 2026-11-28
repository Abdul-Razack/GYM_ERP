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
import { BranchesService } from './branches.service';
import {
  BranchViewDto,
  CreateBranchDto,
  DeleteBranchResponseDto,
  QueryBranchesDto,
  UpdateBranchDto,
} from './dto/branch.dto';

@ApiTags('Branches')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Post()
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Create a branch inside active gym (gym_app_user + RLS)' })
  @ApiCreatedResponse({ type: BranchViewDto })
  create(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateBranchDto) {
    return this.branchesService.create(tenant, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List branches in active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: [BranchViewDto] })
  findAll(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryBranchesDto,
  ) {
    return this.branchesService.findAll(tenant, query);
  }

  @Get(':branchId')
  @ApiOperation({ summary: 'Get single branch by ID in active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: BranchViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('branchId') branchId: string,
  ) {
    return this.branchesService.findOne(tenant, branchId);
  }

  @Patch(':branchId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update branch profile or status (gym_app_user + RLS)' })
  @ApiOkResponse({ type: BranchViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('branchId') branchId: string,
    @Body() dto: UpdateBranchDto,
  ) {
    return this.branchesService.update(tenant, branchId, dto);
  }

  @Delete(':branchId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Delete unused branch in active gym (OWNER only, RESTRICT enforced)' })
  @ApiOkResponse({ type: DeleteBranchResponseDto })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('branchId') branchId: string,
  ) {
    return this.branchesService.remove(tenant, branchId);
  }
}

