import {
  Controller,
  Get,
  Module,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { PrismaService } from './prisma/prisma.service';
import { AuditModule } from './audit/audit.module';
import { StorageModule } from './storage/storage.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards';
import { FounderModule } from './founder/founder.module';
import { BusinessesModule } from './businesses/businesses.module';
import { ProductsModule } from './products/products.module';
import { InventoryModule } from './inventory/inventory.module';
import { SalesModule } from './sales/sales.module';
import { ReportsModule } from './reports/reports.module';
import { InvoicesModule } from './invoices/invoices.module';
import { AdsModule } from './ads/ads.module';
import { AiModule } from './ai/ai.module';
import { BillingModule } from './billing/billing.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { SearchModule } from './search/search.module';
import { IntegrationDiagnosticsService } from './integrations/integrations.service';

@Controller()
class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationDiagnostics: IntegrationDiagnosticsService,
  ) {}

  @Get('health')
  async health() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('Database connection failed');
    }
    return {
      status: 'ok',
      service: 'shopgen-ai-api',
      database: 'connected',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health/integrations')
  @UseGuards(JwtAuthGuard)
  async integrationsStatus() {
    return this.integrationDiagnostics.getPublicIntegrationsOverview();
  }
}

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120,
      },
    ]),
    PrismaModule,
    AuditModule,
    StorageModule,
    AuthModule,
    FounderModule,
    BusinessesModule,
    ProductsModule,
    InventoryModule,
    SalesModule,
    ReportsModule,
    InvoicesModule,
    IntegrationsModule,
    AdsModule,
    AiModule,
    BillingModule,
    SearchModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
