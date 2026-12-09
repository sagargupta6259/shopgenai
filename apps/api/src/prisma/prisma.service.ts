import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { getTenantContext, runWithTenantContext } from './tenant-context';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super();

    const baseClient = this;
    const extendedClient = this.$extends({
      query: {
        $allModels: {
          async $allOperations({ model, operation, args, query }) {
            const ctx = getTenantContext();
            if (!ctx) {
              return query(args);
            }

            const delegateKey = model.charAt(0).toLowerCase() + model.slice(1);
            if (ctx.inTransaction && ctx.tx) {
              return (ctx.tx as any)[delegateKey][operation](args);
            }

            return baseClient.withTenantContext(
              ctx.organizationId,
              ctx.isFounder,
              async (tx) => (tx as any)[delegateKey][operation](args),
            );
          },
        },
      },
    });

    const serviceMethods = new Set<PropertyKey>([
      'onModuleInit',
      'onModuleDestroy',
      'withTenantContext',
      'withFounderContext',
      '$connect',
      '$disconnect',
      '$executeRaw',
      '$executeRawUnsafe',
      '$queryRaw',
      '$queryRawUnsafe',
      '$on',
      '$extends',
    ]);

    return new Proxy(this, {
      get(target, prop, receiver) {
        if (prop === '$transaction') {
          return target.executeContextAwareTransaction.bind(target);
        }
        if (serviceMethods.has(prop)) {
          const val = Reflect.get(target, prop, receiver);
          return typeof val === 'function' ? val.bind(target) : val;
        }
        if (prop in extendedClient) {
          return Reflect.get(extendedClient as object, prop);
        }
        const val = Reflect.get(target, prop, receiver);
        return typeof val === 'function' ? val.bind(target) : val;
      },
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  private async runInScopedTransaction<T>(
    organizationId: string | null,
    isFounder: boolean,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: {
      maxWait?: number;
      timeout?: number;
      isolationLevel?: Prisma.TransactionIsolationLevel;
    },
  ): Promise<T> {
    return super.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_founder', ${isFounder ? 'true' : 'false'}, true)`;
      await tx.$executeRaw`SELECT set_config('app.org_id', ${organizationId ?? ''}, true)`;
      return runWithTenantContext(
        { organizationId, isFounder, inTransaction: true, tx },
        () => fn(tx),
      );
    }, options);
  }

  private executeContextAwareTransaction(fnOrPromises: any, options?: any): Promise<any> {
    const ctx = getTenantContext();
    if (typeof fnOrPromises === 'function' && ctx) {
      return this.runInScopedTransaction(
        ctx.organizationId,
        ctx.isFounder,
        fnOrPromises,
        options,
      );
    }
    return super.$transaction(fnOrPromises, options);
  }

  /**
   * Executes a callback inside a transaction with PostgreSQL RLS session variables set
   * so PostgreSQL Row-Level Security policies enforce organization isolation.
   */
  async withTenantContext<T>(
    organizationId: string | null,
    isFounder: boolean,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const current = getTenantContext();
    if (
      current?.inTransaction &&
      current.tx &&
      current.organizationId === organizationId &&
      current.isFounder === isFounder
    ) {
      return fn(current.tx);
    }
    return this.runInScopedTransaction(organizationId, isFounder, fn);
  }

  /**
   * Executes an authorized platform-level Founder / verified system callback
   * with explicit `app.is_founder = 'true'` RLS context.
   */
  async withFounderContext<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.withTenantContext(null, true, fn);
  }
}
