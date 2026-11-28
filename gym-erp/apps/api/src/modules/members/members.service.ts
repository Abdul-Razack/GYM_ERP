import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Gender,
  MemberStatus,
  Prisma,
  SubscriptionStatus,
  TenantTransactionClient,
} from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PaginatedResult, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CreateMemberDto, QueryMembersDto, UpdateMemberDto } from './dto/member.dto';

function normalizeOptionalText(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalEmail(value: string | null | undefined): string | null | undefined {
  const normalized = normalizeOptionalText(value);
  return typeof normalized === 'string' ? normalized.toLowerCase() : normalized;
}

export interface MemberRecordView {
  id: string;
  gymId: string;
  branchId: string | null;
  userId: string | null;
  memberCode: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  dateOfBirth: Date | null;
  gender: Gender | null;
  address: string | null;
  photoUrl: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  status: MemberStatus;
  activePlanName: string | null;
  activeEndDate: Date | null;
  activeSubscriptionStatus: SubscriptionStatus | null;
  isSubscriptionFrozen: boolean;
  openCheckInTime: Date | null;
  openCheckInBranchId: string | null;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SUBSCRIPTION_PRIORITY: Record<SubscriptionStatus, number> = {
  ACTIVE: 0,
  PAUSED: 1,
  PENDING: 2,
  EXPIRED: 3,
  CANCELLED: 4,
};

const ACTIVE_SUBSCRIPTION_INCLUDE = {
  subscriptions: {
    where: { status: { not: SubscriptionStatus.CANCELLED } },
    orderBy: { endDate: 'desc' as const },
    take: 5,
    include: {
      planVersion: {
        include: {
          plan: { select: { name: true } },
        },
      },
      freezes: {
        orderBy: { startDate: 'desc' as const },
        select: { startDate: true, endDate: true },
      },
    },
  },
  attendanceRecords: {
    where: { checkOutTime: null },
    orderBy: { checkInTime: 'desc' as const },
    take: 1,
    select: { checkInTime: true, branchId: true },
  },
};

type MemberWithActiveSubscription = Prisma.MemberGetPayload<{
  include: typeof ACTIVE_SUBSCRIPTION_INCLUDE;
}>;

function getTodayUtcDate(): Date {
  const istYmd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return new Date(`${istYmd}T00:00:00.000Z`);
}

function serializeMember(record: MemberWithActiveSubscription): MemberRecordView {
  const { subscriptions, attendanceRecords, ...member } = record;
  const sortedSubs = [...subscriptions].sort(
    (a, b) =>
      SUBSCRIPTION_PRIORITY[a.status] - SUBSCRIPTION_PRIORITY[b.status] ||
      b.endDate.getTime() - a.endDate.getTime(),
  );
  const primarySub = sortedSubs[0] ?? null;
  const todayUtc = getTodayUtcDate();
  const hasActiveFreezeWindow =
    primarySub?.freezes.some(
      (freeze) => freeze.startDate <= todayUtc && freeze.endDate > todayUtc,
    ) ?? false;
  const openCheckIn = attendanceRecords[0] ?? null;

  return {
    ...member,
    activePlanName: primarySub ? primarySub.planVersion.plan.name : null,
    activeEndDate: primarySub ? primarySub.endDate : null,
    activeSubscriptionStatus: primarySub ? primarySub.status : null,
    isSubscriptionFrozen:
      Boolean(primarySub) &&
      (primarySub.status === SubscriptionStatus.PAUSED || hasActiveFreezeWindow),
    openCheckInTime: openCheckIn ? openCheckIn.checkInTime : null,
    openCheckInBranchId: openCheckIn ? openCheckIn.branchId : null,
  };
}

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private async assertUniqueMemberFields(
    tx: TenantTransactionClient,
    gymId: string,
    fields: {
      memberCode?: string;
      email?: string | null;
      phone?: string | null;
    },
    excludeMemberId?: string,
  ): Promise<void> {
    const excludeClause = excludeMemberId ? { id: { not: excludeMemberId } } : {};

    if (fields.memberCode) {
      const existingCode = await tx.member.findFirst({
        where: { gymId, memberCode: fields.memberCode, ...excludeClause },
        select: { id: true },
      });
      if (existingCode) {
        throw new ConflictException({
          message: 'A member with this member code already exists.',
          field: 'memberCode',
        });
      }
    }

    if (fields.email) {
      const existingEmail = await tx.member.findFirst({
        where: {
          gymId,
          email: { equals: fields.email, mode: 'insensitive' },
          ...excludeClause,
        },
        select: { id: true },
      });
      if (existingEmail) {
        throw new ConflictException({
          message: 'A member with this email already exists.',
          field: 'email',
        });
      }
    }

    if (fields.phone) {
      const existingPhone = await tx.member.findFirst({
        where: { gymId, phone: fields.phone, ...excludeClause },
        select: { id: true },
      });
      if (existingPhone) {
        throw new ConflictException({
          message: 'A member with this phone number already exists.',
          field: 'phone',
        });
      }
    }
  }

  async create(tenant: AuthenticatedTenantContext, dto: CreateMemberDto): Promise<MemberRecordView> {
    const branchId = resolveScopedBranchId(tenant, dto.branchId);
    const memberCode = dto.memberCode.trim();
    const email = normalizeOptionalEmail(dto.email) ?? null;
    const phone = normalizeOptionalText(dto.phone) ?? null;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await this.assertUniqueMemberFields(tx, tenant.gymId, { memberCode, email, phone });

        const created = await tx.member.create({
          data: {
            gymId: tenant.gymId,
            branchId,
            userId: normalizeOptionalText(dto.userId) ?? null,
            memberCode,
            firstName: dto.firstName.trim(),
            lastName: dto.lastName.trim(),
            email,
            phone,
            dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
            gender: dto.gender ?? null,
            address: normalizeOptionalText(dto.address) ?? null,
            photoUrl: normalizeOptionalText(dto.photoUrl) ?? null,
            emergencyContactName: normalizeOptionalText(dto.emergencyContactName) ?? null,
            emergencyContactPhone: normalizeOptionalText(dto.emergencyContactPhone) ?? null,
            ...(dto.joinedAt ? { joinedAt: new Date(dto.joinedAt) } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_CREATED',
          resourceType: 'Member',
          resourceId: created.id,
          details: { memberCode: created.memberCode, branchId: created.branchId },
        });

        return {
          ...created,
          activePlanName: null,
          activeEndDate: null,
          activeSubscriptionStatus: null,
          isSubscriptionFrozen: false,
          openCheckInTime: null,
          openCheckInBranchId: null,
        };
      },
    );
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QueryMembersDto,
  ): Promise<PaginatedResult<MemberRecordView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const scopedBranchId = resolveScopedBranchId(tenant, query.branchId);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const search = query.search?.trim();
        const where: Prisma.MemberWhereInput = {
          gymId: tenant.gymId,
          ...(scopedBranchId ? { branchId: scopedBranchId } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(search
            ? {
                OR: [
                  { memberCode: { contains: search, mode: 'insensitive' } },
                  { firstName: { contains: search, mode: 'insensitive' } },
                  { lastName: { contains: search, mode: 'insensitive' } },
                  { email: { contains: search, mode: 'insensitive' } },
                  { phone: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
        };

        const [rows, total] = await Promise.all([
          tx.member.findMany({
            where,
            include: ACTIVE_SUBSCRIPTION_INCLUDE,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.member.count({ where }),
        ]);

        return { items: rows.map(serializeMember), total, limit, offset };
      },
    );
  }

  async findMe(tenant: AuthenticatedTenantContext): Promise<MemberRecordView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const member = await tx.member.findFirst({
          where: { gymId: tenant.gymId, userId: tenant.userId },
          include: ACTIVE_SUBSCRIPTION_INCLUDE,
        });
        if (!member) {
          throw new NotFoundException('No member profile is linked to your account in this gym.');
        }
        return serializeMember(member);
      },
    );
  }

  async findOne(tenant: AuthenticatedTenantContext, memberId: string): Promise<MemberRecordView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const member = await tx.member.findUniqueOrThrow({
          where: { id: memberId },
          include: ACTIVE_SUBSCRIPTION_INCLUDE,
        });
        resolveScopedBranchId(tenant, member.branchId);
        return serializeMember(member);
      },
    );
  }

  async update(
    tenant: AuthenticatedTenantContext,
    memberId: string,
    dto: UpdateMemberDto,
  ): Promise<MemberRecordView> {
    if (dto.branchId !== undefined) {
      resolveScopedBranchId(tenant, dto.branchId);
    }

    const email = normalizeOptionalEmail(dto.email);
    const phone = normalizeOptionalText(dto.phone);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.member.findUniqueOrThrow({
          where: { id: memberId },
          select: { id: true, branchId: true },
        });
        resolveScopedBranchId(tenant, existing.branchId);

        await this.assertUniqueMemberFields(
          tx,
          tenant.gymId,
          {
            ...(email !== undefined ? { email } : {}),
            ...(phone !== undefined ? { phone } : {}),
          },
          memberId,
        );

        const updated = await tx.member.update({
          where: { id: memberId },
          data: {
            ...(dto.branchId !== undefined ? { branchId: normalizeOptionalText(dto.branchId) } : {}),
            ...(dto.userId !== undefined ? { userId: normalizeOptionalText(dto.userId) } : {}),
            ...(dto.firstName !== undefined ? { firstName: dto.firstName.trim() } : {}),
            ...(dto.lastName !== undefined ? { lastName: dto.lastName.trim() } : {}),
            ...(email !== undefined ? { email } : {}),
            ...(phone !== undefined ? { phone } : {}),
            ...(dto.dateOfBirth !== undefined
              ? { dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null }
              : {}),
            ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
            ...(dto.address !== undefined ? { address: normalizeOptionalText(dto.address) } : {}),
            ...(dto.photoUrl !== undefined ? { photoUrl: normalizeOptionalText(dto.photoUrl) } : {}),
            ...(dto.emergencyContactName !== undefined
              ? { emergencyContactName: normalizeOptionalText(dto.emergencyContactName) }
              : {}),
            ...(dto.emergencyContactPhone !== undefined
              ? { emergencyContactPhone: normalizeOptionalText(dto.emergencyContactPhone) }
              : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
          },
          include: ACTIVE_SUBSCRIPTION_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_UPDATED',
          resourceType: 'Member',
          resourceId: updated.id,
          details: { updatedFields: Object.keys(dto) },
        });

        return serializeMember(updated);
      },
    );
  }

  async remove(tenant: AuthenticatedTenantContext, memberId: string) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const deleted = await tx.member.delete({ where: { id: memberId } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'MEMBER_DELETED',
          resourceType: 'Member',
          resourceId: deleted.id,
          details: { memberCode: deleted.memberCode },
        });

        return { deleted: true, id: deleted.id };
      },
    );
  }
}
