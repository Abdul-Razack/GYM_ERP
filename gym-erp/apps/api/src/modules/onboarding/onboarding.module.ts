import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';

@Module({
  imports: [AuthModule, AuditLogsModule],
  controllers: [OnboardingController],
  providers: [OnboardingService],
  exports: [OnboardingService],
})
export class OnboardingModule {}

