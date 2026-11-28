import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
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
  CreateMemberDto,
  DeleteMemberResponseDto,
  MemberViewDto,
  PaginatedMembersViewDto,
  QueryMembersDto,
  UpdateMemberDto,
} from './dto/member.dto';
import { MembersService } from './members.service';

@ApiTags('Members')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('members')
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Post()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Create a gym member (gym_app_user + RLS + same-org user guard)' })
  @ApiCreatedResponse({ type: MemberViewDto })
  create(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: CreateMemberDto) {
    return this.membersService.create(tenant, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'Get linked member profile for authenticated user in active gym' })
  @ApiOkResponse({ type: MemberViewDto })
  findMe(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    return this.membersService.findMe(tenant);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'List members in active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: PaginatedMembersViewDto })
  findAll(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryMembersDto) {
    return this.membersService.findAll(tenant, query);
  }

  @Get(':memberId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK, GymRole.TRAINER)
  @ApiOperation({ summary: 'Get single member by ID in active gym' })
  @ApiOkResponse({ type: MemberViewDto })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('memberId') memberId: string,
  ) {
    return this.membersService.findOne(tenant, memberId);
  }

  @Patch(':memberId')
  @Roles(GymRole.OWNER, GymRole.MANAGER, GymRole.FRONT_DESK)
  @ApiOperation({ summary: 'Update member profile, branch assignment, or status' })
  @ApiOkResponse({ type: MemberViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('memberId') memberId: string,
    @Body() dto: UpdateMemberDto,
  ) {
    return this.membersService.update(tenant, memberId, dto);
  }

  @Delete(':memberId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Delete unused member record (OWNER only, RESTRICT enforced)' })
  @ApiOkResponse({ type: DeleteMemberResponseDto })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('memberId') memberId: string,
  ) {
    return this.membersService.remove(tenant, memberId);
  }
}

