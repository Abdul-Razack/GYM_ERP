import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AttendanceMethod, BranchStatus, GymStatus } from '@gym-erp/database';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service';
import { AttendanceRecordView, AttendanceService } from '../attendance/attendance.service';
import { AttendanceWebhookDto, WebhookAttendanceAction } from './dto/attendance-webhook.dto';

export interface AttendanceWebhookResult {
  accepted: true;
  action: WebhookAttendanceAction;
  deviceId: string;
  record: AttendanceRecordView;
}

export interface VerifiedWebhookContext {
  deviceId: string;
  gymId: string;
  branchId: string;
  organizationId: string;
  webhookDigest: string;
}

interface ResolvedDeviceTenantRow {
  deviceId: string;
  gymId: string;
  branchId: string;
  organizationId: string;
}

const MAX_PAST_SKEW_SECONDS = 300; // 5 minutes
const MAX_FUTURE_SKEW_SECONDS = 60; // 1 minute

export function parseWebhookHeaders(
  timestampHeader: string | string[] | undefined,
  signatureHeader: string | string[] | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
): { timestampStr: string; signatureHex: string } {
  if (
    Array.isArray(timestampHeader) ||
    typeof timestampHeader !== 'string' ||
    !timestampHeader.trim()
  ) {
    throw new UnauthorizedException('Missing x-webhook-timestamp header.');
  }
  const timestampStr = timestampHeader.trim();
  if (!/^\d{10,12}$/.test(timestampStr)) {
    throw new UnauthorizedException(
      'Invalid x-webhook-timestamp format (expected Unix epoch seconds).',
    );
  }
  const tsSeconds = Number.parseInt(timestampStr, 10);
  if (
    !Number.isSafeInteger(tsSeconds) ||
    nowSeconds - tsSeconds > MAX_PAST_SKEW_SECONDS ||
    tsSeconds - nowSeconds > MAX_FUTURE_SKEW_SECONDS
  ) {
    throw new UnauthorizedException('Webhook timestamp is outside the allowed replay window.');
  }

  if (
    Array.isArray(signatureHeader) ||
    typeof signatureHeader !== 'string' ||
    !signatureHeader.trim()
  ) {
    throw new UnauthorizedException('Missing x-webhook-signature header.');
  }
  const normalized = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new UnauthorizedException(
      'Invalid x-webhook-signature format (expected 64-char hex HMAC-SHA256).',
    );
  }

  return { timestampStr, signatureHex: normalized };
}

export function verifyWebhookHmacSignature(
  secret: string,
  timestampStr: string,
  rawBody: Buffer,
  providedHex: string,
): boolean {
  const expectedBuf = createHmac('sha256', secret)
    .update(`${timestampStr}.`, 'utf8')
    .update(rawBody)
    .digest();
  const providedBuf = Buffer.from(providedHex, 'hex');
  return expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
}

export function computeWebhookDigest(
  deviceId: string,
  timestampStr: string,
  rawBody: Buffer,
): string {
  return createHash('sha256')
    .update(deviceId, 'utf8')
    .update(':', 'utf8')
    .update(timestampStr, 'utf8')
    .update('.', 'utf8')
    .update(rawBody)
    .digest('hex');
}

