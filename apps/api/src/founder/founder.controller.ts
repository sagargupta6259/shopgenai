import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import { SubscriptionStatus, UserStatus } from '@prisma/client';
import { CurrentUser, FounderOnly, RequestUser } from '../auth/auth.types';
import { FounderGuard, JwtAuthGuard } from '../auth/guards';
import { FounderService } from './founder.service';
import { FounderSuperManagerService } from './founder-super-manager.service';

@Controller('founder')
@UseGuards(JwtAuthGuard, FounderGuard)
@FounderOnly()
export class FounderController {
  constructor(
    private readonly founderService: FounderService,
    private readonly superManager: FounderSuperManagerService,
  ) {}

  @Get('analytics')
  getAnalytics() {
    return this.founderService.getAnalytics();
  }

  @Get('search')
  searchPlatform(@Query('q') q = '') {
    return this.founderService.searchPlatform(q);
  }

  @Get('users')
  listUsers(
    @Query('search') search?: string,
    @Query('status') status?: SubscriptionStatus,
    @Query('accountStatus') accountStatus?: UserStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.founderService.listUsers({
      search,
      status,
      accountStatus,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
    });
  }

  @Patch('users/:id/status')
  updateUserStatus(
    @CurrentUser() actor: RequestUser,
    @Param('id') id: string,
    @Body() body: { status: 'ACTIVE' | 'SUSPENDED'; reason?: string },
  ) {
    return this.founderService.updateUserStatus(actor.id, id, body.status, body.reason);
  }

  @Post('users/:id/extend-trial')
  extendTrial(
    @CurrentUser() actor: RequestUser,
    @Param('id') id: string,
    @Body() body: { days: number; reason?: string },
  ) {
    return this.founderService.extendTrial(actor.id, id, Number(body.days), body.reason);
  }

  @Get('subscriptions')
  listSubscriptions(@Query('status') status?: SubscriptionStatus) {
    return this.founderService.listSubscriptions(status);
  }

  @Post('subscriptions/:organizationId/grant')
  grantSubscription(
    @CurrentUser() actor: RequestUser,
    @Param('organizationId') organizationId: string,
    @Body() body: { reason: string; days?: number; expiresAt?: string },
  ) {
    return this.founderService.manualAccessOverride(
      actor.id,
      organizationId,
      true,
      body?.reason,
      { days: body?.days, expiresAt: body?.expiresAt },
    );
  }

  @Get('reports/export')
  async exportReport(
    @CurrentUser() actor: RequestUser,
    @Query('type') type: 'subscriptions' | 'payments' | 'businesses' = 'subscriptions',
    @Res() res: Response,
  ) {
    const { filename, csv } = await this.founderService.exportPlatformReport(actor.id, type);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(csv);
  }

  @Post('subscriptions/:organizationId/revoke')
  revokeSubscription(
    @CurrentUser() actor: RequestUser,
    @Param('organizationId') organizationId: string,
    @Body('reason') reason: string,
  ) {
    return this.founderService.manualAccessOverride(actor.id, organizationId, false, reason);
  }

  @Get('revenue')
  getRevenue() {
    return this.founderService.getRevenueAndPayments();
  }

  @Post('payments/:id/refund')
  refundPayment(
    @CurrentUser() actor: RequestUser,
    @Param('id') id: string,
    @Body('reason') reason: string,
  ) {
    return this.founderService.refundPayment(actor.id, id, reason);
  }

  @Get('dynamic-orders')
  listDynamicOrders(@Query('status') status?: string) {
    return this.founderService.listDynamicOrders(status);
  }

  @Get('businesses')
  listBusinesses() {
    return this.founderService.listBusinessesAndStores();
  }

  @Get('businesses/:id')
  getBusinessDetail(@Param('id') id: string) {
    return this.founderService.getBusinessDetail(id);
  }

  @Get('audit-logs')
  listAuditLogs(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('action') action?: string,
    @Query('actorRole') actorRole?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.founderService.listAuditLogs({
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 25,
      search,
      action,
      actorRole,
      from,
      to,
    });
  }

  @Get('settings')
  getSettings(@Query('probe') probe?: string) {
    return this.founderService.getPlatformSettings(probe === 'true');
  }

  @Patch('settings')
  updateSettings(@CurrentUser() actor: RequestUser, @Body() body: Record<string, any>) {
    return this.founderService.updatePlatformPreferences(actor.id, body);
  }

  @Post('integrations/:key/test')
  testIntegration(@CurrentUser() actor: RequestUser, @Param('key') key: string) {
    return this.founderService.testIntegration(actor, key as any);
  }

