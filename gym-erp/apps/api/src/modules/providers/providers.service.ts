import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConnectionStatus, Prisma, ProviderType } from '@gym-erp/database';
import { AuthenticatedTenantContext, AuthenticatedUser } from '../../auth/auth-provider.interface';
import { PaginatedResult, resolveScopedBranchId } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import {
  CONTENT_STORE,
  ContentConnectionBrokenError,
  ContentStore,
  ContentUpstreamError,
} from '../content/content-store.interface';
import { sanitizeContentError } from '../content/sanity-content.store';
import {
  ConnectProviderDto,
  QueryAdminProvidersDto,
  QueryProvidersDto,
  UpdateProviderDto,
} from './dto/provider.dto';
import { ProviderCryptoService, ProviderSecretPayload } from './provider-crypto.service';
import { VendorVerifierService } from './vendor-verifier.service';

export interface ProviderConnectionView {
  id: string;
  gymId: string;
  branchId: string | null;
  providerType: ProviderType;
  status: ConnectionStatus;
  projectRef: string | null;
  lastTestedAt: Date | null;
  lastErrorAt: Date | null;
  lastErrorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
  hasEncryptedConfig: boolean;
}

export interface AdminProviderConnectionView extends ProviderConnectionView {
  gymName: string;
  gymSlug: string;
}