@Injectable()
export class WebhooksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attendanceService: AttendanceService,
  ) {}

  /**
   * Authenticates a device webhook request via timestamp freshness, auth_resolve_device_tenant RPC,
   * RLS-scoped secret lookup, and timing-safe HMAC-SHA256 verification before DTO validation.
   */
  async verifyAndResolveDevice(
    webhookPath: string,
    timestampHeader: string | string[] | undefined,
    signatureHeader: string | string[] | undefined,
    rawBody: Buffer,
  ): Promise<VerifiedWebhookContext> {
    const cleanPath = webhookPath.trim();
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanPath)) {
      throw new NotFoundException('Attendance device webhook not found.');
    }

    const { timestampStr, signatureHex } = parseWebhookHeaders(timestampHeader, signatureHeader);

    const resolvedRows = await this.prisma.runtime.$queryRaw<ResolvedDeviceTenantRow[]>`
      SELECT "deviceId", "gymId", "branchId", "organizationId"
      FROM public.auth_resolve_device_tenant(${cleanPath});
    `;
    const resolved = resolvedRows[0];
    if (!resolved) {
      throw new NotFoundException('Active attendance device webhook not found.');
    }

    return this.prisma.runInTenant(
      { gymId: resolved.gymId, orgId: resolved.organizationId },
      async (tx) => {
        const [gym, branch, device] = await Promise.all([
          tx.gym.findUnique({ where: { id: resolved.gymId }, select: { status: true } }),
          tx.branch.findUnique({ where: { id: resolved.branchId }, select: { status: true } }),
          tx.attendanceDevice.findUnique({
            where: { id: resolved.deviceId },
            select: { id: true, branchId: true, isActive: true, webhookSecret: true },
          }),
        ]);

        if (!device || !device.isActive) {
          throw new NotFoundException('Active attendance device webhook not found.');
        }

        if (!verifyWebhookHmacSignature(device.webhookSecret, timestampStr, rawBody, signatureHex)) {
          throw new UnauthorizedException('Invalid webhook HMAC-SHA256 signature.');
        }

        if (!gym || (gym.status !== GymStatus.ACTIVE && gym.status !== GymStatus.TRIAL)) {
          throw new UnprocessableEntityException('Gym is suspended or cancelled.');
        }
        if (!branch || branch.status !== BranchStatus.ACTIVE) {
          throw new UnprocessableEntityException('Branch is not active.');
        }

        return {
          deviceId: device.id,
          gymId: resolved.gymId,
          branchId: resolved.branchId,
          organizationId: resolved.organizationId,
          webhookDigest: computeWebhookDigest(device.id, timestampStr, rawBody),
        };
      },
    );
  }

  async ingestAttendanceEvent(
    ctx: VerifiedWebhookContext,
    dto: AttendanceWebhookDto,
  ): Promise<AttendanceWebhookResult> {
    return this.prisma.runInTenant(
      { gymId: ctx.gymId, orgId: ctx.organizationId },
      async (tx) => {
        // Serialize identical signed deliveries and prevent intra-window replays
        const lockKey = `wh_replay:${ctx.deviceId}:${ctx.webhookDigest}`;
        await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(${lockKey}));`;

        const replayHit = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM public.audit_logs
          WHERE "gymId" = ${ctx.gymId}
            AND "createdAt" >= ((now() AT TIME ZONE 'UTC') - INTERVAL '6 minutes')
            AND "action" IN ('ATTENDANCE_CHECKED_IN', 'ATTENDANCE_CHECKED_OUT')
            AND details->>'webhookDigest' = ${ctx.webhookDigest}
          LIMIT 1;
        `;
        if (replayHit.length > 0) {
          throw new ConflictException('Replay detected: webhook event already processed.');
        }

        await tx.attendanceDevice.update({
          where: { id: ctx.deviceId },
          data: { lastSeenAt: new Date() },
        });

        const eventTime = dto.timestamp ? new Date(dto.timestamp) : undefined;
        const record =
          dto.action === WebhookAttendanceAction.CHECK_IN
            ? await this.attendanceService.checkInInTx(tx, {
                organizationId: ctx.organizationId,
                gymId: ctx.gymId,
                branchId: ctx.branchId,
                memberId: dto.memberId,
                deviceId: ctx.deviceId,
                method: dto.method ?? AttendanceMethod.BIOMETRIC,
                checkInTime: eventTime,
                notes: dto.notes ?? null,
                source: 'WEBHOOK',
                webhookDigest: ctx.webhookDigest,
              })
            : await this.attendanceService.checkOutInTx(tx, {
                organizationId: ctx.organizationId,
                gymId: ctx.gymId,
                memberId: dto.memberId,
                checkOutTime: eventTime,
                notes: dto.notes,
                enforceBranchId: ctx.branchId,
                source: 'WEBHOOK',
                webhookDigest: ctx.webhookDigest,
              });

        return {
          accepted: true,
          action: dto.action,
          deviceId: ctx.deviceId,
          record,
        };
      },
    );
  }
}
