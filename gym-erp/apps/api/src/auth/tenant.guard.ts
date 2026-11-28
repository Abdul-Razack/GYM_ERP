import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GymRole, GymStatus, OrganizationStatus, PlatformRole } from '@gym-erp/database';
import {
  IS_PUBLIC_KEY,
  REQUIRE_SUPER_ADMIN_KEY,
  ROLES_KEY,
  SKIP_TENANT_KEY,
} from '../common/decorators/auth.decorators';
import { setRequestContextActor } from '../common/logging/request-context';
import { PrismaService } from '../database/prisma.service';
import { AuthenticatedRequest } from './auth-provider.interface';

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      throw new UnauthorizedException('Authenticated user missing from request context.');
    }

    const requireSuperAdmin = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_SUPER_ADMIN_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requireSuperAdmin && user.platformRole !== PlatformRole.SUPER_ADMIN) {
      throw new ForbiddenException('Platform SUPER_ADMIN role is required.');
    }

    const skipTenant = this.reflector.getAllAndOverride<boolean>(SKIP_TENANT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skipTenant) {
      return true;
    }

    const rawGymId = request.headers['x-gym-id'];
    if (Array.isArray(rawGymId)) {
      throw new BadRequestException('Multiple x-gym-id headers are not allowed.');
    }
    const gymId = typeof rawGymId === 'string' ? rawGymId.trim() : '';
    if (!gymId) {
      throw new BadRequestException('Missing required x-gym-id header.');
    }

    const rawBranchId = request.headers['x-branch-id'];
    if (Array.isArray(rawBranchId)) {
      throw new BadRequestException('Multiple x-branch-id headers are not allowed.');
    }
    const requestedBranchId =
      typeof rawBranchId === 'string' && rawBranchId.trim() !== ''
        ? rawBranchId.trim()
        : null;

    // Always verify gym membership in DB via SECURITY DEFINER RPC (never trust headers blindly).
    const accessibleGyms = await this.prisma.getUserAccessibleGyms(user.id);
    const gymMatches = accessibleGyms.filter((g) => g.gymId === gymId);

    if (gymMatches.length === 0) {
      throw new ForbiddenException('User does not have access to the requested gym.');
    }

    const selectedAccess = requestedBranchId
      ? gymMatches.find((g) => g.branchId === requestedBranchId) ??
        gymMatches.find((g) => g.branchId === null)
      : gymMatches.find((g) => g.branchId === null) ?? gymMatches[0];

    if (!selectedAccess) {
      throw new ForbiddenException('User does not have access to the requested branch.');
    }

    if (!requireSuperAdmin || requestedBranchId) {
      await this.prisma.runInTenant(
        { gymId: selectedAccess.gymId, orgId: selectedAccess.organizationId },
        async (tx) => {
          if (!requireSuperAdmin) {
            const gym = await tx.gym.findUnique({
              where: { id: selectedAccess.gymId },
              select: {
                status: true,
                organization: { select: { status: true } },
              },
            });
            if (
              !gym ||
              gym.status === GymStatus.SUSPENDED ||
              gym.status === GymStatus.CANCELLED ||
              gym.organization.status === OrganizationStatus.SUSPENDED ||
              gym.organization.status === OrganizationStatus.CANCELLED
            ) {
              throw new ForbiddenException('This gym is suspended. Please contact support.');
            }
          }

          if (requestedBranchId) {
            const branchInGym = await tx.branch.findUnique({
              where: { id: requestedBranchId },
              select: { id: true },
            });
            if (!branchInGym) {
              throw new ForbiddenException('Requested x-branch-id does not belong to active gym.');
            }
          }
        },
      );
    }

    const requiredRoles = this.reflector.getAllAndOverride<GymRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(selectedAccess.role as GymRole)) {
        throw new ForbiddenException(
          `Role ${selectedAccess.role} is not permitted to perform this action.`,
        );
      }
    }

    request.tenant = {
      userId: user.id,
      organizationId: selectedAccess.organizationId,
      gymId: selectedAccess.gymId,
      branchId: requestedBranchId ?? selectedAccess.branchId,
      role: selectedAccess.role as GymRole,
      isBranchScoped: selectedAccess.branchId !== null,
    };
    setRequestContextActor({ userId: user.id, gymId: selectedAccess.gymId });

    return true;
  }
}

