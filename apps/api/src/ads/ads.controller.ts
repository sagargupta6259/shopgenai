import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AdPlatform, TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { AdsService } from './ads.service';

@Controller('ads')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class AdsController {
  constructor(private readonly adsService: AdsService) {}

  @Get('accounts')
  listAccounts(@CurrentUser() user: RequestUser) {
    return this.adsService.listAdAccounts(user);
  }

  @Post('accounts/connect')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.MARKETING_MANAGER,
    TenantRole.AGENCY_MANAGER,
  )
  connectAccount(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      businessId?: string;
      platform: AdPlatform;
      accountName: string;
      externalAccountId?: string;
      accessToken?: string;
    },
  ) {
    return this.adsService.connectAdAccount(user, body);
  }

  @Post('creatives/generate')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.MARKETING_MANAGER,
    TenantRole.AGENCY_MANAGER,
    TenantRole.AGENCY_STAFF,
  )
  generateCreatives(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.adsService.generateCreatives(user, body);
  }

  @Get('campaigns')
  listCampaigns(@CurrentUser() user: RequestUser) {
    return this.adsService.listCampaigns(user);
  }

  @Post('campaigns')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.MARKETING_MANAGER,
    TenantRole.AGENCY_MANAGER,
    TenantRole.AGENCY_STAFF,
  )
  createCampaign(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.adsService.createCampaign(user, body);
  }

  @Post('campaigns/:id/approve')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  approveCampaign(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { approve?: boolean; notes?: string },
  ) {
    return this.adsService.approveOrRejectCampaign(
      user,
      id,
      body.approve !== false,
      body.notes,
    );
  }
}
