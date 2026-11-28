import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { UserStatus } from '@gym-erp/database';
import {
  CurrentTenant,
  CurrentUser,
  Public,
  SkipTenant,
} from '../common/decorators/auth.decorators';
import { isLocalDatabaseUrl } from '../common/config/startup-safety';
import { PrismaService } from '../database/prisma.service';
import {
  AUTH_PROVIDER,
  AuthProvider,
  type AuthenticatedTenantContext,
  type AuthenticatedUser,
} from './auth-provider.interface';
import { ExchangeGoogleTokenDto } from './dto/exchange-google-token.dto';
import { GoogleTokenVerifierService } from './google-token-verifier.service';

@ApiTags('Auth & Tenant Context')
@ApiSecurity('x-user-id')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly googleVerifier: GoogleTokenVerifierService,
    @Inject(AUTH_PROVIDER) private readonly authProvider: AuthProvider,
  ) {}

  @Post('exchange')
  @Public()
  @SkipTenant()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exchange a verified Google id_token for an existing active GymERP userId',
  })
  async exchangeGoogleToken(@Body() dto: ExchangeGoogleTokenDto): Promise<{ userId: string }> {
    const identity = await this.googleVerifier.verifyIdToken(dto.id_token);
    const byEmail = await this.prisma.lookupUserByEmail(identity.email);
    if (!byEmail) {
      throw new UnauthorizedException(
        'No account found for this email. Ask your gym owner to add you.',
      );
    }

    const user = await this.prisma.lookupUserById(byEmail.id);
    if (!user) {
      throw new UnauthorizedException(
        'No account found for this email. Ask your gym owner to add you.',
      );
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException(`User account is ${user.status}.`);
    }

    return { userId: user.id };
  }

  @Get('dev-users')
  @Public()
  @SkipTenant()
  @ApiOperation({ summary: 'List active local users for dev sign-in selector (non-prod only)' })
  async getDevUsers() {
    const isProd = (this.configService.get<string>('NODE_ENV') ?? '').toLowerCase() === 'production';
    const dbUrl = this.configService.get<string>('DATABASE_URL');
    if (
      isProd ||
      this.prisma.authMode !== 'dev' ||
      !this.prisma.devAuthEnabled ||
      !isLocalDatabaseUrl(dbUrl)
    ) {
      throw new NotFoundException('Not found.');
    }

    return this.prisma.listDevUsers();
  }

  @Get('me')
  @SkipTenant()
  @ApiOperation({ summary: 'Return authenticated user and accessible gyms (via DB RPC)' })
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    const accessibleGyms = await this.prisma.getUserAccessibleGyms(user.id);
    return {
      authProvider: this.authProvider.name,
      user,
      accessibleGyms,
    };
  }

  @Get('tenant-context')
  @ApiSecurity('x-gym-id')
  @ApiOperation({ summary: 'Verify active tenant context and gym_app_user RLS visibility' })
  async getTenantContext(@CurrentTenant() tenant: AuthenticatedTenantContext) {
    const rlsCheck = await this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const ctxRows = await tx.$queryRaw<
          Array<{ currentGymId: string | null; currentOrgId: string | null; dbRole: string }>
        >`
          SELECT
            NULLIF(current_setting('app.current_gym_id', true), '') AS "currentGymId",
            NULLIF(current_setting('app.current_org_id', true), '') AS "currentOrgId",
            current_user AS "dbRole";
        `;

        const visibleGyms = await tx.gym.findMany({
          select: { id: true, organizationId: true, name: true, slug: true, status: true },
        });

        return {
          dbSession: ctxRows[0],
          visibleGymsCount: visibleGyms.length,
          gym: visibleGyms[0] ?? null,
        };
      },
    );

    return {
      tenant,
      rlsCheck,
    };
  }
}
