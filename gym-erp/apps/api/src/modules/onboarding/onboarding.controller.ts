import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { type AuthenticatedUser } from '../../auth/auth-provider.interface';
import { CurrentUser, Public, SkipTenant } from '../../common/decorators/auth.decorators';
import {
  DevRegisterOnboardingDto,
  OnboardingStatusResponseDto,
  RegisterOnboardingDto,
  RegisterOnboardingResponseDto,
} from './dto/onboarding.dto';
import { OnboardingService } from './onboarding.service';

@ApiTags('Onboarding')
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly onboardingService: OnboardingService) {}

  @Post('register')
  @Public()
  @SkipTenant()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @ApiOperation({
    summary: 'Self-register a new gym owner with a verified Google id_token (creates TRIAL gym)',
  })
  @ApiCreatedResponse({ type: RegisterOnboardingResponseDto })
  register(@Body() dto: RegisterOnboardingDto): Promise<RegisterOnboardingResponseDto> {
    return this.onboardingService.registerWithGoogleToken(dto);
  }

  @Post('dev-register')
  @Public()
  @SkipTenant()
  @ApiOperation({
    summary: 'Dev-only gym onboarding simulating verified Google identity (404 outside local dev mode)',
  })
  @ApiCreatedResponse({ type: RegisterOnboardingResponseDto })
  devRegister(@Body() dto: DevRegisterOnboardingDto): Promise<RegisterOnboardingResponseDto> {
    return this.onboardingService.registerForDev(dto);
  }

  @Get('status')
  @SkipTenant()
  @ApiSecurity('x-user-id')
  @ApiQuery({ name: 'gymId', required: false, description: 'Optional specific owner gym ID' })
  @ApiOperation({ summary: 'Return owner setup checklist status for authenticated caller' })
  @ApiOkResponse({ type: OnboardingStatusResponseDto })
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Query('gymId') gymId?: string,
  ): Promise<OnboardingStatusResponseDto> {
    return this.onboardingService.getStatus(user, gymId);
  }
}

