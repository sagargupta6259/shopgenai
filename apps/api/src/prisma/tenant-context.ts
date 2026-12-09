import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma } from '@prisma/client';

export interface TenantContextState {
  organizationId: string | null;
  isFounder: boolean;
  inTransaction?: boolean;
  tx?: Prisma.TransactionClient;
}

export const tenantContextStorage = new AsyncLocalStorage<TenantContextState>();

export function getTenantContext(): TenantContextState | undefined {
  return tenantContextStorage.getStore();
}

export function runWithTenantContext<T>(state: TenantContextState, fn: () => T): T {
  return tenantContextStorage.run(state, fn);
}
