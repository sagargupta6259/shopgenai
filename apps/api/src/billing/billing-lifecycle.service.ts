import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { SubscriptionStatus, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { IntegrationDiagnosticsService } from '../integrations/integrations.service';
import { notifyFounders } from '../common/founder-notify.util';

export const BILLING_LIFECYCLE_QUEUE = 'billing-lifecycle';
export const BILLING_LIFECYCLE_JOB = 'scan-trial-and-renewal-notifications';

@Injectable()
export class BillingLifecycleService implements OnModuleInit {
  private readonly logger = new Logger(BillingLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly queueService?: QueueService,
    @Optional() private readonly integrations?: IntegrationDiagnosticsService,
  ) {}

  async onModuleInit() {
    if (!this.queueService?.isRedisConfigured()) return;

    try {
      this.queueService.registerWorker(BILLING_LIFECYCLE_QUEUE, async () => {
        return this.processLifecycleNotifications();
      });

      const queue = this.queueService.getQueue(BILLING_LIFECYCLE_QUEUE);
      if (queue) {
        await queue.add(
          BILLING_LIFECYCLE_JOB,
          {},
          {
            jobId: 'billing_lifecycle_repeatable_6h',
            repeat: { every: 6 * 3600 * 1000 },
            removeOnComplete: 25,
            removeOnFail: 25,
          },
        );
      }
    } catch (err: any) {
      this.logger.warn(`Billing lifecycle BullMQ init skipped: ${err?.message || 'error'}`);
    }
  }

  async processLifecycleNotifications(nowOverride?: Date) {
    const now = nowOverride || new Date();
    const summary = {
      reminders3d: 0,
      reminders1d: 0,
      trialsExpired: 0,
      renewalReminders3d: 0,
      complimentaryExpired: 0,
    };

    const trialOrgs = await this.prisma.withFounderContext((tx) =>
      tx.organization.findMany({
        where: { subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE },
        include: {
          subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 },
          memberships: {
            where: { role: TenantRole.BUSINESS_OWNER, status: 'ACTIVE' },
            include: { user: { select: { id: true, email: true, fullName: true } } },
            take: 1,
          },
        },
      }),
    );

    for (const org of trialOrgs) {
      const sub = org.subscriptions[0] || null;
      const owner = org.memberships[0]?.user || null;
      const trialEnd = sub?.trialEndDate ?? org.trialEndsAt;
      if (!trialEnd) continue;

      const msLeft = trialEnd.getTime() - now.getTime();
      const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
      const windowStart = org.trialStartsAt || new Date(now.getTime() - 14 * 24 * 3600 * 1000);

      if (msLeft <= 0) {
        const sentNow = await this.prisma.withTenantContext(org.id, false, async (tx) => {
          await tx.organization.update({
            where: { id: org.id },
            data: { subscriptionStatus: SubscriptionStatus.TRIAL_EXPIRED },
          });
          if (sub) {
            await tx.subscription.update({
              where: { id: sub.id },
              data: { status: SubscriptionStatus.TRIAL_EXPIRED },
            });
          }
          const existing = await tx.notification.findFirst({
            where: {
              organizationId: org.id,
              type: 'TRIAL_EXPIRED',
              createdAt: { gte: windowStart },
            },
          });
          if (existing) return false;
          await tx.notification.create({
            data: {
              organizationId: org.id,
              userId: owner?.id ?? null,
              type: 'TRIAL_EXPIRED',
              title: '10-Day Free Trial Expired',
              message:
                'Your 10-day ShopGen AI All Access trial has expired. Subscribe for ₹299/month to continue operations.',
              actionUrl: '/dashboard/subscription',
            },
          });
          return true;
        });
        if (sentNow) {
          summary.trialsExpired += 1;
          await notifyFounders(this.prisma, {
            type: 'FOUNDER_TRIAL_EXPIRED',
            title: 'Customer Free Trial Expired',
            message: `${org.name} reached the end of its 10-day free trial.`,
            actionUrl: '/founder/users',
          });
          if (owner?.email && this.integrations) {
            await this.integrations
              .sendTransactionalEmailIfReady({
                to: owner.email,
                subject: 'Your 10-Day ShopGen AI Free Trial Has Expired',
                html: `<p>Hi ${owner.fullName},</p><p>Your 10-day ShopGen AI free trial has expired. Subscribe for ₹299/month anytime to restore full access — your business data remains safely preserved.</p>`,
                text: `Your 10-day ShopGen AI free trial has expired. Subscribe for Rs 299/month to restore access.`,
              })
              .catch(() => {});
          }
        }
        continue;
      }

      if (daysLeft === 1) {
        const created = await this.createIdempotentNotification(org.id, owner?.id ?? null, 'TRIAL_REMINDER_1D', windowStart, {
          title: 'Final Day of Your Free Trial',
          message:
            'Only 1 day left in your 10-day ShopGen AI trial! Subscribe for ₹299/month to avoid interruption.',
          actionUrl: '/dashboard/subscription',
        });
        if (created) {
          summary.reminders1d += 1;
          if (owner?.email && this.integrations) {
            await this.integrations
              .sendTransactionalEmailIfReady({
                to: owner.email,
                subject: 'Final Day: Your ShopGen AI Free Trial Ends Tomorrow',
                html: `<p>Hi ${owner.fullName},</p><p>Your 10-day ShopGen AI trial ends in 1 day. Activate All Access for ₹299/month.</p>`,
                text: `Your ShopGen AI trial ends in 1 day. Activate for Rs 299/month.`,
              })
              .catch(() => {});
          }
        }
      } else if (daysLeft <= 3 && daysLeft > 1) {
        const created = await this.createIdempotentNotification(org.id, owner?.id ?? null, 'TRIAL_REMINDER_3D', windowStart, {
          title: `${daysLeft} Days Left in Your Free Trial`,
          message: `Your 10-day ShopGen AI trial expires on ${trialEnd.toDateString()}. Upgrade seamlessly for ₹299/month.`,
          actionUrl: '/dashboard/subscription',
        });
        if (created) {
          summary.reminders3d += 1;
          if (owner?.email && this.integrations) {
            await this.integrations
              .sendTransactionalEmailIfReady({
                to: owner.email,
                subject: `${daysLeft} Days Left in Your ShopGen AI Free Trial`,
                html: `<p>Hi ${owner.fullName},</p><p>You have ${daysLeft} days left in your 10-day ShopGen AI free trial. Activate ₹299/month anytime.</p>`,
                text: `You have ${daysLeft} days left in your ShopGen AI trial. Activate Rs 299/month anytime.`,
              })
              .catch(() => {});
          }
        }
      }
    }

    // Check active subscriptions for complimentary expiry & 3-day upcoming renewal
    const soonRenewal = new Date(now.getTime() + 3 * 24 * 3600 * 1000);
    const activeSubs = await this.prisma.withFounderContext((tx) =>
      tx.subscription.findMany({
        where: { status: SubscriptionStatus.ACTIVE },
        include: {
          organization: {
            include: {
              memberships: {
                where: { role: TenantRole.BUSINESS_OWNER, status: 'ACTIVE' },
                include: { user: { select: { id: true, email: true, fullName: true } } },
                take: 1,
              },
            },
          },
        },
      }),
    );

    for (const sub of activeSubs) {
      const owner = sub.organization?.memberships?.[0]?.user || null;

      if (sub.complimentaryExpiresAt && sub.complimentaryExpiresAt <= now) {
        await this.prisma.withTenantContext(sub.organizationId, false, async (tx) => {
          await tx.subscription.update({
            where: { id: sub.id },
            data: { status: SubscriptionStatus.EXPIRED },
          });
          await tx.organization.update({
            where: { id: sub.organizationId },
            data: { subscriptionStatus: SubscriptionStatus.EXPIRED },
          });
          await tx.notification.create({
            data: {
              organizationId: sub.organizationId,
              userId: owner?.id ?? null,
              type: 'COMPLIMENTARY_EXPIRED',
              title: 'Complimentary Access Expired',
              message:
                'Your complimentary ShopGen AI access period has ended. Subscribe for ₹299/month to continue.',
              actionUrl: '/dashboard/subscription',
            },
          });
        });
        summary.complimentaryExpired += 1;
        continue;
      }

      if (
        !sub.complimentaryExpiresAt &&
        sub.currentPeriodEnd &&
        sub.currentPeriodEnd > now &&
        sub.currentPeriodEnd <= soonRenewal
      ) {
        const recentWindow = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
        const created = await this.createIdempotentNotification(
          sub.organizationId,
          owner?.id ?? null,
          'RENEWAL_UPCOMING_3D',
          recentWindow,
          {
            title: 'Upcoming Monthly Renewal (₹299)',
            message: `Your ShopGen AI All Access period ends on ${sub.currentPeriodEnd.toDateString()}. ${
              sub.autoRenewEnabled
                ? 'Auto-renewal (₹299) will be attempted automatically.'
                : 'Renew manually for ₹299/month to continue uninterrupted access.'
            }`,
            actionUrl: '/dashboard/subscription',
          },
        );
        if (created) summary.renewalReminders3d += 1;
      }
    }

    return summary;
  }

  private async createIdempotentNotification(
    organizationId: string,
    userId: string | null,
    type: string,
    since: Date,
    payload: { title: string; message: string; actionUrl: string },
  ): Promise<boolean> {
    return this.prisma.withTenantContext(organizationId, false, async (tx) => {
      const existing = await tx.notification.findFirst({
        where: { organizationId, type, createdAt: { gte: since } },
      });
      if (existing) return false;
      await tx.notification.create({
        data: {
          organizationId,
          userId,
          type,
          title: payload.title,
          message: payload.message,
          actionUrl: payload.actionUrl,
        },
      });
      return true;
    });
  }
}
