import { PrismaClient } from '@prisma/client';

export interface TenantContext {
  gymId?: string | null;
  orgId?: string | null;
}

export type TenantTransactionClient = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Executes a callback within an explicit transaction where PostgreSQL
 * transaction-local session settings 'app.current_gym_id' and 'app.current_org_id'
 * are configured safely using parameterized set_config($1, $2, true).
 *
 * Parameters are strictly local to the transaction (is_local = true),
 * preventing tenant context leakage across PgBouncer pooled connections.
 */
export async function withTenant<T>(
  prisma: PrismaClient,
  context: TenantContext,
  fn: (tx: TenantTransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    // Parameterized session setting for gym context (no string interpolation)
    await tx.$executeRaw`SELECT set_config('app.current_gym_id', ${context.gymId || ''}, true);`;
    
    // Parameterized session setting for organization context (no string interpolation)
    await tx.$executeRaw`SELECT set_config('app.current_org_id', ${context.orgId || ''}, true);`;

    return fn(tx);
  });
}