const PROVIDER_PUBLIC_SELECT = {
  id: true,
  gymId: true,
  branchId: true,
  providerType: true,
  status: true,
  projectRef: true,
  lastTestedAt: true,
  lastErrorAt: true,
  lastErrorMessage: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProviderConnectionSelect;

function sanitizeLastErrorMessage(message: string | null): string | null {
  if (!message) return null;
  const clean = message
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[redacted-connection]')
    .replace(/https?:\/\/[^\s]+/gi, '[redacted-url]')
    .replace(/(bearer\s+[A-Za-z0-9._-]+|sk_[A-Za-z0-9_-]+|napi_[A-Za-z0-9_-]+)/gi, '[redacted-token]')
    .trim();
  return clean ? clean.slice(0, 200) : 'Verification failed.';
}

function toPublicView(row: {
  id: string;
  gymId: string;
  branchId: string | null;
  providerType: ProviderType;
  status: ConnectionStatus;
  projectRef: string | null;
  lastTestedAt: Date | null;
  lastErrorAt: Date | null;
  lastErrorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ProviderConnectionView {
  return {
    ...row,
    lastErrorMessage: sanitizeLastErrorMessage(row.lastErrorMessage),
    hasEncryptedConfig: true,
  };
}

@Injectable()
export class ProvidersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly crypto: ProviderCryptoService,
    private readonly vendorVerifier: VendorVerifierService,
    @Inject(CONTENT_STORE) private readonly contentStore: ContentStore,
  ) {}

  private buildAad(gymId: string, providerType: ProviderType): string {
    return `${gymId}:${providerType}`;
  }

  async connect(
    tenant: AuthenticatedTenantContext,
    dto: ConnectProviderDto,
  ): Promise<ProviderConnectionView> {
    if (dto.dataset && dto.providerType !== ProviderType.SANITY) {
      throw new BadRequestException('dataset is only supported for SANITY provider connections.');
    }

    const secretPayload: ProviderSecretPayload = {
      apiKey: dto.apiKey.trim(),
      ...(dto.dataset ? { dataset: dto.dataset } : {}),
    };
    const aad = this.buildAad(tenant.gymId, dto.providerType);
    const encryptedConfig = this.crypto.encrypt(secretPayload, aad);

    let initialStatus: ConnectionStatus = ConnectionStatus.PENDING;
    let lastTestedAt: Date | null = null;
    let lastErrorAt: Date | null = null;
    let lastErrorMessage: string | null = null;

    if (dto.verifyImmediately) {
      const check = await this.vendorVerifier.verifyConnection({
        providerType: dto.providerType,
        apiKey: secretPayload.apiKey,
        projectRef: dto.projectRef,
        dataset: secretPayload.dataset,
      });
      const now = new Date();
      lastTestedAt = now;
      if (check.ok) {
        initialStatus = ConnectionStatus.CONNECTED;
      } else {
        initialStatus = ConnectionStatus.ERROR;
        lastErrorAt = now;
        lastErrorMessage = check.sanitizedError ?? 'Verification failed.';
      }
    }

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        if (dto.branchId) {
          const branch = await tx.branch.findUnique({
            where: { id: dto.branchId },
            select: { id: true },
          });
          if (!branch) {
            throw new NotFoundException('Branch not found in active gym.');
          }
        }

        const created = await tx.providerConnection.create({
          data: {
            gymId: tenant.gymId,
            branchId: dto.branchId ?? null,
            providerType: dto.providerType,
            status: initialStatus,
            encryptedConfig,
            projectRef: dto.projectRef ?? null,
            lastTestedAt,
            lastErrorAt,
            lastErrorMessage,
          },
          select: PROVIDER_PUBLIC_SELECT,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PROVIDER_CONNECTED',
          resourceType: 'ProviderConnection',
          resourceId: created.id,
          details: {
            providerType: created.providerType,
            branchId: created.branchId,
            projectRef: created.projectRef,
            status: created.status,
          },
        });

        return toPublicView(created);
      },
    );
  }

  async findAllForSuperAdmin(
    query: QueryAdminProvidersDto = {},
  ): Promise<PaginatedResult<AdminProviderConnectionView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const where: Prisma.ProviderConnectionWhereInput = {
      ...(query.gymId ? { gymId: query.gymId } : {}),
      ...(query.providerType ? { providerType: query.providerType } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.admin.providerConnection.findMany({
        where,
        select: {
          ...PROVIDER_PUBLIC_SELECT,
          gym: { select: { name: true, slug: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.admin.providerConnection.count({ where }),
    ]);

    const items: AdminProviderConnectionView[] = rows.map(({ gym, ...row }) => ({
      ...toPublicView(row),
      gymName: gym.name,
      gymSlug: gym.slug,
    }));

    return { items, total, limit, offset };
  }

  async testConnectionForSuperAdmin(
    actor: AuthenticatedUser,
    connectionId: string,
  ): Promise<AdminProviderConnectionView> {
    const conn = await this.prisma.admin.providerConnection.findUniqueOrThrow({
      where: { id: connectionId },
      include: {
        gym: { select: { id: true, organizationId: true, name: true, slug: true } },
      },
    });

    const aad = this.buildAad(conn.gymId, conn.providerType);
    const decrypted = this.crypto.decrypt(conn.encryptedConfig, aad);

    const verifyRes = await this.vendorVerifier.verifyConnection({
      providerType: conn.providerType,
      apiKey: decrypted.apiKey,
      projectRef: conn.projectRef,
      dataset: decrypted.dataset,
    });

    const testedAt = new Date();
    const nextStatus = verifyRes.ok ? ConnectionStatus.CONNECTED : ConnectionStatus.ERROR;

    return this.prisma.admin.$transaction(async (tx) => {
      const updated = await tx.providerConnection.update({
        where: { id: conn.id },
        data: {
          status: nextStatus,
          lastTestedAt: testedAt,
          ...(verifyRes.ok
            ? { lastErrorMessage: null }
            : {
                lastErrorAt: testedAt,
                lastErrorMessage: sanitizeLastErrorMessage(
                  verifyRes.sanitizedError ?? 'Verification failed.',
                ),
              }),
        },
        select: PROVIDER_PUBLIC_SELECT,
      });

      await this.auditLogs.logInTx(tx, {
        organizationId: conn.gym.organizationId,
        gymId: conn.gymId,
        userId: actor.id,
        action: 'PROVIDER_CONNECTION_TESTED',
        resourceType: 'ProviderConnection',
        resourceId: updated.id,
        details: { providerType: updated.providerType, status: updated.status },
      });

      return {
        ...toPublicView(updated),
        gymName: conn.gym.name,
        gymSlug: conn.gym.slug,
      };
    });
  }

  /**
   * Read-only probe against the gym's Sanity content store (list with limit 1).
   * Never writes to Sanity or mutates connection/audit tables.
   */
  async contentCheckForSuperAdmin(connectionId: string): Promise<{
    connectionId: string;
    status: 'WORKING' | 'NOT_WORKING';
    message: string | null;
    checkedAt: string;
  }> {
    const conn = await this.prisma.admin.providerConnection.findUniqueOrThrow({
      where: { id: connectionId },
    });

    if (conn.providerType !== ProviderType.SANITY) {
      throw new BadRequestException('Content check is only available for Sanity connections.');
    }

    const checkedAt = new Date().toISOString();
    if (conn.status === ConnectionStatus.DISCONNECTED) {
      return {
        connectionId: conn.id,
        status: 'NOT_WORKING',
        message: 'Connection is disconnected.',
        checkedAt,
      };
    }

    const cleanProject = conn.projectRef?.trim() ?? '';
    if (!cleanProject) {
      return {
        connectionId: conn.id,
        status: 'NOT_WORKING',
        message: 'Project configuration is incomplete.',
        checkedAt,
      };
    }

    let decrypted: ProviderSecretPayload;
    try {
      const aad = this.buildAad(conn.gymId, conn.providerType);
      decrypted = this.crypto.decrypt(conn.encryptedConfig, aad);
    } catch {
      return {
        connectionId: conn.id,
        status: 'NOT_WORKING',
        message: 'Stored credentials could not be decrypted.',
        checkedAt,
      };
    }

    const creds = {
      projectId: cleanProject,
      dataset: (decrypted.dataset || 'production').trim(),
      apiKey: decrypted.apiKey,
    };

    try {
      await this.contentStore.list(creds, {
        docType: 'exercise',
        gymId: conn.gymId,
        page: 1,
        limit: 1,
      });
      return {
        connectionId: conn.id,
        status: 'WORKING',
        message: 'Read-only content check passed.',
        checkedAt,
      };
    } catch (err) {
      const rawMsg =
        err instanceof ContentConnectionBrokenError || err instanceof ContentUpstreamError
          ? err.sanitizedReason
          : err instanceof Error
            ? err.message
            : 'Content check failed.';
      return {
        connectionId: conn.id,
        status: 'NOT_WORKING',
        message: sanitizeContentError(rawMsg, creds),
        checkedAt,
      };
    }
  }

  async findAll(
    tenant: AuthenticatedTenantContext,
    query: QueryProvidersDto,
  ): Promise<PaginatedResult<ProviderConnectionView>> {
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const scopedBranchId = resolveScopedBranchId(tenant, query.branchId);

    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const where: Prisma.ProviderConnectionWhereInput = {
          gymId: tenant.gymId,
          ...(scopedBranchId ? { branchId: scopedBranchId } : {}),
          ...(query.providerType ? { providerType: query.providerType } : {}),
          ...(query.status ? { status: query.status } : {}),
        };

        const [rows, total] = await Promise.all([
          tx.providerConnection.findMany({
            where,
            select: PROVIDER_PUBLIC_SELECT,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
          }),
          tx.providerConnection.count({ where }),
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

  async findOne(
    tenant: AuthenticatedTenantContext,
    connectionId: string,
  ): Promise<ProviderConnectionView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const row = await tx.providerConnection.findUniqueOrThrow({
          where: { id: connectionId },
          select: PROVIDER_PUBLIC_SELECT,
        });
        resolveScopedBranchId(tenant, row.branchId);
        return toPublicView(row);
      },
    );
  }

  async update(
    tenant: AuthenticatedTenantContext,
    connectionId: string,
    dto: UpdateProviderDto,
  ): Promise<ProviderConnectionView> {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const existing = await tx.providerConnection.findUniqueOrThrow({
          where: { id: connectionId },
        });

        if (dto.dataset && existing.providerType !== ProviderType.SANITY) {
          throw new BadRequestException('dataset is only supported for SANITY provider connections.');
        }

        let encryptedConfig = existing.encryptedConfig;
        let resetStatus = dto.projectRef !== undefined;

        if (dto.apiKey !== undefined || dto.dataset !== undefined) {
          const aad = this.buildAad(existing.gymId, existing.providerType);
          const currentPayload = this.crypto.decrypt(existing.encryptedConfig, aad);
          const nextPayload: ProviderSecretPayload = {
            apiKey: dto.apiKey !== undefined ? dto.apiKey.trim() : currentPayload.apiKey,
            ...(dto.dataset !== undefined
              ? { dataset: dto.dataset }
              : currentPayload.dataset
                ? { dataset: currentPayload.dataset }
                : {}),
          };
          encryptedConfig = this.crypto.encrypt(nextPayload, aad);
          resetStatus = true;
        }

        const updated = await tx.providerConnection.update({
          where: { id: existing.id },
          data: {
            ...(dto.projectRef !== undefined ? { projectRef: dto.projectRef } : {}),
            ...(resetStatus ? { encryptedConfig, status: ConnectionStatus.PENDING } : {}),
          },
          select: PROVIDER_PUBLIC_SELECT,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PROVIDER_UPDATED',
          resourceType: 'ProviderConnection',
          resourceId: updated.id,
          details: {
            providerType: updated.providerType,
            credentialsRotated: dto.apiKey !== undefined,
          },
        });

        return toPublicView(updated);
      },
    );
  }

  async testConnection(
    tenant: AuthenticatedTenantContext,
    connectionId: string,
  ): Promise<ProviderConnectionView> {
    // 1. Read encrypted secret via RLS without holding open DB transaction across external HTTP
    const conn = await this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => tx.providerConnection.findUniqueOrThrow({ where: { id: connectionId } }),
    );

    const aad = this.buildAad(conn.gymId, conn.providerType);
    const decrypted = this.crypto.decrypt(conn.encryptedConfig, aad);

    // 2. Call pinned vendor HTTPS host (no user-supplied host/connection string, no redirects)
    const verifyRes = await this.vendorVerifier.verifyConnection({
      providerType: conn.providerType,
      apiKey: decrypted.apiKey,
      projectRef: conn.projectRef,
      dataset: decrypted.dataset,
    });

    const testedAt = new Date();
    const nextStatus = verifyRes.ok ? ConnectionStatus.CONNECTED : ConnectionStatus.ERROR;

    // 3. Persist sanitized status in tenant scope
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const updated = await tx.providerConnection.update({
          where: { id: conn.id },
          data: {
            status: nextStatus,
            lastTestedAt: testedAt,
            ...(verifyRes.ok
              ? { lastErrorMessage: null }
              : {
                  lastErrorAt: testedAt,
                  lastErrorMessage: verifyRes.sanitizedError ?? 'Verification failed.',
                }),
          },
          select: PROVIDER_PUBLIC_SELECT,
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PROVIDER_CONNECTION_TESTED',
          resourceType: 'ProviderConnection',
          resourceId: updated.id,
          details: { providerType: updated.providerType, status: updated.status },
        });

        return toPublicView(updated);
      },
    );
  }

  async remove(tenant: AuthenticatedTenantContext, connectionId: string) {
    return this.prisma.runInTenant(
      { gymId: tenant.gymId, orgId: tenant.organizationId },
      async (tx) => {
        const deleted = await tx.providerConnection.delete({
          where: { id: connectionId },
          select: { id: true, providerType: true, branchId: true },
        });

        await this.auditLogs.logInTx(tx, {
          organizationId: tenant.organizationId,
          gymId: tenant.gymId,
          userId: tenant.userId,
          action: 'PROVIDER_DISCONNECTED',
          resourceType: 'ProviderConnection',
          resourceId: deleted.id,
          details: { providerType: deleted.providerType, branchId: deleted.branchId },
        });

        return { deleted: true, id: deleted.id };
      },
    );
  }
}
