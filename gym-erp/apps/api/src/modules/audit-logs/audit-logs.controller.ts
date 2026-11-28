import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { GymRole } from '@gym-erp/database';
import { CurrentTenant, RequireSuperAdmin, Roles, SkipTenant } from '../../common/decorators/auth.decorators';
import { type AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import {
  AuditLogListResponse,
  AuditLogsService,
  PlatformAuditLogListResponse,
} from './audit-logs.service';
import {
  PaginatedAuditLogsViewDto,
  PaginatedPlatformAuditLogsViewDto,
  QueryAuditLogsDto,
  QueryPlatformAuditLogsDto,
} from './dto/query-audit-logs.dto';

@ApiTags('Audit Logs')
@ApiSecurity('x-user-id')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get('platform')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'List platform-wide immutable audit logs across gyms (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: PaginatedPlatformAuditLogsViewDto })
  listForPlatform(@Query() query: QueryPlatformAuditLogsDto): Promise<PlatformAuditLogListResponse> {
    return this.auditLogsService.listForSuperAdmin(query);
  }

  @Get()
  @ApiSecurity('x-gym-id')
  @Roles(GymRole.OWNER, GymRole.MANAGER)
  @ApiOperation({ summary: 'List append-only audit logs for active gym (gym_app_user + RLS)' })
  @ApiOkResponse({ type: PaginatedAuditLogsViewDto })
  list(
    @CurrentTenant() tenant: AuthenticatedTenantContext,
    @Query() query: QueryAuditLogsDto,
  ): Promise<AuditLogListResponse> {
    return this.auditLogsService.listForGym(tenant, query);
  }
}
