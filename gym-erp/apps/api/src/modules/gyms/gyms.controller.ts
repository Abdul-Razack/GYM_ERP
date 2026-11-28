import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { GymRole, PlatformRole } from '@gym-erp/database';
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
  CreateGymDto,
  GymViewDto,
  PaginatedAdminGymsViewDto,
  QueryAdminGymsDto,
  UpdateGymProfileDto,
  UpdateGymStatusDto,
} from './dto/gym.dto';
import { GymsService } from './gyms.service';

@ApiTags('Gyms')
@ApiSecurity('x-user-id')
@Controller('gyms')
export class GymsController {
  constructor(private readonly gymsService: GymsService) {}

  @Post()
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Create a gym under an organization (SUPER_ADMIN only)' })
  @ApiCreatedResponse({ type: GymViewDto })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGymDto) {
    return this.gymsService.createForSuperAdmin(user, dto);
  }

  @Get()
  @SkipTenant()
  @ApiOperation({
    summary: 'List all gyms (SUPER_ADMIN paginated) or caller accessible gyms',
  })
  @ApiOkResponse({ type: PaginatedAdminGymsViewDto })
  listOrFindAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: QueryAdminGymsDto,
  ) {
    if (user.platformRole === PlatformRole.SUPER_ADMIN) {
      return this.gymsService.findAllForSuperAdmin(query);
    }
    return this.gymsService.listAccessible(user);
  }

  @Get(':gymId')
  @ApiSecurity('x-gym-id')
  @ApiOperation({ summary: 'Get active tenant gym details (gym_app_user + RLS)' })
  @ApiOkResponse({ type: GymViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('gymId') gymId: string,
  ) {
    return this.gymsService.findOneInTenant(tenant, gymId);
  }

  @Patch(':gymId')
  @ApiSecurity('x-gym-id')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Update gym profile columns (gym_app_user column grants + RLS)' })
  @ApiOkResponse({ type: GymViewDto })
  updateProfile(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('gymId') gymId: string,
    @Body() dto: UpdateGymProfileDto,
  ) {
    return this.gymsService.updateProfile(tenant, gymId, dto);
  }

  @Patch(':gymId/status')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Change gym status with audit reason (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: GymViewDto })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('gymId') gymId: string,
    @Body() dto: UpdateGymStatusDto,
  ) {
    return this.gymsService.updateStatusForSuperAdmin(user, gymId, dto);
  }
}

