import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  RawBodyRequest,
  Req,
  UseGuards,
} from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import { Request } from 'express';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { EmailService } from './email.service';
import { buildBrandedNotificationEmail } from './email-templates';

@Controller('email')
export class EmailController {
  constructor(private readonly emailService: EmailService) {}

  @Get('status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  getStatus() {
    const cfg = this.emailService.getTransportConfig();
    return {
      configured: cfg.configured,
      provider: cfg.provider,
      verifiedSender: cfg.emailFrom || null,
      webhookSecretConfigured: cfg.webhookSecretConfigured,
      missingEnvVars: cfg.missingEnvVars,
    };
  }

  @Get('logs')
  @UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
  @RequireActiveSubscription()
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  listOrgLogs(
    @CurrentUser() user: RequestUser,
    @Query('limit') limit?: string,
  ) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return this.emailService.listOrgLogs(
      user.organizationId,
      limit ? Number(limit) : 50,
    );
  }

  @Get('domain-settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  getDomainSettings(@CurrentUser() user: RequestUser) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return this.emailService.getBusinessEmailSettings(user.organizationId);
  }

  @Patch('domain-settings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  updateDomainSettings(
    @CurrentUser() user: RequestUser,
    @Body() body: { replyTo?: string; customDomain?: string; customFromName?: string },
  ) {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return this.emailService.updateBusinessEmailSettings(
      user.organizationId,
      user.id,
      user.tenantRole || user.globalRole,
      body,
    );
  }

  @Post('test')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  sendTestEmail(
    @CurrentUser() user: RequestUser,
    @Body() body: { to?: string },
  ) {
    const recipient = (body?.to || user.email).trim().toLowerCase();
    const tpl = buildBrandedNotificationEmail({
      title: 'ShopGen AI Transactional Email Test',
      bodyText: `This is a live configuration check for ${user.fullName}'s ShopGen AI account.`,
    });
    return this.emailService.sendEmail({
      to: recipient,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      template: 'TEST_EMAIL',
      organizationId: user.organizationId,
      userId: user.id,
      skipSuppressionCheck: true,
    });
  }

  @Post('webhooks/:provider')
  handleWebhook(
    @Param('provider') provider: string,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-email-signature') signatureHeader: string | undefined,
    @Headers('svix-signature') svixSignature: string | undefined,
    @Body() body: any,
  ) {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(body || {});
    return this.emailService.processWebhook(
      provider,
      rawBody,
      signatureHeader || svixSignature,
      body,
    );
  }
}
