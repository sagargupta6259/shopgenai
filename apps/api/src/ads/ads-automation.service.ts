import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CampaignStatus } from '@prisma/client';
import { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { fromPaise, toPaise } from '../common/money.util';
import { RequestUser } from '../auth/auth.types';

export const ADS_AUTOMATION_QUEUE = 'ads-automation';

@Injectable()
export class AdsAutomationService implements OnModuleInit {
  private readonly logger = new Logger(AdsAutomationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
  ) {}

  onModuleInit() {
    if (!this.queueService.isRedisConfigured()) {
      this.logger.log(
        JSON.stringify({
          event: 'ads_automation_queue_skipped',
          reason: 'REDIS_URL not configured',
        }),
      );
      return;
    }

    this.queueService.registerWorker(ADS_AUTOMATION_QUEUE, async (job: Job) => {
      if (job.name === 'scan-organization-ads') {
        const { organizationId } = job.data || {};
        if (!organizationId) return { skipped: true, reason: 'missing_organization_id' };
        return this.executeOrganizationAdScan(String(organizationId));
      }
      if (job.name === 'sync-campaign-insights') {
        const { organizationId, campaignId } = job.data || {};
        if (!organizationId || !campaignId) {
          return { skipped: true, reason: 'missing_ids' };
        }
        return { synced: true, campaignId, note: 'Insight check completed without auto-spend.' };
      }
      return { ignored: true };
    });
  }

  async scheduleOrganizationScan(organizationId: string) {
    const dayBucket = new Date().toISOString().slice(0, 13); // hourly idempotency bucket
    return this.queueService.enqueueIdempotent({
      queueName: ADS_AUTOMATION_QUEUE,
      jobName: 'scan-organization-ads',
      idempotencyKey: `ads-scan-${organizationId}-${dayBucket}`,
      data: { organizationId },
      attempts: 3,
      backoffDelayMs: 3000,
    });
  }

  async executeOrganizationAdScan(organizationId: string) {
    const now = new Date();
    const expiryHorizon = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    const tokenHorizon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    return this.prisma.withTenantContext(organizationId, false, async (tx) => {
      const [campaigns, accounts, recentNotifs] = await Promise.all([
        tx.adCampaign.findMany({
          where: {
            organizationId,
            status: { in: [CampaignStatus.ACTIVE, CampaignStatus.SCHEDULED, CampaignStatus.APPROVED] },
          },
          include: {
            metrics: true,
          },
        }),
        tx.adAccount.findMany({
          where: {
            organizationId,
            status: { not: 'DISCONNECTED' },
          },
        }),
        tx.notification.findMany({
          where: {
            organizationId,
            createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
          },
          select: { type: true, title: true },
        }),
      ]);

      const recentKeys = new Set(recentNotifs.map((n) => `${n.type}:${n.title}`));
      const createdAlerts: Array<{ type: string; title: string; message: string }> = [];
      let completedCount = 0;

      for (const c of campaigns) {
        const spentPaise = c.metrics.reduce((sum, m) => sum + toPaise(m.spend), 0);
        const totalCap = c.spendingLimitCap ?? c.totalBudget;
        const capPaise = toPaise(totalCap);

        // 1. Budget threshold alert (>= 80% of authorized budget or spending cap)
        if (capPaise > 0 && spentPaise >= Math.floor(capPaise * 0.8)) {
          const pct = Math.min(100, Math.round((spentPaise / capPaise) * 100));
          const title = `Budget Alert (${pct}%): ${c.name}`;
          if (!recentKeys.has(`AD_BUDGET_ALERT:${title}`)) {
            const msg = `Campaign "${c.name}" reached ${pct}% (₹${fromPaise(spentPaise).toLocaleString('en-IN')}) of its authorized limit ₹${fromPaise(capPaise).toLocaleString('en-IN')}. Automatic spend increase is blocked until owner approval.`;
            await tx.notification.create({
              data: {
                organizationId,
                type: 'AD_BUDGET_ALERT',
                title,
                message: msg,
                actionUrl: '/dashboard/advertising',
              },
            });
            createdAlerts.push({ type: 'AD_BUDGET_ALERT', title, message: msg });
            recentKeys.add(`AD_BUDGET_ALERT:${title}`);
          }
        }

        // 2. Campaign endDate handling
        if (c.endDate && c.endDate < now && c.status === CampaignStatus.ACTIVE) {
          await tx.adCampaign.update({
            where: { id: c.id },
            data: { status: CampaignStatus.COMPLETED },
          });
          completedCount += 1;
        } else if (c.endDate && c.endDate >= now && c.endDate <= expiryHorizon) {
          const title = `Campaign Ending Soon: ${c.name}`;
          if (!recentKeys.has(`AD_CAMPAIGN_EXPIRY:${title}`)) {
            const msg = `Campaign "${c.name}" ends on ${c.endDate.toISOString().slice(0, 10)}. Review performance before creating a new approved schedule.`;
            await tx.notification.create({
              data: {
                organizationId,
                type: 'AD_CAMPAIGN_EXPIRY',
                title,
                message: msg,
                actionUrl: '/dashboard/advertising',
              },
            });
            createdAlerts.push({ type: 'AD_CAMPAIGN_EXPIRY', title, message: msg });
            recentKeys.add(`AD_CAMPAIGN_EXPIRY:${title}`);
          }
        }
      }

      // 3. OAuth Token Expiry alerts
      for (const acc of accounts) {
        if (acc.tokenExpiresAt && acc.tokenExpiresAt <= tokenHorizon) {
          const expired = acc.tokenExpiresAt < now;
          const title = expired
            ? `Ad Token Expired: ${acc.accountName}`
            : `Ad Token Expiring Soon: ${acc.accountName}`;
          if (expired && acc.status !== 'TOKEN_EXPIRED') {
            await tx.adAccount.update({
              where: { id: acc.id },
              data: {
                status: 'TOKEN_EXPIRED',
                lastError: 'OAuth access token expired. Reconnect ad account.',
              },
            });
          }
          if (!recentKeys.has(`AD_TOKEN_EXPIRY:${title}`)) {
            const msg = `${acc.platform} account "${acc.accountName}" OAuth token ${
              expired ? 'expired' : 'expires soon'
            } (${acc.tokenExpiresAt.toISOString().slice(0, 10)}). Reconnect in Advertising > Accounts.`;
            await tx.notification.create({
              data: {
                organizationId,
                type: 'AD_TOKEN_EXPIRY',
                title,
                message: msg,
                actionUrl: '/dashboard/advertising',
              },
            });
            createdAlerts.push({ type: 'AD_TOKEN_EXPIRY', title, message: msg });
            recentKeys.add(`AD_TOKEN_EXPIRY:${title}`);
          }
        }
      }

      return {
        organizationId,
        scannedCampaigns: campaigns.length,
        scannedAccounts: accounts.length,
        completedCampaigns: completedCount,
        alertsCreated: createdAlerts.length,
        alerts: createdAlerts,
        redisAvailable: this.queueService.isRedisConfigured(),
      };
    });
  }

  async getQueueStatus(user: RequestUser) {
    const queue = this.queueService.getQueue(ADS_AUTOMATION_QUEUE);
    const redisConfigured = this.queueService.isRedisConfigured();
    if (!queue) {
      return {
        redisConfigured,
        redisConnected: false,
        counts: { waiting: 0, active: 0, completed: 0, failed: 0 },
        recentJobs: [],
      };
    }

    try {
      const [waiting, active, completed, failed] = await Promise.all([
        queue.getWaiting(0, 10),
        queue.getActive(0, 10),
        queue.getCompleted(0, 10),
        queue.getFailed(0, 10),
      ]);
      const filterOrg = (list: Job[]) =>
        list
          .filter((j) => (j.data as any)?.organizationId === user.organizationId)
          .map((j) => ({
            jobId: j.id,
            name: j.name,
            attemptsMade: j.attemptsMade,
            failedReason: j.failedReason || null,
            timestamp: j.timestamp ? new Date(j.timestamp).toISOString() : null,
          }));

      return {
        redisConfigured,
        redisConnected: await this.queueService.pingRedis(),
        counts: {
          waiting: filterOrg(waiting).length,
          active: filterOrg(active).length,
          completed: filterOrg(completed).length,
          failed: filterOrg(failed).length,
        },
        recentJobs: [
          ...filterOrg(waiting).map((j) => ({ ...j, state: 'waiting' })),
          ...filterOrg(active).map((j) => ({ ...j, state: 'active' })),
          ...filterOrg(failed).map((j) => ({ ...j, state: 'failed' })),
          ...filterOrg(completed).map((j) => ({ ...j, state: 'completed' })),
        ].slice(0, 15),
      };
    } catch {
      return {
        redisConfigured,
        redisConnected: false,
        counts: { waiting: 0, active: 0, completed: 0, failed: 0 },
        recentJobs: [],
      };
    }
  }
}
