import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AttendanceMethod,
  MemberStatus,
  Prisma,
  TenantTransactionClient,
} from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PaginatedResult, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CheckInDto, CheckOutDto, QueryAttendanceDto, QueryAttendanceSummaryDto, UpdateAttendanceNotesDto } from './dto/attendance.dto';

export interface AttendanceRecordView {
  id: string;
  gymId: string;
  branchId: string;
  branchName: string;
  memberId: string;
  memberFirstName: string;
  memberLastName: string;
  memberCode: string;
  deviceId: string | null;
  deviceName: string | null;
  method: AttendanceMethod;
  checkInTime: Date;
  checkOutTime: Date | null;
  notes: string | null;
  durationMinutes: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AttendanceSummaryView {
  totalCheckInsToday: number;
  currentlyInside: number;
  averageDurationMinutes: number | null;
}

const ATTENDANCE_INCLUDE = {
  member: {
    select: {
      firstName: true,
      lastName: true,
      memberCode: true,
    },
  },
  branch: {
    select: {
      name: true,
    },
  },
  device: {
    select: {
      name: true,
    },
  },
} satisfies Prisma.AttendanceRecordInclude;

type AttendanceWithRelations = Prisma.AttendanceRecordGetPayload<{
  include: typeof ATTENDANCE_INCLUDE;
}>;

function serializeAttendanceRecord(record: AttendanceWithRelations): AttendanceRecordView {
  return {
    id: record.id,
    gymId: record.gymId,
    branchId: record.branchId,
    branchName: record.branch.name,
    memberId: record.memberId,
    memberFirstName: record.member.firstName,
    memberLastName: record.member.lastName,
    memberCode: record.member.memberCode,
    deviceId: record.deviceId,
    deviceName: record.device?.name ?? null,
    method: record.method,
    checkInTime: record.checkInTime,
    checkOutTime: record.checkOutTime,
    notes: record.notes,
    durationMinutes: record.durationMinutes,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function getTodayIstRangeUtc(): { dayStartUtc: Date; dayEndUtc: Date } {
  const todayIst = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const dayStartUtc = new Date(`${todayIst}T00:00:00.000+05:30`);
  const dayEndUtc = new Date(dayStartUtc.getTime() + 86_400_000);
  return { dayStartUtc, dayEndUtc };
}

export interface RecordCheckInInput {
  organizationId: string;
  gymId: string;
  branchId: string;
  memberId: string;
  actorUserId?: string | null;
  deviceId?: string | null;
  method?: AttendanceMethod;
  checkInTime?: Date;
  notes?: string | null;
  source?: string;
  webhookDigest?: string;
}

export interface RecordCheckOutInput {
  organizationId: string;
  gymId: string;
  memberId: string;
  actorUserId?: string | null;
  checkOutTime?: Date;
  notes?: string | null;
  enforceBranchId?: string | null;
  source?: string;
  webhookDigest?: string;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /** Shared atomic check-in helper inside an active tenant transaction (reused by webhook module). */
  async checkInInTx(
    tx: TenantTransactionClient,
    input: RecordCheckInInput,
  ): Promise<AttendanceRecordView> {
    const member = await tx.member.findUnique({
      where: { id: input.memberId },
      select: { id: true, status: true },
    });
    if (!member) {
      throw new NotFoundException('Member not found in active gym.');
    }
    if (member.status !== MemberStatus.ACTIVE) {
      throw new UnprocessableEntityException('Cannot check in an inactive or suspended member.');
    }

    if (input.deviceId) {
      const device = await tx.attendanceDevice.findUnique({
        where: { id: input.deviceId },
        select: { id: true, isActive: true },
      });
      if (!device) {
        throw new NotFoundException('Attendance device not found in active gym.');
      }
      if (!device.isActive) {
        throw new UnprocessableEntityException('Attendance device is inactive.');
      }
    }

    const record = await tx.attendanceRecord.create({
      data: {
        gymId: input.gymId,
        branchId: input.branchId,
        memberId: member.id,
        deviceId: input.deviceId ?? null,
        method: input.method ?? AttendanceMethod.MANUAL,
        checkInTime: input.checkInTime ?? new Date(),
        notes: input.notes ?? null,
      },
      include: ATTENDANCE_INCLUDE,
    });

    await this.auditLogs.logInTx(tx, {
      organizationId: input.organizationId,
      gymId: input.gymId,
      userId: input.actorUserId ?? null,
      action: 'ATTENDANCE_CHECKED_IN',
      resourceType: 'AttendanceRecord',
      resourceId: record.id,
      details: {
        memberId: record.memberId,
        branchId: record.branchId,
        deviceId: record.deviceId,
        method: record.method,
        ...(input.source ? { source: input.source } : {}),
        ...(input.webhookDigest ? { webhookDigest: input.webhookDigest } : {}),
      },
    });

    return serializeAttendanceRecord(record);
  }

  /** Shared atomic check-out helper inside an active tenant transaction (reused by webhook module). */
  async checkOutInTx(
    tx: TenantTransactionClient,
    input: RecordCheckOutInput,
  ): Promise<AttendanceRecordView> {
    const openRecord = await tx.attendanceRecord.findFirst({
      where: {
        gymId: input.gymId,
        memberId: input.memberId,
        checkOutTime: null,
      },
    });
    if (!openRecord) {
      throw new NotFoundException('No open check-in record found for member.');
    }
    if (input.enforceBranchId && openRecord.branchId !== input.enforceBranchId) {
      throw new UnprocessableEntityException('Open check-in belongs to a different branch.');
    }

    const updated = await tx.attendanceRecord.update({
      where: { id: openRecord.id },
      data: {
        checkOutTime: input.checkOutTime ?? new Date(),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      include: ATTENDANCE_INCLUDE,
    });

    await this.auditLogs.logInTx(tx, {
      organizationId: input.organizationId,
      gymId: input.gymId,
      userId: input.actorUserId ?? null,
      action: 'ATTENDANCE_CHECKED_OUT',
      resourceType: 'AttendanceRecord',
      resourceId: updated.id,
      details: {
        memberId: updated.memberId,
        branchId: updated.branchId,
        durationMinutes: updated.durationMinutes,
        ...(input.source ? { source: input.source } : {}),
        ...(input.webhookDigest ? { webhookDigest: input.webhookDigest } : {}),
      },
    });

    return serializeAttendanceRecord(updated);
  }

  async checkIn(
    tenant: AuthenticatedTenantContext,
    dto: CheckInDto,
  ): Promise<AttendanceRecordView> {
    resolveScopedBranchId(tenant, dto.branchId);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) =>
        this.checkInInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          branchId: dto.branchId,
          memberId: dto.memberId,
          actorUserId: tenant.userId,
          deviceId: dto.deviceId ?? null,
          method: dto.method,
          checkInTime: dto.checkInTime ? new Date(dto.checkInTime) : undefined,
          notes: dto.notes ?? null,
        }),
    );
  }

