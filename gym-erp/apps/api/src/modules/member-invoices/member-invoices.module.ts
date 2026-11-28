import { Module } from '@nestjs/common';
import { MemberInvoicesController } from './member-invoices.controller';
import { MemberInvoicesService } from './member-invoices.service';

@Module({
  controllers: [MemberInvoicesController],
  providers: [MemberInvoicesService],
  exports: [MemberInvoicesService],
})
export class MemberInvoicesModule {}

