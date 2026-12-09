import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdPlatform, CampaignStatus, TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { AdsService } from './ads.service';

const AD_READ_ROLES = [
  TenantRole.BUSINESS_OWNER,
  TenantRole.BUSINESS_ADMIN,
  TenantRole.STORE_MANAGER,
  TenantRole.MARKETING_MANAGER,
  TenantRole.AGENCY_MANAGER,
  TenantRole.AGENCY_STAFF,
];

const AD_MANAGE_ROLES = [
  TenantRole.BUSINESS_OWNER,
  TenantRole.BUSINESS_ADMIN,
  TenantRole.MARKETING_MANAGER,
  TenantRole.AGENCY_MANAGER,
];

const AD_CREATE_ROLES = [
  TenantRole.BUSINESS_OWNER,
  TenantRole.BUSINESS_ADMIN,
  TenantRole.MARKETING_MANAGER,
  TenantRole.AGENCY_MANAGER,
  TenantRole.AGENCY_STAFF,
];

@Controller('ads')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class AdsController {
  constructor(private readonly adsService: AdsService) {}

  @Get('readiness')
  @Roles(...AD_READ_ROLES)
  getReadiness() {
    return this.adsService.getIntegrationReadiness();
  }

  @Get('usage')
  @Roles(...AD_READ_ROLES)
  getUsage(@CurrentUser() user: RequestUser) {
    return this.adsService.getAdUsageStatus(user);
  }

  @Post('oauth/initiate')
  @Roles(...AD_MANAGE_ROLES)
  initiateOAuth(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      platform: AdPlatform;
      businessId?: string;
      redirectUri?: string;
    },
  ) {
    return this.adsService.initiateOAuth(
      user,
      body.platform,
      body.businessId,
      body.redirectUri,
    );
  }

  @Post('oauth/callback')
  @Roles(...AD_MANAGE_ROLES)
  completeOAuth(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      provider: 'meta' | 'google';
      code: string;
      state: string;
      redirectUri?: string;
    },
  ) {
    return this.adsService.completeOAuthCallback(
      body.provider,
      body.code,
      body.state,
      body.redirectUri,
      user,
    );
  }

  @Get('accounts')
  @Roles(...AD_READ_ROLES)
  listAccounts(@CurrentUser() user: RequestUser) {
    return this.adsService.listAdAccounts(user);
  }

  @Post('accounts/connect')
  @Roles(...AD_MANAGE_ROLES)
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

  @Post('accounts/:id/sync')
  @Roles(...AD_MANAGE_ROLES)
  syncAccount(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.adsService.syncAdAccount(user, id);
  }

  @Delete('accounts/:id')
  @Roles(...AD_MANAGE_ROLES)
  disconnectAccount(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.adsService.disconnectAdAccount(user, id);
  }

  @Post('creatives/generate')
  @Roles(...AD_CREATE_ROLES)
  generateCreatives(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.adsService.generateCreatives(user, body);
  }

  @Post('creatives/poster')
  @Roles(...AD_CREATE_ROLES)
  generatePoster(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.adsService.generatePosterImage(user, body);
  }

  @Get('analytics')
  @Roles(...AD_READ_ROLES)
  getAnalytics(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
    @Query('platform') platform?: AdPlatform,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.adsService.getAnalytics(user, {
      businessId,
      storeId,
      platform,
      from,
      to,
    });
  }

  @Get('recommendations')
  @Roles(...AD_READ_ROLES)
  getRecommendations(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
  ) {
    return this.adsService.getMarketingRecommendations(user, storeId);
  }

  @Get('automation/status')
  @Roles(...AD_READ_ROLES)
  getAutomationStatus(@CurrentUser() user: RequestUser) {
    return this.adsService.getAutomationQueueStatus(user);
  }

  @Post('automation/scan')
  @Roles(...AD_MANAGE_ROLES)
  runAutomationScan(@CurrentUser() user: RequestUser) {
    return this.adsService.runAutomationScan(user);
  }

  @Post('automation/enqueue')
  @Roles(...AD_MANAGE_ROLES)
  enqueueAutomationScan(@CurrentUser() user: RequestUser) {
    return this.adsService.enqueueAutomationScan(user);
  }

  @Get('campaigns')
  @Roles(...AD_READ_ROLES)
  listCampaigns(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
    @Query('status') status?: CampaignStatus,
    @Query('platform') platform?: AdPlatform,
  ) {
    return this.adsService.listCampaigns(user, {
      businessId,
      storeId,
      status,
      platform,
    });
  }

  @Get('campaigns/:id/preview')
  @Roles(...AD_READ_ROLES)
  getCampaignPreview(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
  ) {
    return this.adsService.getCampaignPreview(user, id);
  }

  @Get('campaigns/:id/export')
  @Roles(...AD_READ_ROLES)
  getManualExportPack(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
  ) {
    return this.adsService.getManualExportPack(user, id);
  }

  @Post('campaigns')
  @Roles(...AD_CREATE_ROLES)
  createCampaign(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.adsService.createCampaign(user, body);
  }

  @Patch('campaigns/:id')
  @Roles(...AD_CREATE_ROLES)
  updateCampaign(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.adsService.updateCampaign(user, id, body);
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

  @Post('campaigns/:id/publish')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  publishCampaign(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { idempotencyKey?: string },
  ) {
    return this.adsService.publishCampaign(user, id, body?.idempotencyKey);
  }

  @Post('campaigns/:id/pause')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.MARKETING_MANAGER,
  )
  pauseCampaign(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.adsService.pauseOrResumeCampaign(user, id, 'PAUSE');
  }

  @Post('campaigns/:id/resume')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  resumeCampaign(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.adsService.pauseOrResumeCampaign(user, id, 'RESUME');
  }
}
