import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { GymRole, GymStatus, Prisma } from '@gym-erp/database';
import { AuthenticatedTenantContext, AuthenticatedUser } from '../../auth/auth-provider.interface';
import { assertGymWideRole, PaginatedResult } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CreateGymDto,
  QueryAdminGymsDto,
  UpdateGymProfileDto,
  UpdateGymStatusDto,
} from './dto/gym.dto';

export interface GymView {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  status: GymStatus;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstEnabled: boolean;
  gstin: string | null;
  gstStateCode: string | null;
  defaultGstRate: string;
  defaultSacCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminGymView {
  id: string;
  organizationId: string;
  organizationName: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  status: GymStatus;
  phone: string | null;
  email: string | null;
  address: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  branchCount: number;
  memberCount: number;
  lastActivityAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function serializeGym(gym: {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  status: GymStatus;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstEnabled: boolean;
  gstin: string | null;
  gstStateCode: string | null;
  defaultGstRate: Prisma.Decimal;
  defaultSacCode: string | null;
  createdAt: Date;
  updatedAt: Date;
}): GymView {
  return {
    ...gym,
    defaultGstRate: gym.defaultGstRate.toFixed(2),
  };
}

@Injectable()
export class GymsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async listAccessible(user: AuthenticatedUser) {
    return this.prisma.getUserAccessibleGyms(user.id);
  }

  async findAllForSuperAdmin(
    query: QueryAdminGymsDto = {},
  ): Promise<PaginatedResult<AdminGymView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const search = query.search?.trim();

    const where: Prisma.GymWhereInput = {
      ...(query.organizationId ? { organizationId: query.organizationId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
              { organization: { name: { contains: search, mode: 'insensitive' } } },
              {
                userAccesses: {
                  some: {
                    role: GymRole.OWNER,
                    user: {
                      OR: [
                        { email: { contains: search, mode: 'insensitive' } },
                        { name: { contains: search, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.admin.gym.findMany({
        where,
        include: {
          organization: { select: { name: true } },
          userAccesses: {
            where: { role: GymRole.OWNER },
            orderBy: { createdAt: 'asc' },
            take: 1,
            select: {
              user: { select: { name: true, email: true } },
            },
          },
          _count: {
            select: { branches: true, members: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.admin.gym.count({ where }),
    ]);

    const gymIds = rows.map((row) => row.id);
    const lastActivityByGym = new Map<string, Date>();

    if (gymIds.length > 0) {
      const [auditMaxRows, attendanceMaxRows] = await Promise.all([
        this.prisma.admin.auditLog.groupBy({
          by: ['gymId'],
          where: { gymId: { in: gymIds } },
          _max: { createdAt: true },
        }),
        this.prisma.admin.attendanceRecord.groupBy({
          by: ['gymId'],
          where: { gymId: { in: gymIds } },
          _max: { checkInTime: true },
        }),
      ]);

      for (const row of auditMaxRows) {
        if (row.gymId && row._max.createdAt) {
          lastActivityByGym.set(row.gymId, row._max.createdAt);
        }
      }
      for (const row of attendanceMaxRows) {
        if (row.gymId && row._max.checkInTime) {
          const prev = lastActivityByGym.get(row.gymId);
          if (!prev || row._max.checkInTime > prev) {
            lastActivityByGym.set(row.gymId, row._max.checkInTime);
          }
        }
      }
    }

    const items: AdminGymView[] = rows.map((row) => {
      const owner = row.userAccesses[0]?.user ?? null;
      return {
        id: row.id,
        organizationId: row.organizationId,
        organizationName: row.organization.name,
        name: row.name,
        slug: row.slug,
        description: row.description,
        logoUrl: row.logoUrl,
        currency: row.currency,
        timezone: row.timezone,
        status: row.status,
        phone: row.phone,
        email: row.email,
        address: row.address,
        ownerName: owner?.name ?? null,
        ownerEmail: owner?.email ?? null,
        branchCount: row._count.branches,
        memberCount: row._count.members,
        lastActivityAt: lastActivityByGym.get(row.id) ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    });

    return { items, total, limit, offset };
  }

  async createForSuperAdmin(actor: AuthenticatedUser, dto: CreateGymDto): Promise<GymView> {
    const utcYear = new Date().getUTCFullYear();

    return this.prisma.admin.$transaction(async (tx) => {
      const gym = await tx.gym.create({
        data: {
          organizationId: dto.organizationId,
          name: dto.name,
          slug: dto.slug,
          currency: dto.currency ?? 'INR',
          timezone: dto.timezone ?? 'Asia/Kolkata',
          description: dto.description ?? null,
          phone: dto.phone ?? null,
          email: dto.email ?? null,
          address: dto.address ?? null,
          ...(dto.gstEnabled !== undefined ? { gstEnabled: dto.gstEnabled } : {}),
          ...(dto.gstin !== undefined ? { gstin: dto.gstin } : {}),
          ...(dto.gstStateCode !== undefined ? { gstStateCode: dto.gstStateCode } : {}),
          ...(dto.defaultGstRate !== undefined ? { defaultGstRate: dto.defaultGstRate } : {}),
          ...(dto.defaultSacCode !== undefined ? { defaultSacCode: dto.defaultSacCode } : {}),
        },
      });

      await tx.memberInvoiceSequence.create({
        data: {
          gymId: gym.id,
          currentYear: utcYear,
          lastNumber: 0,
        },
      });

      if (dto.ownerUserId) {
        await tx.userGymAccess.create({
          data: {
            userId: dto.ownerUserId,
            gymId: gym.id,
            role: GymRole.OWNER,
          },
        });
      }

      await this.auditLogs.logInTx(tx, {
        organizationId: gym.organizationId,
        gymId: gym.id,
        userId: actor.id,
        action: 'GYM_CREATED',
        resourceType: 'Gym',
        resourceId: gym.id,
        details: { slug: gym.slug, ownerUserId: dto.ownerUserId ?? null, gstEnabled: gym.gstEnabled },
      });

      return serializeGym(gym);
    });
  }

  async findOneInTenant(tenant: AuthenticatedTenantContext, gymId: string): Promise<GymView> {
    if (gymId !== tenant.gymId) {
      throw new ForbiddenException('Requested gymId does not match active x-gym-id tenant context.');
    }

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => serializeGym(await tx.gym.findUniqueOrThrow({ where: { id: gymId } })),
    );
  }

  async updateProfile(
    tenant: AuthenticatedTenantContext,
    gymId: string,
    dto: UpdateGymProfileDto,
  ): Promise<GymView> {
    assertGymWideRole(tenant, 'Branch-scoped role cannot modify gym-wide profile settings.');
    if (gymId !== tenant.gymId) {
      throw new ForbiddenException('Requested gymId does not match active x-gym-id tenant context.');
    }

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const updated = await tx.gym.update({
          where: { id: gymId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.address !== undefined ? { address: dto.address } : {}),
            ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
            ...(dto.gstEnabled !== undefined ? { gstEnabled: dto.gstEnabled } : {}),
            ...(dto.gstin !== undefined ? { gstin: dto.gstin } : {}),
            ...(dto.gstStateCode !== undefined ? { gstStateCode: dto.gstStateCode } : {}),
            ...(dto.defaultGstRate !== undefined ? { defaultGstRate: dto.defaultGstRate } : {}),
            ...(dto.defaultSacCode !== undefined ? { defaultSacCode: dto.defaultSacCode } : {}),
          },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'GYM_PROFILE_UPDATED',
          resourceType: 'Gym',
          resourceId: gymId,
          details: { updatedFields: Object.keys(dto) },
        });

        return serializeGym(updated);
      },
    );
  }

  async updateStatusForSuperAdmin(
    actor: AuthenticatedUser,
    gymId: string,
    dto: UpdateGymStatusDto,
  ): Promise<GymView> {
    const cleanReason = dto.reason?.trim() || '';
    if (
      (dto.status === GymStatus.SUSPENDED || dto.status === GymStatus.CANCELLED) &&
      !cleanReason
    ) {
      throw new BadRequestException(
        'Please provide a reason when suspending or cancelling a gym.',
      );
    }

    return this.prisma.admin.$transaction(async (tx) => {
      const existing = await tx.gym.findUniqueOrThrow({ where: { id: gymId } });
      if (existing.status === GymStatus.CANCELLED && dto.status !== GymStatus.CANCELLED) {
        throw new UnprocessableEntityException(
          'Cancelled gyms cannot return to Active, Suspended, or Trial status.',
        );
      }
      if (dto.status === GymStatus.TRIAL && existing.status !== GymStatus.TRIAL) {
        throw new UnprocessableEntityException(
          'A gym cannot return to Trial status after activation or suspension.',
        );
      }

      const updated = await tx.gym.update({
        where: { id: gymId },
        data: { status: dto.status },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: updated.organizationId,
        gymId: updated.id,
        userId: actor.id,
        action: 'GYM_STATUS_UPDATED',
        resourceType: 'Gym',
        resourceId: updated.id,
        details: {
          previousStatus: existing.status,
          status: updated.status,
          ...(cleanReason ? { reason: cleanReason } : {}),
        },
      });

      return serializeGym(updated);
    });
  }
}

