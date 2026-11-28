import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser } from '../../auth/auth-provider.interface';
import {
  CurrentUser,
  RequireSuperAdmin,
  SkipTenant,
} from '../../common/decorators/auth.decorators';
import {
  AdminOrganizationViewDto,
  CreateOrganizationDto,
  PaginatedOrganizationsViewDto,
  QueryOrganizationsDto,
  UpdateOrganizationDto,
  UpdateOrganizationStatusDto,
} from './dto/organization.dto';
import { OrganizationsService } from './organizations.service';

@ApiTags('Organizations')
@ApiSecurity('x-user-id')
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Post()
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Create an organization (SUPER_ADMIN only)' })
  @ApiCreatedResponse({ type: AdminOrganizationViewDto })
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateOrganizationDto) {
    return this.organizationsService.create(user, dto);
  }

  @Get()
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'List all organizations with counts, search and status filter (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: PaginatedOrganizationsViewDto })
  findAll(@Query() query: QueryOrganizationsDto) {
    return this.organizationsService.findAllForSuperAdmin(query);
  }

  @Get('current')
  @SkipTenant()
  @ApiOperation({ summary: 'Get authenticated caller organization (gym_app_user + RLS)' })
  getCurrent(@CurrentUser() user: AuthenticatedUser) {
    return this.organizationsService.getCurrentOrganization(user);
  }

  @Patch(':organizationId')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Update organization metadata or status (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: AdminOrganizationViewDto })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('organizationId') organizationId: string,
    @Body() dto: UpdateOrganizationDto,
  ) {
    return this.organizationsService.update(user, organizationId, dto);
  }

  @Patch(':organizationId/status')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Change organization status with audit reason (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: AdminOrganizationViewDto })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('organizationId') organizationId: string,
    @Body() dto: UpdateOrganizationStatusDto,
  ) {
    return this.organizationsService.updateStatusForSuperAdmin(user, organizationId, dto);
  }
}

