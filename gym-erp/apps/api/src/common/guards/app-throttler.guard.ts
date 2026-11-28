import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerException, ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';

export const RATE_LIMIT_ERROR_MESSAGE = 'Too many requests. Please wait a moment and try again.';

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const ip =
      typeof req.ip === 'string' && req.ip.trim().length > 0 ? req.ip.trim() : 'unknown';

    const params = req.params as Record<string, unknown> | undefined;
    const rawWebhookPath = params?.webhookPath;
    const webhookPath =
      typeof rawWebhookPath === 'string' ? rawWebhookPath.trim() : '';

    if (webhookPath) {
      return `${ip}:webhook:${webhookPath}`;
    }

    return ip;
  }

  protected async getErrorMessage(
    _context: ExecutionContext,
    _throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<string> {
    return RATE_LIMIT_ERROR_MESSAGE;
  }

  protected async throwThrottlingException(
    _context: ExecutionContext,
    _throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    throw new ThrottlerException(RATE_LIMIT_ERROR_MESSAGE);
  }
}

