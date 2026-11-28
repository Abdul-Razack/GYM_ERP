import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { getReadinessConfigCheck } from '../common/config/startup-safety';
import { Public, SkipTenant } from '../common/decorators/auth.decorators';
import { PrismaService } from '../database/prisma.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  @Get()
  @Public()
  @SkipTenant()
  @ApiOperation({ summary: 'Runtime database health check (backward-compatible)' })
  async getHealth() {
    const db = await this.prisma.ping();
    return {
      status: db.ok ? 'ok' : 'degraded',
      database: db.ok ? 'connected' : 'error',
      dbRole: db.dbRole,
      timezone: db.timezone,
      devAuth: this.prisma.devAuthEnabled,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('live')
  @Public()
  @SkipTenant()
  @ApiOperation({ summary: 'Liveness probe confirming API process is responsive' })
  getLive() {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @Public()
  @SkipTenant()
  @ApiOperation({
    summary: 'Readiness probe checking DB connectivity, non-BYPASSRLS role, and required env config',
  })
  async getReady() {
    const dbCheck = await this.prisma.checkReadiness();
    const configCheck = getReadinessConfigCheck({
      nodeEnv: this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV,
      authMode: this.configService.get<string>('AUTH_MODE') ?? process.env.AUTH_MODE,
      authJwtSecret:
        this.configService.get<string>('AUTH_JWT_SECRET') ?? process.env.AUTH_JWT_SECRET,
      databaseUrl: this.configService.get<string>('DATABASE_URL') ?? process.env.DATABASE_URL,
      adminDatabaseUrl:
        this.configService.get<string>('ADMIN_DATABASE_URL') ?? process.env.ADMIN_DATABASE_URL,
      googleClientId:
        this.configService.get<string>('GOOGLE_CLIENT_ID') ?? process.env.GOOGLE_CLIENT_ID,
      providerEncryptionKey:
        this.configService.get<string>('PROVIDER_ENCRYPTION_KEY') ??
        process.env.PROVIDER_ENCRYPTION_KEY,
      corsOrigins: this.configService.get<string>('CORS_ORIGINS') ?? process.env.CORS_ORIGINS,
    });

    const allOk = dbCheck.databaseOk && dbCheck.leastPrivilegeOk && configCheck.ok;
    const body = {
      status: allOk ? 'ok' : 'unavailable',
      checks: {
        database: dbCheck.databaseOk ? 'ok' : 'failed',
        leastPrivilege: dbCheck.leastPrivilegeOk ? 'ok' : 'failed',
        config: configCheck.ok ? 'ok' : 'failed',
      },
      ...(configCheck.missingOrInvalid.length > 0
        ? { missingOrInvalid: configCheck.missingOrInvalid }
        : {}),
      timestamp: new Date().toISOString(),
    };

    if (!allOk) {
      throw new ServiceUnavailableException(body);
    }
    return body;
  }
}
