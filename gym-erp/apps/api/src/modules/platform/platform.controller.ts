import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { RequireSuperAdmin, SkipTenant } from '../../common/decorators/auth.decorators';
import { PlatformOverviewDto } from './dto/platform-overview.dto';
import { PlatformService } from './platform.service';

@ApiTags('Platform')
@ApiSecurity('x-user-id')
@Controller('platform')
export class PlatformController {
  constructor(private readonly platformService: PlatformService) {}

  @Get('overview')
  @RequireSuperAdmin()
  @SkipTenant()
  @ApiOperation({ summary: 'Get platform-wide overview counts and SaaS billing totals (SUPER_ADMIN only)' })
  @ApiOkResponse({ type: PlatformOverviewDto })
  overview() {
    return this.platformService.getOverview();
  }
}

