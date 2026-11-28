import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  RawBodyRequest,
} from '@nestjs/common';
import { Request } from 'express';
import { VerifiedWebhookContext, WebhooksService } from './webhooks.service';

export interface WebhookAuthenticatedRequest extends RawBodyRequest<Request> {
  webhookContext?: VerifiedWebhookContext;
}

@Injectable()
export class AttendanceWebhookGuard implements CanActivate {
  constructor(private readonly webhooksService: WebhooksService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<WebhookAuthenticatedRequest>();
    const rawParam = req.params?.webhookPath;
    const webhookPath = Array.isArray(rawParam) ? (rawParam[0] ?? '') : (rawParam ?? '');

    if (!req.rawBody || !Buffer.isBuffer(req.rawBody) || req.rawBody.length === 0) {
      throw new BadRequestException(
        'Raw request body is required for webhook signature verification.',
      );
    }

    req.webhookContext = await this.webhooksService.verifyAndResolveDevice(
      webhookPath,
      req.headers['x-webhook-timestamp'],
      req.headers['x-webhook-signature'],
      req.rawBody,
    );

    return true;
  }
}

