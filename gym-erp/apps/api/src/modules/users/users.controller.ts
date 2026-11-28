import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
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
  CreateOrgUserDto,
  CreatePlatformUserDto,
  QueryPlatformUsersDto,
  QueryUsersDto,
  UpdateUserProfileDto,
  UpdateUserStatusDto,
  UserViewDto,
} from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiSecurity('x-user-id')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiSecurity('x-gym-id')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Create a USER inside active organization (OWNER only)' })
  @ApiCreatedResponse({ type: UserViewDto })
  createInOrg(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateOrgUserDto) {
    return this.usersService.createInOrg(tenant, dto);
  }

  @Post('platform')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Create platform/org user (SUPER_ADMIN only)' })
  @ApiCreatedResponse({ type: UserViewDto })
  createForSuperAdmin(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreatePlatformUserDto) {
    return this.usersService.createForSuperAdmin(user, dto);
  }

  @Get('platform')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'List users across organizations for platform administration (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: [UserViewDto] })
  findAllPlatform(@Query() query: QueryPlatformUsersDto) {
    return this.usersService.findAllForSuperAdmin(query);
  }

  @Get()
  @ApiSecurity('x-gym-id')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'List users in active organization (gym_app_user + RLS)' })
  @ApiOkResponse({ type: [UserViewDto] })
  findAllInOrg(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryUsersDto,
  ) {
    return this.usersService.findAllInOrg(tenant, query);
  }

  @Patch('me')
  @SkipTenant()
  @ApiOperation({ summary: 'Update authenticated caller profile (gym_app_user column grants + RLS)' })
  updateMe(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateUserProfileDto) {
    return this.usersService.updateOwnProfile(user, dto);
  }

  @Patch(':userId/profile')
  @ApiSecurity('x-gym-id')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Update org user profile columns (gym_app_user column grants + RLS)' })
  updateOrgUserProfile(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('userId') userId: string,
    @Body() dto: UpdateUserProfileDto,
  ) {
    return this.usersService.updateOrgUserProfile(tenant, userId, dto);
  }

  @Patch(':userId/status')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Change user status & disabledAt bijection (SUPER_ADMIN only)' })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('userId') userId: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.usersService.updateStatusForSuperAdmin(user, userId, dto);
  }
}

