import { ApiPropertyOptional } from '@nestjs/swagger';
import { ForbiddenException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { AuthenticatedTenantContext } from '../../auth/auth-provider.interface';

export class PaginationQueryDto {
  @ApiPropertyOptional({ default: 50, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number = 0;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Resolves the effective branchId for a tenant operation and enforces that
 * branch-scoped callers cannot read or write outside their allowed branch.
 */
export function resolveScopedBranchId(
  tenant: AuthenticatedTenantContext,
  requestedBranchId?: string | null,
): string | null {
  if (tenant.branchId && requestedBranchId && requestedBranchId !== tenant.branchId) {
    throw new ForbiddenException('Caller branch scope does not permit accessing another branch.');
  }
  return requestedBranchId !== undefined ? requestedBranchId : tenant.branchId;
}

/** Rejects actions on gym-wide resources when caller access is restricted to a single branch. */
export function assertGymWideRole(tenant: AuthenticatedTenantContext, message: string): void {
  if (tenant.isBranchScoped) {
    throw new ForbiddenException(message);
  }
}

