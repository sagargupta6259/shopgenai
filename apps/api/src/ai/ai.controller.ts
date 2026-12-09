import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
} from '../auth/auth.types';
import { JwtAuthGuard, SubscriptionGuard } from '../auth/guards';
import { InvoicesService } from '../invoices/invoices.service';
import { AiService } from './ai.service';
import { AiDailySummaryService } from './ai-daily-summary.service';

@Controller()
@UseGuards(JwtAuthGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly aiDailySummary: AiDailySummaryService,
    private readonly invoicesService: InvoicesService,
  ) {}

  @Get('ai/status')
  getAdvisorStatus(@CurrentUser() user: RequestUser) {
    return this.aiService.getAdvisorStatus(user);
  }

  @Get('ai/usage')
  getUsageSummary(@CurrentUser() user: RequestUser) {
    return this.aiService.getUsageSummary(user);
  }

  @Get('ai/analytics-overview')
  getAnalyticsOverview(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.aiService.getAnalyticsOverview(user, { businessId, storeId, from, to });
  }

  @Get('ai/customer-intelligence')
  getCustomerIntelligence(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.aiService.getCustomerIntelligence(user, { businessId, storeId });
  }

  @Get('ai/recommendations')
  getRecommendations(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.aiService.getActionableRecommendations(user, { businessId, storeId });
  }

  @Get('ai/daily-summary')
  getDailySummary(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.aiDailySummary.getOrGenerateSummary(user, { businessId, storeId });
  }

  @Post('ai/daily-summary/generate')
  generateDailySummary(
    @CurrentUser() user: RequestUser,
    @Body() body: { businessId?: string; storeId?: string; notify?: boolean },
  ) {
    return this.aiDailySummary.getOrGenerateSummary(user, {
      businessId: body?.businessId,
      storeId: body?.storeId,
      forceRefresh: true,
      notify: body?.notify !== false,
    });
  }

  @Get('ai/daily-summary/settings')
  getDailySummarySettings(@CurrentUser() user: RequestUser) {
    return this.aiDailySummary.getSettings(user);
  }

  @Patch('ai/daily-summary/settings')
  updateDailySummarySettings(
    @CurrentUser() user: RequestUser,
    @Body()
    body: { enabled?: boolean; dashboardNotification?: boolean; emailNotification?: boolean },
  ) {
    return this.aiDailySummary.updateSettings(user, body || {});
  }

  @Post('ai/ask')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  askAdvisor(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      question: string;
      language?: 'en' | 'hi';
      businessId?: string;
      storeId?: string;
      datePreset?: 'today' | '7d' | '30d' | 'mtd' | 'year';
      newConversation?: boolean;
      skipCache?: boolean;
    },
  ) {
    return this.aiService.askAdvisor(user, body);
  }

  @Post('ai/ask/stream')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async askAdvisorStream(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      question: string;
      language?: 'en' | 'hi';
      businessId?: string;
      storeId?: string;
      newConversation?: boolean;
    },
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    await this.aiService.askAdvisorStream(user, body, (chunk) => {
      res.write(chunk);
    });
    res.end();
  }

  @Get('ai/conversations')
  listConversations(@CurrentUser() user: RequestUser) {
    return this.aiService.listConversations(user);
  }

  @Post('ai/conversations/:id/feedback')
  setFeedback(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body('feedback') feedback: 'UP' | 'DOWN',
  ) {
    return this.aiService.setFeedback(user, id, feedback);
  }

  @Post('ai/extract-invoice')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  extractInvoice(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('rawText') rawText?: string,
  ) {
    return this.invoicesService.extractAndStageInvoice(user, file, rawText);
  }

  @Get('notifications')
  listNotifications(@CurrentUser() user: RequestUser) {
    return this.aiService.listNotifications(user);
  }

  @Patch('notifications/:id/read')
  markRead(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.aiService.markNotificationRead(user, id);
  }

  @Get('automation-rules')
  listRules(@CurrentUser() user: RequestUser) {
    return this.aiService.listAutomationRules(user);
  }

  @Post('automation-rules')
  createRule(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.aiService.createAutomationRule(user, body);
  }
}
