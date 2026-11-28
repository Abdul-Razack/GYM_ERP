import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { PlatformRole, Prisma, UserStatus } from '@gym-erp/database';
import { AuthenticatedTenantContext, AuthenticatedUser } from '../../auth/auth-provider.interface';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CreateOrgUserDto,
  CreatePlatformUserDto,
  QueryPlatformUsersDto,
  QueryUsersDto,
  UpdateUserProfileDto,
  UpdateUserStatusDto,
} from './dto/user.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async createInOrg(tenant: AuthenticatedTenantContext, dto: CreateOrgUserDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const trimmedName = dto.name.trim();

    return this.prisma.admin.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, organizationId: true },
      });
      if (existing) {
        if (existing.organizationId === tenant.organizationId) {
          throw new ConflictException(
            'A staff account with this email already exists in your organization.',
          );
        }
        throw new ConflictException('This email already belongs to another organization.');
      }

      const created = await tx.user.create({
        data: {
          organizationId: tenant.organizationId,
          email: normalizedEmail,
          name: trimmedName,
          avatarUrl: dto.avatarUrl ?? null,
          platformRole: PlatformRole.USER,
        },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: tenant.organizationId,
        gymId: tenant.gymId,
        userId: tenant.userId,
        action: 'USER_CREATED',
        resourceType: 'User',
        resourceId: created.id,
        details: { createdUserId: created.id },
      });

      return created;
    });
  }

  async createForSuperAdmin(actor: AuthenticatedUser, dto: CreatePlatformUserDto) {
    return this.prisma.admin.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          organizationId: dto.organizationId ?? null,
          email: dto.email.toLowerCase(),
          name: dto.name,
          avatarUrl: dto.avatarUrl ?? null,
          platformRole: dto.platformRole ?? PlatformRole.USER,
        },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: created.organizationId,
        userId: actor.id,
        action: 'PLATFORM_USER_CREATED',
        resourceType: 'User',
        resourceId: created.id,
        details: { platformRole: created.platformRole },
      });

      return created;
    });
  }

  async findAllForSuperAdmin(query: QueryPlatformUsersDto = {}) {
    const search = query.search?.trim();
    const where: Prisma.UserWhereInput = {
      platformRole: { not: PlatformRole.SUPER_ADMIN },
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.admin.user.findMany({
      where,
      orderBy: { name: 'asc' },
      take: 100,
    });
  }

  async findAllInOrg(tenant: AuthenticatedTenantContext, query: QueryUsersDto = {}) {
    const search = query.search?.trim();
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.UserWhereInput = {
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: 'insensitive' } },
                  { email: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {}),
          ...(query.role
            ? {
                gymAccesses: {
                  some: {
                    gymId: tenant.gymId,
                    role: query.role,
                  },
                },
              }
            : {}),
        };

        return tx.user.findMany({
          where,
          orderBy: { createdAt: 'desc' },
        });
      },
    );
  }

  async updateOwnProfile(user: AuthenticatedUser, dto: UpdateUserProfileDto) {
    const data = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
    };

    if (!user.organizationId) {
      if (user.platformRole !== PlatformRole.SUPER_ADMIN) {
        throw new ForbiddenException('Non-superadmin user must belong to an organization.');
      }
      return this.prisma.admin.user.update({
        where: { id: user.id },
        data,
      });
    }

    return this.prisma.runInTenant({ orgId: user.organizationId }, async (tx) => {
      return tx.user.update({
        where: { id: user.id },
        data,
      });
    });
  }

  async updateOrgUserProfile(
    tenant: AuthenticatedTenantContext,
    userId: string,
    dto: UpdateUserProfileDto,
  ) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const updated = await tx.user.update({
          where: { id: userId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'USER_PROFILE_UPDATED',
          resourceType: 'User',
          resourceId: updated.id,
          details: { updatedFields: Object.keys(dto) },
        });

        return updated;
      },
    );
  }

  async updateStatusForSuperAdmin(
    actor: AuthenticatedUser,
    userId: string,
    dto: UpdateUserStatusDto,
  ) {
    return this.prisma.admin.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          status: dto.status,
          disabledAt: dto.status === UserStatus.INACTIVE ? new Date() : null,
        },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: updated.organizationId,
        userId: actor.id,
        action: 'USER_STATUS_UPDATED',
        resourceType: 'User',
        resourceId: updated.id,
        details: { status: updated.status },
      });

      return updated;
    });
  }
}

