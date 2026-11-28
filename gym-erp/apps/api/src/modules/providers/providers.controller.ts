import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import { AuthenticatedTenantContext, AuthenticatedUser } from '../../auth/auth-provider.interface';
import { CurrentTenant, CurrentUser, RequireSuperAdmin, Roles, SkipTenant } from '../../common/decorators/auth.decorators';
import {
  AdminContentCheckResultDto,
  AdminProviderConnectionViewDto,
  ConnectProviderDto,
  PaginatedAdminProvidersViewDto,
  QueryAdminProvidersDto,
  QueryProvidersDto,
  UpdateProviderDto,
} from './dto/provider.dto';
import { ProvidersService } from './providers.service';

@ApiTags('Providers')
@ApiSecurity('x-user-id')
@ApiSecurity('x-gym-id')
@Controller('providers')
export class ProvidersController {
  constructor(private readonly providersService: ProvidersService) {}

  @Get('admin')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'List all provider connections across gyms (SUPER_ADMIN only, secrets omitted)' })
  @ApiOkResponse({ type: PaginatedAdminProvidersViewDto })
  findAllForAdmin(@Query() query: QueryAdminProvidersDto) {
    return this.providersService.findAllForSuperAdmin(query);
  }

  @Post('admin/:connectionId/test')
  @RequireSuperAdmin()
  @SkipTenant()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify provider connection across gyms (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: AdminProviderConnectionViewDto })
  testForAdmin(
    @CurrentUser() user: AuthenticatedUser,
    @Param('connectionId') connectionId: string,
  ) {
    return this.providersService.testConnectionForSuperAdmin(user, connectionId);
  }

  @Post('admin/:connectionId/content-check')
  @RequireSuperAdmin()
  @SkipTenant()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Run a read-only content store probe (list limit 1) for a Sanity connection',
  })
  @ApiOkResponse({ type: AdminContentCheckResultDto })
  contentCheckForAdmin(@Param('connectionId') connectionId: string) {
    return this.providersService.contentCheckForSuperAdmin(connectionId);
  }

  @Post()
  @Roles(GymRole.OWNER)
  @ApiOperation({
    summary: 'Connect Neon or Sanity provider (AES-256-GCM env key encrypted, never returned/logged)',
  })
  connect(@CurrentTenant() tenant: AuthenticatedTenantContext, @Body() dto: ConnectProviderDto) {
    return this.providersService.connect(tenant, dto);
  }

  @Get()
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'List provider connection metadata in active gym (secrets omitted)' })
  findAll(@CurrentTenant() tenant: AuthenticatedTenantContext, @Query() query: QueryProvidersDto) {
    return this.providersService.findAll(tenant, query);
  }

  @Get(':connectionId')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'Get provider connection metadata by ID (secrets omitted)' })
  findOne(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('connectionId') connectionId: string,
  ) {
    return this.providersService.findOne(tenant, connectionId);
  }

  @Patch(':connectionId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Rotate API credentials or update projectRef for provider connection' })
  update(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('connectionId') connectionId: string,
    @Body() dto: UpdateProviderDto,
  ) {
    return this.providersService.update(tenant, connectionId, dto);
  }

  @Post(':connectionId/test')
  @Roles(GymRole.OWNER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify provider credentials against pinned fixed vendor HTTPS host (no SSRF)',
  })
  testConnection(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('connectionId') connectionId: string,
  ) {
    return this.providersService.testConnection(tenant, connectionId);
  }

  @Delete(':connectionId')
  @Roles(GymRole.OWNER)
  @ApiOperation({ summary: 'Disconnect and remove provider connection (OWNER only)' })
  remove(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Param('connectionId') connectionId: string,
  ) {
    return this.providersService.remove(tenant, connectionId);
  }
}

