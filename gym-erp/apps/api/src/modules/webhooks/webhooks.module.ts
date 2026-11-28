import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { AttendanceWebhookGuard } from './attendance-webhook.guard';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [AttendanceModule],
  controllers: [WebhooksController],
  providers: [WebhooksService, AttendanceWebhookGuard],
})
export class WebhooksModule {}
