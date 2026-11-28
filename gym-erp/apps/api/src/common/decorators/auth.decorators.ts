import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { GymRole } from '@gym-erp/database';
import type {
  AuthenticatedRequest,
  AuthenticatedTenantContext,
  AuthenticatedUser,
} from '../../auth/auth-provider.interface';

export const IS_PUBLIC_KEY = 'isPublic';
export const SKIP_TENANT_KEY = 'skipTenant';
export const ROLES_KEY = 'roles';
export const REQUIRE_SUPER_ADMIN_KEY = 'requireSuperAdmin';

/** Skips both AuthGuard and TenantGuard (e.g. /health, verified webhook routes). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Requires AuthGuard (valid user) but skips gym-level TenantGuard (e.g. /auth/me). */
export const SkipTenant = () => SetMetadata(SKIP_TENANT_KEY, true);

/** Restricts gym-scoped routes to specific GymRoles from auth_get_user_accessible_gyms. */
export const Roles = (...roles: GymRole[]) => SetMetadata(ROLES_KEY, roles);

/** Restricts endpoint to PlatformRole.SUPER_ADMIN users only. */
export const RequireSuperAdmin = () => SetMetadata(REQUIRE_SUPER_ADMIN_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return req.user;
  },
);

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedTenantContext | undefined => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return req.tenant;
  },
);

