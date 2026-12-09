import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { WhatsappService } from './whatsapp.service';

@Controller('whatsapp')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class WhatsappAccountsController {
  constructor(private readonly whatsappService: WhatsappService) {}

  @Get('accounts')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  listAccounts(@CurrentUser() user: RequestUser) {
    return this.whatsappService.listBusinessWhatsappAccounts(user);
  }

  @Post('accounts/:businessId/connect')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  connectAccount(
    @CurrentUser() user: RequestUser,
    @Param('businessId') businessId: string,
    @Body()
    body: {
      connectionMode?: 'MANUAL' | 'EMBEDDED_SIGNUP';
      metaAppId?: string;
      wabaId: string;
      phoneNumberId: string;
      accessToken: string;
      appSecret?: string;
      webhookVerifyToken?: string;
      displayPhoneNumber?: string;
      defaultTemplateName?: string;
      defaultTemplateLang?: string;
      skipLiveVerify?: boolean;
    },
  ) {
    return this.whatsappService.connectBusinessWhatsappAccount(user, businessId, body);
  }

  @Post('accounts/:businessId/embedded-signup')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  embeddedSignup(
    @CurrentUser() user: RequestUser,
    @Param('businessId') businessId: string,
    @Body() body: { code: string; wabaId?: string; phoneNumberId?: string },
  ) {
    return this.whatsappService.exchangeEmbeddedSignup(user, businessId, body);
  }

  @Get('accounts/:businessId/templates')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  listTemplates(
    @CurrentUser() user: RequestUser,
    @Param('businessId') businessId: string,
  ) {
    return this.whatsappService.listBusinessTemplates(user, businessId);
  }

  @Post('accounts/:businessId/test-message')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  sendTestMessage(
    @CurrentUser() user: RequestUser,
    @Param('businessId') businessId: string,
    @Body() body: { toPhone: string; testMessage?: string },
  ) {
    return this.whatsappService.sendBusinessTestMessage(user, businessId, body);
  }

  @Delete('accounts/:businessId')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  disconnectAccount(
    @CurrentUser() user: RequestUser,
    @Param('businessId') businessId: string,
  ) {
    return this.whatsappService.disconnectBusinessWhatsappAccount(user, businessId);
  }
}
