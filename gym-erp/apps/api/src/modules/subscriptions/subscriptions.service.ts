import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MemberStatus, Prisma, SubscriptionStatus } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PaginatedResult, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CreateSubscriptionDto,
  CreateSubscriptionFreezeDto,
  QuerySubscriptionsDto,
  UpdateSubscriptionDto,
  UpdateSubscriptionFreezeDto,
} from './dto/subscription.dto';

export interface SubscriptionFreezeView {
  id: string;
  subscriptionId: string;
  startDate: Date;
  endDate: Date;
  reason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SubscriptionView {
  id: string;
  branchId: string | null;
  memberId: string;
  memberCode: string;
  memberFirstName: string;
  memberLastName: string;
  planVersionId: string;
  planId: string;
  planName: string;
  planVersionName: string;
  price: string;
  currency: string;
  maxFreezeDays: number;
  frozenDaysUsed: number;
  startDate: Date;
  endDate: Date;
  status: SubscriptionStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  freezes?: SubscriptionFreezeView[];
}

const MS_PER_DAY = 86_400_000;

const SUBSCRIPTION_INCLUDE = {
  freezes: { orderBy: { startDate: 'asc' as const } },
  member: {
    select: {
      memberCode: true,
      firstName: true,
      lastName: true,
    },
  },
  planVersion: {
    select: {
      id: true,
      planId: true,
      name: true,
      price: true,
      currency: true,
      maxFreezeDays: true,
      plan: {
        select: {
          name: true,
        },
      },
    },
  },
} satisfies Prisma.MemberSubscriptionInclude;

type SubscriptionWithRelations = Prisma.MemberSubscriptionGetPayload<{
  include: typeof SUBSCRIPTION_INCLUDE;
}>;

function parseUtcDateOnly(dateInput: string): Date {
  const datePart = dateInput.slice(0, 10);
  return new Date(`${datePart}T00:00:00.000Z`);
}

function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

function diffUtcDays(startDate: Date, endDate: Date): number {
  return Math.round((endDate.getTime() - startDate.getTime()) / MS_PER_DAY);
}

function serializeSubscription(sub: SubscriptionWithRelations): SubscriptionView {
  const frozenDaysUsed = sub.freezes.reduce(
    (sum, freeze) => sum + Math.max(0, diffUtcDays(freeze.startDate, freeze.endDate)),
    0,
  );
  return {
    id: sub.id,
    branchId: sub.branchId,
    memberId: sub.memberId,
    memberCode: sub.member.memberCode,
    memberFirstName: sub.member.firstName,
    memberLastName: sub.member.lastName,
    planVersionId: sub.planVersionId,
    planId: sub.planVersion.planId,
    planName: sub.planVersion.plan.name,
    planVersionName: sub.planVersion.name,
    price: sub.planVersion.price.toString(),
    currency: sub.planVersion.currency,
    maxFreezeDays: sub.planVersion.maxFreezeDays,
    frozenDaysUsed,
    startDate: sub.startDate,
    endDate: sub.endDate,
    status: sub.status,
    notes: sub.notes,
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
    freezes: sub.freezes,
  };
}

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private async assertNoOverlappingSubscription(
    tx: Prisma.TransactionClient,
    params: {
      memberId: string;
      startDate: Date;
      endDate: Date;
      excludeSubscriptionId?: string;
    },
  ): Promise<void> {
    const overlapping = await tx.memberSubscription.findFirst({
      where: {
        memberId: params.memberId,
        ...(params.excludeSubscriptionId ? { id: { not: params.excludeSubscriptionId } } : {}),
        status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PENDING] },
        startDate: { lt: params.endDate },
        endDate: { gt: params.startDate },
      },
      select: { id: true },
    });
    if (overlapping) {
      throw new ConflictException(
        'Member already has an overlapping active or pending subscription for these dates.',
      );
    }
  }

  async create(
    tenant: AuthenticatedTenantContext,
    dto: CreateSubscriptionDto,
  ): Promise<SubscriptionView> {
    const scopedBranchId = resolveScopedBranchId(tenant, dto.branchId);
    const startDate = dto.startDate ? new Date(dto.startDate) : new Date();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const [member, planVersion] = await Promise.all([
          tx.member.findUnique({
            where: { id: dto.memberId },
            select: { id: true, status: true, branchId: true },
          }),
          tx.membershipPlanVersion.findUnique({
            where: { id: dto.planVersionId },
            include: { plan: { select: { id: true, isActive: true } } },
          }),
        ]);

        if (!member) {
          throw new NotFoundException('Member not found in active gym.');
        }
        if (member.status !== MemberStatus.ACTIVE) {
          throw new UnprocessableEntityException('Cannot create subscription for an inactive or suspended member.');
        }
        resolveScopedBranchId(tenant, member.branchId);

        const branchId =
          dto.branchId === undefined && scopedBranchId === null ? member.branchId : scopedBranchId;

        if (branchId && member.branchId && branchId !== member.branchId) {
          throw new UnprocessableEntityException(
            "Subscription branch must match the member's assigned branch.",
          );
        }
        if (branchId) {
          const branch = await tx.branch.findUnique({
            where: { id: branchId },
            select: { id: true },
          });
          if (!branch) {
            throw new UnprocessableEntityException('Branch not found in active gym.');
          }
        }

        if (!planVersion) {
          throw new NotFoundException('Membership plan version not found in active gym.');
        }
        if (!planVersion.isActive || !planVersion.plan.isActive) {
          throw new UnprocessableEntityException('Cannot subscribe to an inactive membership plan or version.');
        }
        if (planVersion.effectiveTo && startDate > planVersion.effectiveTo) {
          throw new UnprocessableEntityException('Membership plan version has expired past its effectiveTo date.');
        }

        const endDate = dto.endDate
          ? new Date(dto.endDate)
          : new Date(startDate.getTime() + planVersion.durationDays * MS_PER_DAY);
        if (endDate <= startDate) {
          throw new UnprocessableEntityException('Subscription endDate must be after startDate.');
        }

        const targetStatus = dto.status ?? SubscriptionStatus.ACTIVE;
        if (
          targetStatus === SubscriptionStatus.ACTIVE ||
          targetStatus === SubscriptionStatus.PENDING
        ) {
          await this.assertNoOverlappingSubscription(tx, {
            memberId: member.id,
            startDate,
            endDate,
          });
        }

        const created = await tx.memberSubscription.create({
          data: {
            memberId: member.id,
            planVersionId: planVersion.id,
            branchId,
            startDate,
            endDate,
            status: targetStatus,
            notes: dto.notes ?? null,
          },
          include: SUBSCRIPTION_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'SUBSCRIPTION_CREATED',
          resourceType: 'MemberSubscription',
          resourceId: created.id,
          details: {
            memberId: created.memberId,
            planVersionId: created.planVersionId,
            branchId: created.branchId,
          },
        });

        return serializeSubscription(created);
      },
    );
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QuerySubscriptionsDto,
  ): Promise<PaginatedResult<SubscriptionView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const scopedBranchId = resolveScopedBranchId(tenant, query.branchId);
    const search = query.search?.trim();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.MemberSubscriptionWhereInput = {
          ...(scopedBranchId ? { branchId: scopedBranchId } : {}),
          ...(query.memberId ? { memberId: query.memberId } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(query.planId ? { planVersion: { planId: query.planId } } : {}),
          ...(search
            ? {
                member: {
                  OR: [
                    { firstName: { contains: search, mode: 'insensitive' } },
                    { lastName: { contains: search, mode: 'insensitive' } },
                    { memberCode: { contains: search, mode: 'insensitive' } },
                    { phone: { contains: search, mode: 'insensitive' } },
                    { email: { contains: search, mode: 'insensitive' } },
                  ],
                },
              }
            : {}),
        };

        const [items, total] = await Promise.all([
          tx.memberSubscription.findMany({
            where,
            include: SUBSCRIPTION_INCLUDE,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.memberSubscription.count({ where }),
        ]);

        return { items: items.map(serializeSubscription), total, limit, offset };
      },
    );
  }

  async findMine(tenant: AuthenticatedTenantContext): Promise<SubscriptionView[]> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const items = await tx.memberSubscription.findMany({
          where: { member: { gymId: tenant.gymId, userId: tenant.userId } },
          include: SUBSCRIPTION_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
        return items.map(serializeSubscription);
      },
    );
  }

  async findOne(
    tenant: AuthenticatedTenantContext,
    subscriptionId: string,
  ): Promise<SubscriptionView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const sub = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscriptionId },
          include: SUBSCRIPTION_INCLUDE,
        });
        resolveScopedBranchId(tenant, sub.branchId);
        return serializeSubscription(sub);
      },
    );
  }

  async update(
    tenant: AuthenticatedTenantContext,
    subscriptionId: string,
    dto: UpdateSubscriptionDto,
  ): Promise<SubscriptionView> {
    if (dto.branchId !== undefined) {
      resolveScopedBranchId(tenant, dto.branchId);
    }

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscriptionId },
          select: {
            id: true,
            branchId: true,
            memberId: true,
            startDate: true,
            endDate: true,
            status: true,
            member: { select: { branchId: true } },
          },
        });
        resolveScopedBranchId(tenant, existing.branchId);

        if (dto.branchId !== undefined && dto.branchId && existing.member.branchId && dto.branchId !== existing.member.branchId) {
          throw new UnprocessableEntityException(
            "Subscription branch must match the member's assigned branch.",
          );
        }

        const nextStartDate = dto.startDate !== undefined ? new Date(dto.startDate) : existing.startDate;
        const nextEndDate = dto.endDate !== undefined ? new Date(dto.endDate) : existing.endDate;
        if (nextEndDate <= nextStartDate) {
          throw new UnprocessableEntityException('Subscription endDate must be after startDate.');
        }

        const nextStatus = dto.status ?? existing.status;
        if (
          (nextStatus === SubscriptionStatus.ACTIVE || nextStatus === SubscriptionStatus.PENDING) &&
          (dto.startDate !== undefined || dto.endDate !== undefined || dto.status !== undefined)
        ) {
          await this.assertNoOverlappingSubscription(tx, {
            memberId: existing.memberId,
            startDate: nextStartDate,
            endDate: nextEndDate,
            excludeSubscriptionId: existing.id,
          });
        }

        const updated = await tx.memberSubscription.update({
          where: { id: subscriptionId },
          data: {
            ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
            ...(dto.startDate !== undefined ? { startDate: nextStartDate } : {}),
            ...(dto.endDate !== undefined ? { endDate: nextEndDate } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          },
          include: SUBSCRIPTION_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'SUBSCRIPTION_UPDATED',
          resourceType: 'MemberSubscription',
          resourceId: updated.id,
          details: { updatedFields: Object.keys(dto) },
        });

        return serializeSubscription(updated);
      },
    );
  }

  async addFreeze(
    tenant: AuthenticatedTenantContext,
    subscriptionId: string,
    dto: CreateSubscriptionFreezeDto,
  ): Promise<SubscriptionFreezeView> {
    const startDate = parseUtcDateOnly(dto.startDate);
    const endDate = parseUtcDateOnly(dto.endDate);
    if (endDate <= startDate) {
      throw new UnprocessableEntityException('Freeze endDate must be after startDate.');
    }
    const freezeDays = diffUtcDays(startDate, endDate);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const sub = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscriptionId },
          select: { id: true, branchId: true, status: true, endDate: true },
        });
        resolveScopedBranchId(tenant, sub.branchId);

        if (
          sub.status === SubscriptionStatus.CANCELLED ||
          sub.status === SubscriptionStatus.EXPIRED
        ) {
          throw new UnprocessableEntityException(
            'Cannot freeze an expired or cancelled subscription.',
          );
        }

        const freeze = await tx.subscriptionFreeze.create({
          data: {
            subscriptionId: sub.id,
            startDate,
            endDate,
            reason: dto.reason ?? null,
          },
        });

        const nextEndDate = addUtcDays(sub.endDate, freezeDays);
        await tx.memberSubscription.update({
          where: { id: sub.id },
          data: { endDate: nextEndDate },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'SUBSCRIPTION_FREEZE_CREATED',
          resourceType: 'SubscriptionFreeze',
          resourceId: freeze.id,
          details: {
            subscriptionId: sub.id,
            startDate: dto.startDate,
            endDate: dto.endDate,
            freezeDays,
            newEndDate: nextEndDate.toISOString(),
          },
        });

        return freeze;
      },
    );
  }

  async listFreezes(
    tenant: AuthenticatedTenantContext,
    subscriptionId: string,
  ): Promise<SubscriptionFreezeView[]> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const sub = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscriptionId },
          select: { id: true, branchId: true },
        });
        resolveScopedBranchId(tenant, sub.branchId);

        return tx.subscriptionFreeze.findMany({
          where: { subscriptionId: sub.id },
          orderBy: { startDate: 'asc' },
        });
      },
    );
  }

  async updateFreeze(
    tenant: AuthenticatedTenantContext,
    subscriptionId: string,
    freezeId: string,
    dto: UpdateSubscriptionFreezeDto,
  ): Promise<SubscriptionFreezeView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const sub = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscriptionId },
          select: { id: true, branchId: true, status: true, startDate: true, endDate: true },
        });
        resolveScopedBranchId(tenant, sub.branchId);

        if (
          sub.status === SubscriptionStatus.CANCELLED ||
          sub.status === SubscriptionStatus.EXPIRED
        ) {
          throw new UnprocessableEntityException(
            'Cannot edit freezes on an expired or cancelled subscription.',
          );
        }

        const existing = await tx.subscriptionFreeze.findFirstOrThrow({
          where: { id: freezeId, subscriptionId: sub.id },
        });

        const nextStartDate =
          dto.startDate !== undefined ? parseUtcDateOnly(dto.startDate) : existing.startDate;
        const nextEndDate =
          dto.endDate !== undefined ? parseUtcDateOnly(dto.endDate) : existing.endDate;
        if (nextEndDate <= nextStartDate) {
          throw new UnprocessableEntityException('Freeze endDate must be after startDate.');
        }

        const oldDays = diffUtcDays(existing.startDate, existing.endDate);
        const newDays = diffUtcDays(nextStartDate, nextEndDate);
        const deltaDays = newDays - oldDays;
        const candidateSubEnd = addUtcDays(sub.endDate, deltaDays);
        const nextSubEnd =
          candidateSubEnd <= sub.startDate ? addUtcDays(sub.startDate, 1) : candidateSubEnd;

        const extendedBeforeFreeze = deltaDays > 0 && nextEndDate > sub.endDate && nextEndDate <= nextSubEnd;
        if (extendedBeforeFreeze) {
          await tx.memberSubscription.update({
            where: { id: sub.id },
            data: { endDate: nextSubEnd },
          });
        }

        const updatedFreeze = await tx.subscriptionFreeze.update({
          where: { id: existing.id },
          data: {
            ...(dto.startDate !== undefined ? { startDate: nextStartDate } : {}),
            ...(dto.endDate !== undefined ? { endDate: nextEndDate } : {}),
            ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
          },
        });

        if (!extendedBeforeFreeze && deltaDays !== 0) {
          await tx.memberSubscription.update({
            where: { id: sub.id },
            data: { endDate: nextSubEnd },
          });
        }

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'SUBSCRIPTION_FREEZE_UPDATED',
          resourceType: 'SubscriptionFreeze',
          resourceId: updatedFreeze.id,
          details: {
            subscriptionId: sub.id,
            deltaDays,
            newEndDate: nextSubEnd.toISOString(),
          },
        });

        return updatedFreeze;
      },
    );
  }

  async removeFreeze(
    tenant: AuthenticatedTenantContext,
    subscriptionId: string,
    freezeId: string,
  ) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const sub = await tx.memberSubscription.findUniqueOrThrow({
          where: { id: subscriptionId },
          select: { id: true, branchId: true, startDate: true, endDate: true },
        });
        resolveScopedBranchId(tenant, sub.branchId);

        const freeze = await tx.subscriptionFreeze.findFirstOrThrow({
          where: { id: freezeId, subscriptionId: sub.id },
          select: { id: true, startDate: true, endDate: true },
        });

        const removedDays = Math.max(0, diffUtcDays(freeze.startDate, freeze.endDate));
        const candidateSubEnd = addUtcDays(sub.endDate, -removedDays);
        const nextSubEnd =
          candidateSubEnd <= sub.startDate ? addUtcDays(sub.startDate, 1) : candidateSubEnd;

        await tx.subscriptionFreeze.delete({ where: { id: freeze.id } });
        if (removedDays > 0) {
          await tx.memberSubscription.update({
            where: { id: sub.id },
            data: { endDate: nextSubEnd },
          });
        }

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'SUBSCRIPTION_FREEZE_DELETED',
          resourceType: 'SubscriptionFreeze',
          resourceId: freeze.id,
          details: {
            subscriptionId: sub.id,
            removedDays,
            newEndDate: nextSubEnd.toISOString(),
          },
        });

        return { deleted: true, id: freeze.id };
      },
    );
  }
}

