import { ConflictException, Injectable } from '@nestjs/common';
import { Branch, GymRole, Prisma, TenantTransactionClient } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { assertGymWideRole, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CreateBranchDto, QueryBranchesDto, UpdateBranchDto } from './dto/branch.dto';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  private async attachCounts(
    tx: Pick<TenantTransactionClient, 'member' | 'userGymAccess'>,
    gymId: string,
    branches: Branch[],
  ) {
    if (branches.length === 0) {
      return [];
    }

    const branchIds = branches.map((b) => b.id);
    const [memberGroups, accessGroups] = await Promise.all([
      tx.member.groupBy({
        by: ['branchId'],
        where: { gymId, branchId: { in: branchIds } },
        _count: { _all: true },
      }),
      tx.userGymAccess.groupBy({
        by: ['branchId', 'role'],
        where: { gymId, branchId: { in: branchIds } },
        _count: { _all: true },
      }),
    ]);

    const memberCountByBranch = new Map<string, number>();
    for (const row of memberGroups) {
      if (row.branchId) {
        memberCountByBranch.set(row.branchId, row._count._all);
      }
    }

    const staffCountByBranch = new Map<string, number>();
    const trainerCountByBranch = new Map<string, number>();
    for (const row of accessGroups) {
      if (!row.branchId) continue;
      staffCountByBranch.set(
        row.branchId,
        (staffCountByBranch.get(row.branchId) ?? 0) + row._count._all,
      );
      if (row.role === GymRole.TRAINER) {
        trainerCountByBranch.set(
          row.branchId,
          (trainerCountByBranch.get(row.branchId) ?? 0) + row._count._all,
        );
      }
    }

    return branches.map((branch) => ({
      ...branch,
      memberCount: memberCountByBranch.get(branch.id) ?? 0,
      staffCount: staffCountByBranch.get(branch.id) ?? 0,
      trainerCount: trainerCountByBranch.get(branch.id) ?? 0,
    }));
  }

  async create(tenant: AuthenticatedTenantContext, dto: CreateBranchDto) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot create branches.');

    const trimmedName = dto.name.trim();
    const trimmedSlug = dto.slug.trim();

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const duplicateName = await tx.branch.findFirst({
          where: {
            gymId: tenant.gymId,
            name: { equals: trimmedName, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (duplicateName) {
          throw new ConflictException('A branch with this name already exists.');
        }

        const branch = await tx.branch.create({
          data: {
            gymId: tenant.gymId,
            name: trimmedName,
            slug: trimmedSlug,
            address: dto.address?.trim() || null,
            phone: dto.phone?.trim() || null,
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'BRANCH_CREATED',
          resourceType: 'Branch',
          resourceId: branch.id,
          details: { slug: branch.slug },
        });

        const [serialized] = await this.attachCounts(tx, tenant.gymId, [branch]);
        return serialized;
      },
    );
  }

  async findAll(tenant: AuthenticatedTenantContext, query: QueryBranchesDto = {}) {
    const search = query.search?.trim();
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.BranchWhereInput = {
          ...(tenant.branchId ? { id: tenant.branchId } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { address: { contains: search, mode: 'insensitive' } },
                  { phone: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
        };

        const branches = await tx.branch.findMany({
          where,
          orderBy: { createdAt: 'asc' },
        });

        return this.attachCounts(tx, tenant.gymId, branches);
      },
    );
  }

  async findOne(tenant: AuthenticatedTenantContext, branchId: string) {
    resolveScopedBranchId(tenant, branchId);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId } });
        const [serialized] = await this.attachCounts(tx, tenant.gymId, [branch]);
        return serialized;
      },
    );
  }

  async update(tenant: AuthenticatedTenantContext, branchId: string, dto: UpdateBranchDto) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot update branches.');
    resolveScopedBranchId(tenant, branchId);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const trimmedName = dto.name !== undefined ? dto.name.trim() : undefined;
        if (trimmedName) {
          const duplicateName = await tx.branch.findFirst({
            where: {
              gymId: tenant.gymId,
              id: { not: branchId },
              name: { equals: trimmedName, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (duplicateName) {
            throw new ConflictException('A branch with this name already exists.');
          }
        }

        const branch = await tx.branch.update({
          where: { id: branchId },
          data: {
            ...(trimmedName !== undefined ? { name: trimmedName } : {}),
            ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'BRANCH_UPDATED',
          resourceType: 'Branch',
          resourceId: branch.id,
          details: { updatedFields: Object.keys(dto) },
        });

        const [serialized] = await this.attachCounts(tx, tenant.gymId, [branch]);
        return serialized;
      },
    );
  }

  async remove(tenant: AuthenticatedTenantContext, branchId: string) {
    assertGymWideRole(tenant, 'Branch-scoped role cannot delete branches.');

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const deleted = await tx.branch.delete({ where: { id: branchId } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'BRANCH_DELETED',
          resourceType: 'Branch',
          resourceId: deleted.id,
          details: { slug: deleted.slug },
        });

        return { deleted: true, id: deleted.id };
      },
    );
  }
}

