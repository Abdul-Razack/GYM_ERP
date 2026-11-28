import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@gym-erp/database';
import { randomBytes } from 'node:crypto';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';
import { PaginatedResult, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { CreateDeviceDto, QueryDevicesDto, UpdateDeviceDto } from './dto/device.dto';

export interface DevicePublicView {
  id: string;
  branchId: string;
  name: string;
  deviceType: string;
  identifier: string;
  apiEndpoint: string | null;
  webhookPath: string | null;
  isActive: boolean;
  lastSeenAt: Date | null;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
  hasWebhookSecret: boolean;
}

export interface DeviceCreatedView extends DevicePublicView {
  webhookSecret: string;
}

const DEVICE_PUBLIC_SELECT = {
  id: true,
  branchId: true,
  name: true,
  deviceType: true,
  identifier: true,
  apiEndpoint: true,
  webhookPath: true,
  isActive: true,
  lastSeenAt: true,
  metadata: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AttendanceDeviceSelect;

function toPublicView(row: {
  id: string;
  branchId: string;
  name: string;
  deviceType: string;
  identifier: string;
  apiEndpoint: string | null;
  webhookPath: string | null;
  isActive: boolean;
  lastSeenAt: Date | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
  updatedAt: Date;
}): DevicePublicView {
  return {
    ...row,
    hasWebhookSecret: true,
  };
}

@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async create(
    tenant: AuthenticatedTenantContext,
    dto: CreateDeviceDto,
  ): Promise<DeviceCreatedView> {
    resolveScopedBranchId(tenant, dto.branchId);

    const generatedSecret = dto.webhookSecret ?? randomBytes(32).toString('hex');
    const webhookPath = dto.webhookPath ?? `dev_${randomBytes(12).toString('hex')}`;

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const branch = await tx.branch.findUnique({
          where: { id: dto.branchId },
          select: { id: true },
        });
        if (!branch) {
          throw new NotFoundException('Branch not found in active gym.');
        }

        const created = await tx.attendanceDevice.create({
          data: {
            branchId: branch.id,
            name: dto.name.trim(),
            deviceType: dto.deviceType.trim(),
            identifier: dto.identifier.trim(),
            apiEndpoint: dto.apiEndpoint ?? null,
            webhookPath,
            webhookSecret: generatedSecret,
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            metadata: (dto.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          },
          select: DEVICE_PUBLIC_SELECT,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'DEVICE_CREATED',
          resourceType: 'AttendanceDevice',
          resourceId: created.id,
          details: { branchId: created.branchId, identifier: created.identifier, webhookPath },
        });

        return {
          ...toPublicView(created),
          webhookSecret: generatedSecret,
        };
      },
    );
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QueryDevicesDto,
  ): Promise<PaginatedResult<DevicePublicView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const scopedBranchId = resolveScopedBranchId(tenant, query.branchId);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.AttendanceDeviceWhereInput = {
          ...(scopedBranchId ? { branchId: scopedBranchId } : {}),
          ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
        };

        const [rows, total] = await Promise.all([
          tx.attendanceDevice.findMany({
            where,
            select: DEVICE_PUBLIC_SELECT,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.attendanceDevice.count({ where }),
        ]);

        return {
          items: rows.map(toPublicView),
          total,
          limit,
          offset,
        };
      },
    );
  }

  async findOne(tenant: AuthenticatedTenantContext, deviceId: string): Promise<DevicePublicView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const device = await tx.attendanceDevice.findUniqueOrThrow({
          where: { id: deviceId },
          select: DEVICE_PUBLIC_SELECT,
        });
        resolveScopedBranchId(tenant, device.branchId);
        return toPublicView(device);
      },
    );
  }

  async update(
    tenant: AuthenticatedTenantContext,
    deviceId: string,
    dto: UpdateDeviceDto,
  ): Promise<DevicePublicView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.attendanceDevice.findUniqueOrThrow({
          where: { id: deviceId },
          select: { id: true, branchId: true },
        });
        resolveScopedBranchId(tenant, existing.branchId);

        const updated = await tx.attendanceDevice.update({
          where: { id: deviceId },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.deviceType !== undefined ? { deviceType: dto.deviceType.trim() } : {}),
            ...(dto.identifier !== undefined ? { identifier: dto.identifier.trim() } : {}),
            ...(dto.apiEndpoint !== undefined ? { apiEndpoint: dto.apiEndpoint } : {}),
            ...(dto.webhookPath !== undefined ? { webhookPath: dto.webhookPath } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
            ...(dto.metadata !== undefined
              ? {
                  metadata: (dto.metadata === null ? Prisma.JsonNull : dto.metadata) as
                    | Prisma.InputJsonValue
                    | Prisma.NullableJsonNullValueInput,
                }
              : {}),
          },
          select: DEVICE_PUBLIC_SELECT,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'DEVICE_UPDATED',
          resourceType: 'AttendanceDevice',
          resourceId: updated.id,
          details: { updatedFields: Object.keys(dto) },
        });

        return toPublicView(updated);
      },
    );
  }

  async rotateSecret(tenant: AuthenticatedTenantContext, deviceId: string) {
    const newSecret = randomBytes(32).toString('hex');

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.attendanceDevice.findUniqueOrThrow({
          where: { id: deviceId },
          select: { id: true, branchId: true, webhookPath: true },
        });
        resolveScopedBranchId(tenant, existing.branchId);

        const updated = await tx.attendanceDevice.update({
          where: { id: deviceId },
          data: { webhookSecret: newSecret },
          select: { id: true, webhookPath: true },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'DEVICE_SECRET_ROTATED',
          resourceType: 'AttendanceDevice',
          resourceId: updated.id,
          details: { webhookPath: updated.webhookPath },
        });

        return {
          id: updated.id,
          webhookPath: updated.webhookPath,
          webhookSecret: newSecret,
        };
      },
    );
  }

  async remove(tenant: AuthenticatedTenantContext, deviceId: string) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.attendanceDevice.findUniqueOrThrow({
          where: { id: deviceId },
          select: { id: true, branchId: true, identifier: true },
        });
        resolveScopedBranchId(tenant, existing.branchId);

        await tx.attendanceDevice.delete({ where: { id: existing.id } });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'DEVICE_DELETED',
          resourceType: 'AttendanceDevice',
          resourceId: existing.id,
          details: { identifier: existing.identifier },
        });

        return { deleted: true, id: existing.id };
      },
    );
  }
}

