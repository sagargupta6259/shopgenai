import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Module,
  Optional,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { PrismaService } from './prisma/prisma.service';
import { TenantContextInterceptor } from './prisma/tenant-context.interceptor';
import { QueueModule } from './queue/queue.module';
import { QueueService } from './queue/queue.service';
import { EmailModule } from './email/email.module';
import { EmailService } from './email/email.service';
import { buildBrandedNotificationEmail } from './email/email-templates';
import { AuditModule } from './audit/audit.module';
import { AuditService } from './audit/audit.service';
import { notifyFounders } from './common/founder-notify.util';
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
import { SupportModule } from './support/support.module';
import { IntegrationDiagnosticsService } from './integrations/integrations.service';

@Controller()
class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationDiagnostics: IntegrationDiagnosticsService,
    @Optional() private readonly queueService?: QueueService,
    @Optional() private readonly emailService?: EmailService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  @Get('health')
  async health() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('Database connection failed');
    }
    const redisConfigured = Boolean(this.queueService?.isRedisConfigured());
    const redisConnected = redisConfigured ? Boolean(await this.queueService?.pingRedis()) : false;
    return {
      status: 'ok',
      service: 'shopgen-ai-api',
      database: 'connected',
      redis: !redisConfigured ? 'unconfigured' : redisConnected ? 'connected' : 'disconnected',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Post('public/contact')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async submitPublicContact(
    @Body() body: { name?: string; email?: string; message?: string },
  ) {
    const name = body?.name?.trim() || '';
    const email = body?.email?.trim().toLowerCase() || '';
    const message = body?.message?.trim() || '';
    if (!name || name.length < 2) {
      throw new BadRequestException('Full name is required');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Valid email address is required');
    }
    if (!message || message.length < 5) {
      throw new BadRequestException('Message must be at least 5 characters');
    }

    await notifyFounders(this.prisma, {
      type: 'PUBLIC_CONTACT_INQUIRY',
      title: `New Contact Inquiry from ${name.slice(0, 60)}`,
      message: `${name} (${email}): ${message.slice(0, 260)}`,
      actionUrl: '/founder/dashboard',
    });

    if (this.auditService) {
      await this.auditService.log({
        actorRole: 'PUBLIC_VISITOR',
        action: 'PUBLIC_CONTACT_SUBMITTED',
        entityType: 'ContactInquiry',
        afterJson: { name: name.slice(0, 80), email: email.slice(0, 120) },
      });
    }

    const founderEmail = process.env.FOUNDER_EMAIL?.trim();
    if (founderEmail && this.emailService?.getTransportConfig().configured) {
      const tpl = buildBrandedNotificationEmail({
        title: `New Contact Form Inquiry — ${name.slice(0, 60)}`,
        bodyText: `From: ${name} (${email})\n\n${message.slice(0, 1500)}`,
      });
      await this.emailService.sendEmail({
        to: founderEmail,
        replyTo: email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        template: 'PUBLIC_CONTACT',
        skipSuppressionCheck: true,
      });
    }

    return {
      received: true,
      message: 'Inquiry received successfully. Our team will respond shortly.',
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
    QueueModule,
    EmailModule,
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
    SupportModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantContextInterceptor,
    },
  ],
})
export class AppModule {}
