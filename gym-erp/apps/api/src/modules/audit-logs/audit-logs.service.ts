import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, TenantTransactionClient } from '@gym-erp/database';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { assertGymWideRole } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { QueryAuditLogsDto, QueryPlatformAuditLogsDto } from './dto/query-audit-logs.dto';

export interface WriteAuditLogInput {
  organizationId: string | null;
  gymId?: string | null;
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditLogItem {
  id: string;
  organizationId: string | null;
  gymId: string | null;
  userId: string | null;
  userName: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  details: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AuditLogListResponse {
  items: AuditLogItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface PlatformAuditLogItem extends AuditLogItem {
  gymName: string | null;
  organizationName: string | null;
  userEmail: string | null;
}

export interface PlatformAuditLogListResponse {
  items: PlatformAuditLogItem[];
  total: number;
  limit: number;
  offset: number;
}

@Injectable()
export class AuditLogsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Appends an immutable audit entry inside an active Prisma/withTenant transaction. */
  async logInTx(
    tx: Pick<TenantTransactionClient, 'auditLog'>,
    input: WriteAuditLogInput,
  ) {
    return tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        gymId: input.gymId ?? null,
        userId: input.userId ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        details: (input.details ?? undefined) as Prisma.InputJsonValue | undefined,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  }

  /** Lists immutable audit logs scoped to the caller's verified gymId (as gym_app_user). */
  async listForGym(
    tenant: AuthenticatedTenantContext,
    query: QueryAuditLogsDto,
  ): Promise<AuditLogListResponse> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot inspect gym-wide audit logs.');
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const fromDate = query.from ? new Date(query.from) : undefined;
    const toDate = query.to ? new Date(query.to) : undefined;
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('from date must not be after to date.');
    }

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.AuditLogWhereInput = {
          gymId: tenant.gymId,
          ...(query.action ? { action: query.action } : {}),
          ...(query.resourceType ? { resourceType: query.resourceType } : {}),
          ...(query.userId ? { userId: query.userId } : {}),
          ...(fromDate || toDate
            ? {
                createdAt: {
                  ...(fromDate ? { gte: fromDate } : {}),
                  ...(toDate ? { lte: toDate } : {}),
                },
              }
            : {}),
        };

        const [rows, total] = await Promise.all([
          tx.auditLog.findMany({
            where,
            include: {
              user: {
                select: {
                  name: true,
                },
              },
            },
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.auditLog.count({ where }),
        ]);

        const items: AuditLogItem[] = rows.map(({ user, ...row }) => ({
          ...row,
          userName: user?.name ?? null,
        }));

        return { items, total, limit, offset };
      },
    );
  }

  /** Lists immutable audit logs across all gyms/organizations (SUPER_ADMIN only). */
  async listForSuperAdmin(
    query: QueryPlatformAuditLogsDto,
  ): Promise<PlatformAuditLogListResponse> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const fromDate = query.from ? new Date(query.from) : undefined;
    const toDate = query.to ? new Date(query.to) : undefined;
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('from date must not be after to date.');
    }

    const where: Prisma.AuditLogWhereInput = {
      ...(query.gymId ? { gymId: query.gymId } : {}),
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.resourceType ? { resourceType: query.resourceType } : {}),
      ...(query.userId ? { userId: query.userId } : {}),
      ...(fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.admin.auditLog.findMany({
        where,
        include: {
          gyms: { select: { name: true } },
          organization: { select: { name: true } },
          user: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.admin.auditLog.count({ where }),
    ]);

    const items: PlatformAuditLogItem[] = rows.map(({ gyms, organization, user, ...row }) => ({
      ...row,
      gymName: gyms?.name ?? null,
      organizationName: organization?.name ?? null,
      userName: user?.name ?? null,
      userEmail: user?.email ?? null,
    }));

    return { items, total, limit, offset };
  }
}
