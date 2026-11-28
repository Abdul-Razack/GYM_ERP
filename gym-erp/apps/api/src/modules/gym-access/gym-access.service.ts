import { BadRequestException, Injectable } from '@nestjs/common';
import { GymRole, Prisma } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { GrantGymAccessDto, UpdateGymAccessDto } from './dto/gym-access.dto';

const ACCESS_VIEW_INCLUDE = {
  user: {
    select: {
      name: true,
      email: true,
      status: true,
    },
  },
  branches: {
    select: {
      name: true,
    },
  },
} satisfies Prisma.UserGymAccessInclude;

type AccessWithDetails = Prisma.UserGymAccessGetPayload<{
  include: typeof ACCESS_VIEW_INCLUDE;
}>;

function serializeAccess(access: AccessWithDetails) {
  return {
    id: access.id,
    userId: access.userId,
    gymId: access.gymId,
    branchId: access.branchId,
    role: access.role,
    userName: access.user.name,
    userEmail: access.user.email,
    userStatus: access.user.status,
    branchName: access.branches?.name ?? null,
    createdAt: access.createdAt.toISOString(),
    updatedAt: access.updatedAt.toISOString(),
  };
}

@Injectable()
export class GymAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async grant(tenant: AuthenticatedTenantContext, dto: GrantGymAccessDto) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const access = await tx.userGymAccess.create({
          data: {
            userId: dto.userId,
            gymId: tenant.gymId,
            branchId: dto.branchId ?? null,
            role: dto.role,
          },
          include: ACCESS_VIEW_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'GYM_ACCESS_GRANTED',
          resourceType: 'UserGymAccess',
          resourceId: access.id,
          details: { targetUserId: access.userId, branchId: access.branchId, role: access.role },
        });

        return serializeAccess(access);
      },
    );
  }

  async findAll(tenant: AuthenticatedTenantContext) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const rows = await tx.userGymAccess.findMany({
          include: ACCESS_VIEW_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
        return rows.map(serializeAccess);
      },
    );
  }

  async update(tenant: AuthenticatedTenantContext, accessId: string, dto: UpdateGymAccessDto) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.userGymAccess.findUniqueOrThrow({ where: { id: accessId } });
        if (existing.userId === tenant.userId && existing.role === GymRole.OWNER) {
          if (dto.role !== undefined && dto.role !== GymRole.OWNER) {
            throw new BadRequestException('An OWNER cannot downgrade their own OWNER access.');
          }
          if (dto.branchId !== undefined && dto.branchId !== null) {
            throw new BadRequestException(
              'An OWNER cannot restrict their own OWNER access to a branch.',
            );
          }
        }

        const updated = await tx.userGymAccess.update({
          where: { id: accessId },
          data: {
            ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
            ...(dto.role !== undefined ? { role: dto.role } : {}),
          },
          include: ACCESS_VIEW_INCLUDE,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'GYM_ACCESS_UPDATED',
          resourceType: 'UserGymAccess',
          resourceId: updated.id,
          details: { targetUserId: updated.userId, branchId: updated.branchId, role: updated.role },
        });

        return serializeAccess(updated);
      },
    );
  }

  async revoke(tenant: AuthenticatedTenantContext, accessId: string) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.userGymAccess.findUniqueOrThrow({ where: { id: accessId } });
        if (existing.userId === tenant.userId && existing.role === GymRole.OWNER) {
          throw new BadRequestException('An OWNER cannot revoke their own OWNER access.');
        }

        await tx.userGymAccess.delete({ where: { id: accessId } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'GYM_ACCESS_REVOKED',
          resourceType: 'UserGymAccess',
          resourceId: existing.id,
          details: { targetUserId: existing.userId, role: existing.role },
        });

        return { deleted: true, id: existing.id };
      },
    );
  }
}

