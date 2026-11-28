import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PlatformRole,
  PrismaClient,
  TenantContext,
  TenantTransactionClient,
  UserStatus,
  withTenant,
} from '@gym-erp/database';
import {
  validateDevAuthStartup,
  validateFakeContentStoreStartup,
  type AuthMode,
} from '../common/config/startup-safety';

export interface DbUserLookupRecord {
  id: string;
  organizationId: string | null;
  email: string;
  name: string;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  status: UserStatus;
}

export interface DbEmailLookupRecord {
  id: string;
  organizationId: string | null;
  email: string;
  name: string;
  avatarUrl: string | null;
  platformRole: PlatformRole;
}

export interface DevUserListItem {
  id: string;
  name: string;
  email: string;
  roleLabel: string;
}

export interface DbAccessibleGymRecord {
  gymId: string;
  organizationId: string;
  gymName: string;
  gymSlug: string;
  branchId: string | null;
  role: string;
}

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  public readonly runtime: PrismaClient;
  private readonly adminClient?: PrismaClient;
  public readonly authMode: AuthMode;
  public readonly devAuthEnabled: boolean;

  constructor(private readonly configService: ConfigService) {
    const databaseUrl = this.configService.get<string>('DATABASE_URL');
    const adminDatabaseUrl = this.configService.get<string>('ADMIN_DATABASE_URL');
    const nodeEnv = this.configService.get<string>('NODE_ENV');
    const authMode = this.configService.get<string>('AUTH_MODE');
    const devAuth = this.configService.get<string>('DEV_AUTH');
    const authJwtSecret = this.configService.get<string>('AUTH_JWT_SECRET');

    const safety = validateDevAuthStartup(
      { nodeEnv, authMode, devAuth, authJwtSecret, databaseUrl, adminDatabaseUrl },
      this.logger,
    );
    validateFakeContentStoreStartup(
      {
        nodeEnv,
        authMode,
        devAuth,
        fakeContentStore: this.configService.get<string>('FAKE_CONTENT_STORE'),
      },
      this.logger,
    );
    this.authMode = safety.authMode;
    this.devAuthEnabled = safety.devAuthEnabled;

    this.runtime = new PrismaClient({ datasourceUrl: databaseUrl });

    if (adminDatabaseUrl && adminDatabaseUrl.trim() !== '') {
      this.adminClient = new PrismaClient({ datasourceUrl: adminDatabaseUrl });
    }
  }

  /** Returns the privileged admin Prisma client for platform/SuperAdmin flows only. */
  get admin(): PrismaClient {
    if (!this.adminClient) {
      throw new Error('ADMIN_DATABASE_URL is not configured for platform admin operations.');
    }
    return this.adminClient;
  }

  async onModuleInit(): Promise<void> {
    await this.runtime.$connect();
    await this.verifyRuntimeLeastPrivilege();

    if (this.adminClient) {
      await this.adminClient.$connect();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.runtime.$disconnect();
    if (this.adminClient) {
      await this.adminClient.$disconnect();
    }
  }

  /**
   * Fail-closed guard: refuses startup if runtime DATABASE_URL connects as a
   * superuser or BYPASSRLS role, ensuring PostgreSQL RLS is always enforced.
   */
  async verifyRuntimeLeastPrivilege(): Promise<{ dbRole: string; timezone: string }> {
    const rows = await this.runtime.$queryRawUnsafe<
      Array<{ dbRole: string; rolsuper: boolean; rolbypassrls: boolean; timezone: string }>
    >(
      `SELECT current_user AS "dbRole", r.rolsuper, r.rolbypassrls, current_setting('TimeZone') AS timezone
       FROM pg_roles r WHERE r.rolname = current_user;`,
    );

    const row = rows[0];
    if (!row) {
      throw new Error('Unable to verify runtime PostgreSQL role.');
    }
    if (row.rolsuper || row.rolbypassrls) {
      await this.runtime.$disconnect();
      throw new Error(
        `Refusing startup: runtime DATABASE_URL role "${row.dbRole}" has rolsuper=${row.rolsuper}, rolbypassrls=${row.rolbypassrls}. Must use a NOBYPASSRLS / NOSUPERUSER role (e.g. gym_app_user).`,
      );
    }
    return { dbRole: row.dbRole, timezone: row.timezone };
  }

  /** Runs a callback inside a transaction with transaction-local PostgreSQL RLS GUCs. */
  async runInTenant<T>(
    context: TenantContext,
    fn: (tx: TenantTransactionClient) => Promise<T>,
  ): Promise<T> {
    return withTenant(this.runtime, context, fn);
  }

  /** Resolves an active user identity by ID via SECURITY DEFINER RPC (safe under users RLS). */
  async lookupUserById(userId: string): Promise<DbUserLookupRecord | null> {
    const rows = await this.runtime.$queryRaw<
      Array<{
        id: string;
        organizationId: string | null;
        email: string;
        name: string;
        avatarUrl: string | null;
        platformRole: string;
        status: string;
      }>
    >`SELECT id, "organizationId", email, name, "avatarUrl", "platformRole", status FROM public.auth_lookup_user_by_id(${userId});`;

    const row = rows[0];
    if (!row) return null;

    return {
      id: row.id,
      organizationId: row.organizationId,
      email: row.email,
      name: row.name,
      avatarUrl: row.avatarUrl,
      platformRole: row.platformRole as PlatformRole,
      status: row.status as UserStatus,
    };
  }

  /** Resolves a user by case-insensitive email via SECURITY DEFINER RPC (safe under users RLS). */
  async lookupUserByEmail(email: string): Promise<DbEmailLookupRecord | null> {
    const rows = await this.runtime.$queryRaw<
      Array<{
        id: string;
        organizationId: string | null;
        email: string;
        name: string;
        avatarUrl: string | null;
        platformRole: string;
      }>
    >`SELECT id, "organizationId", email, name, "avatarUrl", "platformRole" FROM public.auth_lookup_user_by_email(${email});`;

    const row = rows[0];
    if (!row) return null;

    return {
      id: row.id,
      organizationId: row.organizationId,
      email: row.email,
      name: row.name,
      avatarUrl: row.avatarUrl,
      platformRole: row.platformRole as PlatformRole,
    };
  }

  /** Lists active local test users for dev-only quick sign-in (never exposed in production). */
  async listDevUsers(): Promise<DevUserListItem[]> {
    if (!this.adminClient) {
      return [];
    }

    const users = await this.adminClient.user.findMany({
      where: { status: UserStatus.ACTIVE },
      select: {
        id: true,
        name: true,
        email: true,
        platformRole: true,
        gymAccesses: {
          select: {
            role: true,
            gym: { select: { name: true } },
          },
          orderBy: { createdAt: 'asc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'asc' },
      take: 25,
    });

    return users.map((user) => {
      let roleLabel = 'No gym assigned';
      if (user.platformRole === PlatformRole.SUPER_ADMIN) {
        roleLabel = 'Platform Admin';
      } else if (user.gymAccesses[0]) {
        roleLabel = `${user.gymAccesses[0].role} (${user.gymAccesses[0].gym.name})`;
      }
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        roleLabel,
      };
    });
  }

  /** Resolves user gym memberships via SECURITY DEFINER RPC. */
  async getUserAccessibleGyms(userId: string): Promise<DbAccessibleGymRecord[]> {
    return this.runtime.$queryRaw<DbAccessibleGymRecord[]>`
      SELECT "gymId", "organizationId", "gymName", "gymSlug", "branchId", role
      FROM public.auth_get_user_accessible_gyms(${userId});
    `;
  }

  async ping(): Promise<{ ok: boolean; dbRole: string; timezone: string }> {
    const rows = await this.runtime.$queryRawUnsafe<
      Array<{ ok: number; dbRole: string; timezone: string }>
    >(`SELECT 1 AS ok, current_user AS "dbRole", current_setting('TimeZone') AS timezone;`);
    const row = rows[0];
    return {
      ok: row?.ok === 1,
      dbRole: row?.dbRole ?? 'unknown',
      timezone: row?.timezone ?? 'unknown',
    };
  }

  /**
   * Readiness probe helper: verifies database connectivity and ensures runtime role
   * is neither superuser nor BYPASSRLS without throwing sensitive connection details.
   */
  async checkReadiness(): Promise<{ databaseOk: boolean; leastPrivilegeOk: boolean }> {
    try {
      const rows = await this.runtime.$queryRawUnsafe<
        Array<{ ok: number; rolsuper: boolean; rolbypassrls: boolean }>
      >(
        `SELECT 1 AS ok, r.rolsuper, r.rolbypassrls
         FROM pg_roles r WHERE r.rolname = current_user;`,
      );
      const row = rows[0];
      const databaseOk = row?.ok === 1;
      const leastPrivilegeOk = Boolean(row && !row.rolsuper && !row.rolbypassrls);
      return { databaseOk, leastPrivilegeOk };
    } catch {
      return { databaseOk: false, leastPrivilegeOk: false };
    }
  }
}

