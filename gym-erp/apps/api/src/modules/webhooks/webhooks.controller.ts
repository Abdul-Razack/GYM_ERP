import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/auth.decorators';
import {
  AttendanceWebhookGuard,
  WebhookAuthenticatedRequest,
} from './attendance-webhook.guard';
import { AttendanceWebhookDto } from './dto/attendance-webhook.dto';
import { AttendanceWebhookResult, WebhooksService } from './webhooks.service';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  @Post('attendance/:webhookPath')
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @UseGuards(AttendanceWebhookGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({
    name: 'x-webhook-timestamp',
    required: true,
    description: 'Unix epoch timestamp in seconds (must be within +/-5 minutes)',
  })
  @ApiHeader({
    name: 'x-webhook-signature',
    required: true,
    description: 'Hex HMAC-SHA256 of `${timestamp}.${rawBody}` signed with device webhookSecret',
  })
  @ApiOperation({
    summary:
      'Ingest signed biometric/attendance device event (auth_resolve_device_tenant + HMAC-SHA256 + replay guard)',
  })
  ingestAttendance(
    @Req() req: WebhookAuthenticatedRequest,
    @Body() dto: AttendanceWebhookDto,
  ): Promise<AttendanceWebhookResult> {
    if (!req.webhookContext) {
      throw new UnauthorizedException('Verified webhook device context is missing.');
    }
    return this.webhooksService.ingestAttendanceEvent(req.webhookContext, dto);
  }
}
