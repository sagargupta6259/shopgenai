import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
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
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.is_founder', ${isFounder ? 'true' : 'false'}, true)`;
      await tx.$executeRaw`SELECT set_config('app.org_id', ${organizationId ?? ''}, true)`;
      return fn(tx);
    });
  }
}