  @Get('users/:id')
  getUserDetail(@Param('id') id: string) {
    return this.founderService.getUserDetail(id);
  }

  @Post('ai-manager/ask')
  askAiManager(@CurrentUser() actor: RequestUser, @Body('question') question: string) {
    return this.superManager.askAiSuperManager(actor.id, question);
  }

  @Get('ai-manager/conversations')
  listAiManagerConversations(@CurrentUser() actor: RequestUser) {
    return this.superManager.listAiManagerConversations(actor.id);
  }

  @Get('automations')
  getAutomations() {
    return this.superManager.getAutomationsOverview();
  }

  @Post('automations/kill-switch')
  toggleKillSwitch(
    @CurrentUser() actor: RequestUser,
    @Body() body: { enabled: boolean; reason?: string },
  ) {
    return this.superManager.toggleKillSwitch(actor.id, Boolean(body.enabled), body.reason);
  }

  @Patch('automations/:key')
  updateAutomation(
    @CurrentUser() actor: RequestUser,
    @Param('key') key: string,
    @Body() body: { isEnabled?: boolean; maxRetries?: number; scheduleCron?: string; configJson?: Record<string, any> },
  ) {
    return this.superManager.updateAutomationRule(actor.id, key, body);
  }

  @Post('automations/:key/run')
  runAutomation(@CurrentUser() actor: RequestUser, @Param('key') key: string) {
    return this.superManager.runAutomation(actor.id, key);
  }

  @Get('approvals')
  listApprovals(@Query('status') status?: string) {
    return this.superManager.listApprovals(status);
  }

  @Post('approvals')
  createApproval(
    @CurrentUser() actor: RequestUser,
    @Body()
    body: {
      actionType: string;
      title: string;
      reason: string;
      targetType?: string;
      targetId?: string;
      targetOrganizationId?: string;
      payloadJson?: Record<string, any>;
    },
  ) {
    return this.superManager.createApprovalRequest(`FOUNDER:${actor.email}`, body);
  }

  @Post('approvals/:id/decide')
  decideApproval(
    @CurrentUser() actor: RequestUser,
    @Param('id') id: string,
    @Body() body: { decision: 'APPROVED' | 'REJECTED'; reviewNote?: string },
  ) {
    return this.superManager.decideApproval(actor.id, id, body.decision, body.reviewNote);
  }

  @Get('health')
  getHealthAndSecurity() {
    return this.superManager.getPlatformHealthAndSecurity();
  }

  @Get('notifications')
  listFounderNotifications(@CurrentUser() actor: RequestUser) {
    return this.superManager.listFounderNotifications(actor.id);
  }

  @Patch('notifications/read-all')
  markAllNotificationsRead(@CurrentUser() actor: RequestUser) {
    return this.superManager.markAllFounderNotificationsRead(actor.id);
  }

  @Patch('notifications/:id/read')
  markNotificationRead(@CurrentUser() actor: RequestUser, @Param('id') id: string) {
    return this.superManager.markFounderNotificationRead(actor.id, id);
  }

  @Get('ai-usage')
  getAiUsageOverview() {
    return this.founderService.getFounderAiUsageOverview();
  }

  @Get('ads-monitoring')
  getAdsMonitoring() {
    return this.founderService.getFounderAdvertisingMonitoring();
  }

  @Get('email-logs')
  getEmailLogs(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.founderService.getFounderEmailLogs({
      status,
      search,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Patch('ai-usage/:organizationId/limit')
  updateOrganizationAiLimit(
    @CurrentUser() actor: RequestUser,
    @Param('organizationId') organizationId: string,
    @Body('monthlyTokenLimit') monthlyTokenLimit: number,
  ) {
    return this.founderService.updateOrganizationAiLimit(
      actor.id,
      organizationId,
      Number(monthlyTokenLimit),
    );
  }

  @Get('co-founders')
  listCoFounders(@CurrentUser() actor: RequestUser) {
    return this.founderService.listCoFounders(actor.id);
  }

  @Patch('co-founders/:userId/status')
  updateCoFounderStatus(
    @CurrentUser() actor: RequestUser,
    @Param('userId') userId: string,
    @Body('isActive') isActive: boolean,
  ) {
    return this.founderService.updateCoFounderStatus(actor.id, userId, Boolean(isActive));
  }

  @Post('co-founders/:userId/revoke-sessions')
  revokeCoFounderSessions(
    @CurrentUser() actor: RequestUser,
    @Param('userId') userId: string,
  ) {
    return this.founderService.revokeCoFounderSessions(actor.id, userId);
  }
}
