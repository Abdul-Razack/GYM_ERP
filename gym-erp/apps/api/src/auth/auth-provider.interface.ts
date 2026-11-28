import { GymRole, PlatformRole, UserStatus } from '@gym-erp/database';
import { Request } from 'express';

export const AUTH_PROVIDER = Symbol('AUTH_PROVIDER');

export interface AuthenticatedUser {
  id: string;
  organizationId: string | null;
  email: string;
  name: string;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  status: UserStatus;
}

export interface AccessibleGym {
  gymId: string;
  organizationId: string;
  gymName: string;
  gymSlug: string;
  branchId: string | null;
  role: string;
}

export interface AuthenticatedTenantContext {
  userId: string;
  organizationId: string;
  gymId: string;
  branchId: string | null;
  role: GymRole;
  isBranchScoped?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  tenant?: AuthenticatedTenantContext;
}

/**
 * Pluggable authentication provider contract.
 * Controllers/guards depend exclusively on this abstraction so DEV_AUTH
 * can be swapped for Google OAuth / JWT without touching feature code.
 */
export interface AuthProvider {
  readonly name: string;
  authenticate(request: Request): Promise<AuthenticatedUser>;
}

