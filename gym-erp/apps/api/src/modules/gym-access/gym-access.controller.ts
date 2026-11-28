import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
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
  GrantGymAccessDto,
  GymAccessViewDto,
  RevokeGymAccessResponseDto,
  UpdateGymAccessDto,
} from './dto/gym-access.dto';
import { GymAccessService } from './gym-access.service';

@ApiTags('Gym Access')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('gym-access')
export class GymAccessController {
  constructor(private readonly gymAccessService: GymAccessService) {}

  @Post()
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Grant user access to active gym/branch (gym_app_user + cross-org trigger)' })
  @ApiCreatedResponse({ type: GymAccessViewDto })
  grant(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: GrantGymAccessDto) {
    return this.gymAccessService.grant(tenant, dto);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'List access mappings for active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: [GymAccessViewDto] })
  findAll(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    return this.gymAccessService.findAll(tenant);
  }

  @Patch(':accessId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Update role/branch for an access mapping in active gym (OWNER only)' })
  @ApiOkResponse({ type: GymAccessViewDto })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('accessId') accessId: string,
    @Body() dto: UpdateGymAccessDto,
  ) {
    return this.gymAccessService.update(tenant, accessId, dto);
  }

  @Delete(':accessId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Revoke user gym access in active gym (OWNER only)' })
  @ApiOkResponse({ type: RevokeGymAccessResponseDto })
  revoke(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('accessId') accessId: string,
  ) {
    return this.gymAccessService.revoke(tenant, accessId);
  }
}

