import { Module } from '@nestjs/common';
import { MemberPaymentsController } from './member-payments.controller';
import { MemberPaymentsService } from './member-payments.service';

@Module({
  controllers: [MemberPaymentsController],
  providers: [MemberPaymentsService],
  exports: [MemberPaymentsService],
})
export class MemberPaymentsModule {}

