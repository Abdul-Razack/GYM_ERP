import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { assertGymWideRole, PaginatedResult } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CreatePlanDto,
  CreatePlanVersionDto,
  QueryPlansDto,
  UpdatePlanDto,
  UpdatePlanVersionDto,
} from './dto/plan.dto';

export interface PlanVersionView {
  id: string;
  planId: string;
  version: number;
  name: string;
  durationDays: number;
  price: string;
  currency: string;
  maxFreezeDays: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  isActive: boolean;
  createdAt: Date;
}

export interface PlanView {
  id: string;
  gymId: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  versions?: PlanVersionView[];
}

function serializeVersion(v: {
  id: string;
  planId: string;
  version: number;
  name: string;
  durationDays: number;
  price: Prisma.Decimal;
  currency: string;
  maxFreezeDays: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  isActive: boolean;
  createdAt: Date;
}): PlanVersionView {
  return {
    ...v,
    price: v.price.toFixed(2),
  };
}

@Injectable()
export class PlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async createPlan(tenant: AuthenticatedTenantContext, dto: CreatePlanDto): Promise<PlanView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot create gym-wide membership plans.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const created = await tx.membershipPlan.create({
          data: {
            gymId: tenant.gymId,
            code: dto.code.trim(),
            name: dto.name.trim(),
            description: dto.description ?? null,
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PLAN_CREATED',
          resourceType: 'MembershipPlan',
          resourceId: created.id,
          details: { code: created.code },
        });

        return created;
      },
    );
  }

  async findAllPlans(
    tenant: AuthenticatedTenantContext,
    query: QueryPlansDto,
  ): Promise<PaginatedResult<PlanView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const search = query.search?.trim();
        const where: Prisma.MembershipPlanWhereInput = {
          gymId: tenant.gymId,
          ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { code: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
        };

        const [rows, total] = await Promise.all([
          tx.membershipPlan.findMany({
            where,
            include: {
              versions: {
                orderBy: { version: 'desc' },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.membershipPlan.count({ where }),
        ]);

        return {
          items: rows.map((p) => ({
            ...p,
            versions: p.versions.map(serializeVersion),
          })),
          total,
          limit,
          offset,
        };
      },
    );
  }

  async findOnePlan(tenant: AuthenticatedTenantContext, planId: string): Promise<PlanView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const plan = await tx.membershipPlan.findUniqueOrThrow({
          where: { id: planId },
          include: {
            versions: {
              orderBy: { version: 'desc' },
            },
          },
        });

        return {
          ...plan,
          versions: plan.versions.map(serializeVersion),
        };
      },
    );
  }

  async updatePlan(
    tenant: AuthenticatedTenantContext,
    planId: string,
    dto: UpdatePlanDto,
  ): Promise<PlanView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide membership plans.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const updated = await tx.membershipPlan.update({
          where: { id: planId },
          data: {
            ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PLAN_UPDATED',
          resourceType: 'MembershipPlan',
          resourceId: updated.id,
          details: { updatedFields: Object.keys(dto) },
        });

        return updated;
      },
    );
  }

  async removePlan(tenant: AuthenticatedTenantContext, planId: string) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot delete gym-wide membership plans.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const deleted = await tx.membershipPlan.delete({ where: { id: planId } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PLAN_DELETED',
          resourceType: 'MembershipPlan',
          resourceId: deleted.id,
          details: { code: deleted.code },
        });

        return { deleted: true, id: deleted.id };
      },
    );
  }

  async createVersion(
    tenant: AuthenticatedTenantContext,
    planId: string,
    dto: CreatePlanVersionDto,
  ): Promise<PlanVersionView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide membership plan versions.');
    const effectiveFrom = dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date();
    const effectiveTo = dto.effectiveTo ? new Date(dto.effectiveTo) : null;
    if (effectiveTo && effectiveTo <= effectiveFrom) {
      throw new BadRequestException('effectiveTo must be after effectiveFrom.');
    }

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        // Lock parent plan row to serialize concurrent version increments safely
        await tx.$queryRaw`SELECT id FROM public.membership_plans WHERE id = ${planId} FOR UPDATE;`;
        await tx.membershipPlan.findUniqueOrThrow({ where: { id: planId }, select: { id: true } });

        const latest = await tx.membershipPlanVersion.findFirst({
          where: { planId },
          orderBy: { version: 'desc' },
          select: { version: true },
        });
        const nextVersion = (latest?.version ?? 0) + 1;

        const created = await tx.membershipPlanVersion.create({
          data: {
            planId,
            version: nextVersion,
            name: dto.name.trim(),
            durationDays: dto.durationDays,
            price: dto.price,
            currency: dto.currency,
            maxFreezeDays: dto.maxFreezeDays ?? 0,
            effectiveFrom,
            effectiveTo,
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PLAN_VERSION_CREATED',
          resourceType: 'MembershipPlanVersion',
          resourceId: created.id,
          details: { planId, version: created.version, price: created.price.toFixed(2) },
        });

        return serializeVersion(created);
      },
    );
  }

  async findAllVersions(
    tenant: AuthenticatedTenantContext,
    planId: string,
  ): Promise<PlanVersionView[]> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await tx.membershipPlan.findUniqueOrThrow({ where: { id: planId }, select: { id: true } });
        const versions = await tx.membershipPlanVersion.findMany({
          where: { planId },
          orderBy: { version: 'desc' },
        });
        return versions.map(serializeVersion);
      },
    );
  }

  async findOneVersion(
    tenant: AuthenticatedTenantContext,
    planId: string,
    versionId: string,
  ): Promise<PlanVersionView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const version = await tx.membershipPlanVersion.findFirstOrThrow({
          where: { id: versionId, planId },
        });
        return serializeVersion(version);
      },
    );
  }

  async updateVersion(
    tenant: AuthenticatedTenantContext,
    planId: string,
    versionId: string,
    dto: UpdatePlanVersionDto,
  ): Promise<PlanVersionView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide membership plan versions.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.membershipPlanVersion.findFirstOrThrow({
          where: { id: versionId, planId },
        });

        const nextEffectiveTo =
          dto.effectiveTo === undefined
            ? existing.effectiveTo
            : dto.effectiveTo
              ? new Date(dto.effectiveTo)
              : null;

        if (nextEffectiveTo && nextEffectiveTo <= existing.effectiveFrom) {
          throw new BadRequestException('effectiveTo must be after effectiveFrom.');
        }

        const updated = await tx.membershipPlanVersion.update({
          where: { id: versionId },
          data: {
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            ...(dto.effectiveTo !== undefined ? { effectiveTo: nextEffectiveTo } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PLAN_VERSION_UPDATED',
          resourceType: 'MembershipPlanVersion',
          resourceId: updated.id,
          details: { planId, updatedFields: Object.keys(dto) },
        });

        return serializeVersion(updated);
      },
    );
  }

  async removeVersion(tenant: AuthenticatedTenantContext, planId: string, versionId: string) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot delete gym-wide membership plan versions.');
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        await tx.membershipPlanVersion.findFirstOrThrow({
          where: { id: versionId, planId },
          select: { id: true },
        });

        const deleted = await tx.membershipPlanVersion.delete({ where: { id: versionId } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PLAN_VERSION_DELETED',
          resourceType: 'MembershipPlanVersion',
          resourceId: deleted.id,
          details: { planId, version: deleted.version },
        });

        return { deleted: true, id: deleted.id };
      },
    );
  }
}