  async checkOut(
    tenant: AuthenticatedTenantContext,
    dto: CheckOutDto,
  ): Promise<AttendanceRecordView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const open = await tx.attendanceRecord.findFirst({
          where: {
            gymId: tenant.gymId,
            memberId: dto.memberId,
            checkOutTime: null,
          },
          select: { id: true, branchId: true },
        });
        if (!open) {
          throw new NotFoundException('No open check-in record found for member.');
        }
        resolveScopedBranchId(tenant, open.branchId);

        return this.checkOutInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          memberId: dto.memberId,
          actorUserId: tenant.userId,
          checkOutTime: dto.checkOutTime ? new Date(dto.checkOutTime) : undefined,
          notes: dto.notes,
        });
      },
    );
  }

  async getTodaySummary(
    tenant: AuthenticatedTenantContext,
    query: QueryAttendanceSummaryDto,
  ): Promise<AttendanceSummaryView> {
    const scopedBranchId = resolveScopedBranchId(tenant, query.branchId);
    const { dayStartUtc, dayEndUtc } = getTodayIstRangeUtc();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const branchScope = scopedBranchId ? { branchId: scopedBranchId } : {};

        const [totalCheckInsToday, currentlyInside, avgAgg] = await Promise.all([
          tx.attendanceRecord.count({
            where: {
              gymId: tenant.gymId,
              ...branchScope,
              checkInTime: { gte: dayStartUtc, lt: dayEndUtc },
            },
          }),
          tx.attendanceRecord.count({
            where: {
              gymId: tenant.gymId,
              ...branchScope,
              checkOutTime: null,
            },
          }),
          tx.attendanceRecord.aggregate({
            where: {
              gymId: tenant.gymId,
              ...branchScope,
              checkInTime: { gte: dayStartUtc, lt: dayEndUtc },
              durationMinutes: { not: null },
            },
            _avg: { durationMinutes: true },
          }),
        ]);

        return {
          totalCheckInsToday,
          currentlyInside,
          averageDurationMinutes:
            avgAgg._avg.durationMinutes !== null ? Math.round(avgAgg._avg.durationMinutes) : null,
        };
      },
    );
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QueryAttendanceDto,
  ): Promise<PaginatedResult<AttendanceRecordView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const scopedBranchId = resolveScopedBranchId(tenant, query.branchId);
    const search = query.search?.trim();
    const memberCode = query.memberCode?.trim();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const memberFilters: Prisma.MemberWhereInput[] = [];
        if (memberCode) {
          memberFilters.push({ memberCode: { equals: memberCode, mode: 'insensitive' } });
        }
        if (search) {
          memberFilters.push({
            OR: [
              { memberCode: { contains: search, mode: 'insensitive' } },
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
            ],
          });
        }

        const where: Prisma.AttendanceRecordWhereInput = {
          gymId: tenant.gymId,
          ...(scopedBranchId ? { branchId: scopedBranchId } : {}),
          ...(query.memberId ? { memberId: query.memberId } : {}),
          ...(query.method ? { method: query.method } : {}),
          ...(query.openOnly === true ? { checkOutTime: null } : {}),
          ...(memberFilters.length > 0 ? { member: { AND: memberFilters } } : {}),
          ...(query.from || query.to
            ? {
                checkInTime: {
                  ...(query.from ? { gte: new Date(query.from) } : {}),
                  ...(query.to ? { lte: new Date(query.to) } : {}),
                },
              }
            : {}),
        };

        const [items, total] = await Promise.all([
          tx.attendanceRecord.findMany({
            where,
            include: ATTENDANCE_INCLUDE,
            orderBy: { checkInTime: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.attendanceRecord.count({ where }),
        ]);

        return { items: items.map(serializeAttendanceRecord), total, limit, offset };
      },
    );
  }

  async findMine(tenant: AuthenticatedTenantContext): Promise<AttendanceRecordView[]> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const rows = await tx.attendanceRecord.findMany({
          where: {
            gymId: tenant.gymId,
            member: { gymId: tenant.gymId, userId: tenant.userId },
          },
          include: ATTENDANCE_INCLUDE,
          orderBy: { checkInTime: 'desc' },
          take: 100,
        });
        return rows.map(serializeAttendanceRecord);
      },
    );
  }

  async findOne(
    tenant: AuthenticatedTenantContext,
    recordId: string,
  ): Promise<AttendanceRecordView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const record = await tx.attendanceRecord.findUniqueOrThrow({
          where: { id: recordId },
          include: ATTENDANCE_INCLUDE,
        });
        resolveScopedBranchId(tenant, record.branchId);
        return serializeAttendanceRecord(record);
      },
    );
  }

  async updateNotes(
    tenant: AuthenticatedTenantContext,
    recordId: string,
    dto: UpdateAttendanceNotesDto,
  ): Promise<AttendanceRecordView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.attendanceRecord.findUniqueOrThrow({
          where: { id: recordId },
          select: { id: true, branchId: true },
        });
        resolveScopedBranchId(tenant, existing.branchId);

        const normalizedNotes =
          dto.notes === undefined
            ? undefined
            : dto.notes === null || dto.notes.trim() === ''
              ? null
              : dto.notes.trim();

        const updated = await tx.attendanceRecord.update({
          where: { id: recordId },
          data: {
            ...(normalizedNotes !== undefined ? { notes: normalizedNotes } : {}),
          },
          include: ATTENDANCE_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'ATTENDANCE_NOTES_UPDATED',
          resourceType: 'AttendanceRecord',
          resourceId: updated.id,
          details: { notesUpdated: true },
        });

        return serializeAttendanceRecord(updated);
      },
    );
  }
}

