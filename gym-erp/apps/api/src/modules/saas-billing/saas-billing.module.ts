import { Module } from '@nestjs/common';
import { SaasBillingController } from './saas-billing.controller';
import { SaasBillingService } from './saas-billing.service';

@Module({
  controllers: [SaasBillingController],
  providers: [SaasBillingService],
  exports: [SaasBillingService],
})
export class SaasBillingModule {}

