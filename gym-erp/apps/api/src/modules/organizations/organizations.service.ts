import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { GymRole, OrganizationStatus, Prisma } from '@gym-erp/database';
import { AuthenticatedUser } from '../../auth/auth-provider.interface';
import { PaginatedResult } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CreateOrganizationDto,
  QueryOrganizationsDto,
  UpdateOrganizationDto,
  UpdateOrganizationStatusDto,
} from './dto/organization.dto';

export interface AdminOrganizationView {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone: string | null;
  address: string | null;
  logoUrl: string | null;
  status: OrganizationStatus;
  gymCount: number;
  ownerEmail: string;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async create(actor: AuthenticatedUser, dto: CreateOrganizationDto): Promise<AdminOrganizationView> {
    return this.prisma.admin.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: dto.name.trim(),
          slug: dto.slug.trim(),
          email: dto.email.trim().toLowerCase(),
          phone: dto.phone?.trim() || null,
          address: dto.address?.trim() || null,
          logoUrl: dto.logoUrl?.trim() || null,
        },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: org.id,
        userId: actor.id,
        action: 'ORGANIZATION_CREATED',
        resourceType: 'Organization',
        resourceId: org.id,
        details: { slug: org.slug },
      });

      return {
        ...org,
        gymCount: 0,
        ownerEmail: org.email,
      };
    });
  }

  async findAllForSuperAdmin(
    query: QueryOrganizationsDto = {},
  ): Promise<PaginatedResult<AdminOrganizationView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const search = query.search?.trim();

    const where: Prisma.OrganizationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { users: { some: { email: { contains: search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.admin.organization.findMany({
        where,
        include: {
          _count: { select: { gyms: true } },
          gyms: {
            take: 1,
            orderBy: { createdAt: 'asc' },
            select: {
              userAccesses: {
                where: { role: GymRole.OWNER },
                take: 1,
                orderBy: { createdAt: 'asc' },
                select: {
                  user: { select: { email: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.admin.organization.count({ where }),
    ]);

    const items: AdminOrganizationView[] = rows.map(({ _count, gyms, ...org }) => ({
      ...org,
      gymCount: _count.gyms,
      ownerEmail: gyms[0]?.userAccesses[0]?.user.email ?? org.email,
    }));

    return { items, total, limit, offset };
  }

  async getCurrentOrganization(user: AuthenticatedUser) {
    if (!user.organizationId) {
      throw new ForbiddenException('User is not bound to an organization.');
    }

    return this.prisma.runInTenant({ orgId: user.organizationId }, async (tx) => {
      return tx.organization.findUniqueOrThrow({
        where: { id: user.organizationId! },
      });
    });
  }

  async update(
    actor: AuthenticatedUser,
    organizationId: string,
    dto: UpdateOrganizationDto,
  ): Promise<AdminOrganizationView> {
    return this.prisma.admin.$transaction(async (tx) => {
      const org = await tx.organization.update({
        where: { id: organizationId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone?.trim() || null } : {}),
          ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
          ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl?.trim() || null } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
        include: {
          _count: { select: { gyms: true } },
        },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: org.id,
        userId: actor.id,
        action: 'ORGANIZATION_UPDATED',
        resourceType: 'Organization',
        resourceId: org.id,
        details: { updatedFields: Object.keys(dto) },
      });

      const { _count, ...base } = org;
      return {
        ...base,
        gymCount: _count.gyms,
        ownerEmail: base.email,
      };
    });
  }

  async updateStatusForSuperAdmin(
    actor: AuthenticatedUser,
    organizationId: string,
    dto: UpdateOrganizationStatusDto,
  ): Promise<AdminOrganizationView> {
    const cleanReason = dto.reason?.trim() || '';
    if (
      (dto.status === OrganizationStatus.SUSPENDED ||
        dto.status === OrganizationStatus.CANCELLED) &&
      !cleanReason
    ) {
      throw new BadRequestException(
        'Please provide a reason when suspending or cancelling an organization.',
      );
    }

    return this.prisma.admin.$transaction(async (tx) => {
      const existing = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
      });
      if (
        existing.status === OrganizationStatus.CANCELLED &&
        dto.status !== OrganizationStatus.CANCELLED
      ) {
        throw new UnprocessableEntityException(
          'Cancelled organizations cannot be reactivated.',
        );
      }

      const org = await tx.organization.update({
        where: { id: organizationId },
        data: { status: dto.status },
        include: {
          _count: { select: { gyms: true } },
        },
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: org.id,
        userId: actor.id,
        action: 'ORGANIZATION_STATUS_UPDATED',
        resourceType: 'Organization',
        resourceId: org.id,
        details: {
          previousStatus: existing.status,
          status: org.status,
          ...(cleanReason ? { reason: cleanReason } : {}),
        },
      });

      const { _count, ...base } = org;
      return {
        ...base,
        gymCount: _count.gyms,
        ownerEmail: base.email,
      };
    });
  }
}

