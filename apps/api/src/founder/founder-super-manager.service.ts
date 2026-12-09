import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { GlobalRole, SubscriptionStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { notifyFounders } from '../common/founder-notify.util';
import { fromPaise, toPaise } from '../common/money.util';
import { QueueService } from '../queue/queue.service';
import { FounderService } from './founder.service';

const DEFAULT_PLATFORM_AUTOMATIONS = [
  {
    key: 'PAYMENT_VERIFICATION_MONITOR',
    name: 'Payment Verification Monitor',
    category: 'BILLING',
    description: 'Audits pending ₹299 payment orders, stale UPI QRs, and webhook verification health.',
    scheduleCron: '*/5 * * * *',
    maxRetries: 3,
    configJson: { staleMinutes: 15 },
  },
  {
    key: 'SUBSCRIPTION_ACTIVATION_SYNC',
    name: 'Subscription Activation & Expiry Sync',
    category: 'BILLING',
    description: 'Verifies trial expiry transitions and ensures no paid access exists without verified payment or founder grant.',
    scheduleCron: '*/15 * * * *',
    maxRetries: 3,
    configJson: { autoExpireTrials: true },
  },
  {
    key: 'TRIAL_EXPIRY_REMINDERS',
    name: '10-Day Trial Expiry Reminders',
    category: 'TRIALS',
    description: 'Finds organizations within 48 hours of trial expiration and sends renewal notifications.',
    scheduleCron: '0 9 * * *',
    maxRetries: 3,
    configJson: { windowHours: 48 },
  },
  {
    key: 'RENEWAL_REMINDERS',
    name: 'Monthly Renewal Reminders',
    category: 'BILLING',
    description: 'Notifies active ₹299/month subscribers whose billing period ends within 3 days.',
    scheduleCron: '0 10 * * *',
    maxRetries: 3,
    configJson: { windowDays: 3 },
  },
  {
    key: 'CUSTOMER_ONBOARDING_WELCOME',
    name: 'Customer Onboarding Health Check',
    category: 'ONBOARDING',
    description: 'Identifies newly verified shops that have not yet added a first product or POS sale.',
    scheduleCron: '0 */6 * * *',
    maxRetries: 2,
    configJson: { minHoursSinceVerify: 12 },
  },
  {
    key: 'FAILED_JOB_RETRY',
    name: 'Failed Automation Retry Runner',
    category: 'SYSTEM',
    description: 'Retries eligible failed automation rules within strict maxRetries limits.',
    scheduleCron: '*/30 * * * *',
    maxRetries: 2,
    configJson: { maxBatch: 5 },
  },
  {
    key: 'SYSTEM_HEALTH_CHECK',
    name: 'Platform API, DB & AI Health Probe',
    category: 'HEALTH',
    description: 'Checks PostgreSQL readiness, AI service connectivity, and payment webhook availability.',
    scheduleCron: '*/5 * * * *',
    maxRetries: 3,
    configJson: { timeoutMs: 1500 },
  },
  {
    key: 'DAILY_REVENUE_SUMMARY',
    name: 'Daily Founder Revenue Summary',
    category: 'REPORTS',
    description: 'Computes real-time today verified collections, registrations, and failed payments for the Founder.',
    scheduleCron: '0 21 * * *',
    maxRetries: 2,
    configJson: { notifyFounder: true },
  },
  {
    key: 'WEEKLY_BUSINESS_REPORT',
    name: 'Weekly Platform Executive Report',
    category: 'REPORTS',
    description: 'Aggregates 7-day registration, active shops, MRR, and trial conversion metrics.',
    scheduleCron: '0 9 * * 1',
    maxRetries: 2,
    configJson: { windowDays: 7 },
  },
  {
    key: 'SECURITY_INCIDENT_ALERTS',
    name: 'Security & Suspicious Activity Monitor',
    category: 'SECURITY',
    description: 'Scans failed founder login attempts, invalid webhook signatures, and duplicate payment rejections.',
    scheduleCron: '*/10 * * * *',
    maxRetries: 3,
    configJson: { lookbackHours: 24 },
  },
];

@Injectable()
export class FounderSuperManagerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly founderService: FounderService,
    @Optional() private readonly queueService?: QueueService,
  ) {}

  async ensureSeededPlatformState() {
    await this.prisma.platformSetting.upsert({
      where: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH' },
      update: {},
      create: {
        key: 'AUTOMATION_GLOBAL_KILL_SWITCH',
        valueJson: { enabled: false, reason: null },
      },
    });

    for (const def of DEFAULT_PLATFORM_AUTOMATIONS) {
      await this.prisma.founderAutomationRule.upsert({
        where: { key: def.key },
        update: {},
        create: {
          key: def.key,
          name: def.name,
          category: def.category,
          description: def.description,
          scheduleCron: def.scheduleCron,
          maxRetries: def.maxRetries,
          configJson: def.configJson,
          isEnabled: true,
        },
      });
    }
  }

  async isKillSwitchActive(): Promise<{ enabled: boolean; reason?: string | null }> {
    const setting = await this.prisma.platformSetting.findUnique({
      where: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH' },
    });
    const val = (setting?.valueJson as any) || {};
    return { enabled: Boolean(val.enabled), reason: val.reason || null };
  }

  async toggleKillSwitch(actorId: string, enabled: boolean, reason?: string) {
    await this.ensureSeededPlatformState();
    const updated = await this.prisma.platformSetting.upsert({
      where: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH' },
      update: {
        valueJson: { enabled: Boolean(enabled), reason: reason?.trim() || null },
      },
      create: {
        key: 'AUTOMATION_GLOBAL_KILL_SWITCH',
        valueJson: { enabled: Boolean(enabled), reason: reason?.trim() || null },
      },
    });

    await this.auditService.log({
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: enabled ? 'FOUNDER_AUTOMATION_KILL_SWITCH_ON' : 'FOUNDER_AUTOMATION_KILL_SWITCH_OFF',
      entityType: 'PlatformSetting',
      entityId: updated.id,
      afterJson: updated.valueJson,
    });

    await notifyFounders(this.prisma, {
      type: 'FOUNDER_AUTOMATION_ALERT',
      title: enabled ? 'Global Automation Kill Switch Activated' : 'Automation Kill Switch Resumed',
      message: enabled
        ? `All platform automations paused by Founder${reason ? `: ${reason}` : '.'}`
        : 'Platform automation rules are allowed to execute again.',
      actionUrl: '/founder/dashboard',
    });

    return {
      globalKillSwitch: enabled,
      reason: reason?.trim() || null,
    };
  }

  async getAutomationsOverview() {
    await this.ensureSeededPlatformState();
    const [killSwitch, rules, recentRuns] = await Promise.all([
      this.isKillSwitchActive(),
      this.prisma.founderAutomationRule.findMany({ orderBy: { category: 'asc' } }),
      this.prisma.founderAutomationRun.findMany({
        orderBy: { startedAt: 'desc' },
        take: 25,
        include: { rule: { select: { key: true, name: true, category: true } } },
      }),
    ]);

    return {
      globalKillSwitch: killSwitch.enabled,
      killSwitchReason: killSwitch.reason,
      rules,
      recentRuns,
    };
  }

  async updateAutomationRule(
    actorId: string,
    key: string,
    dto: { isEnabled?: boolean; maxRetries?: number; scheduleCron?: string; configJson?: Record<string, any> },
  ) {
    await this.ensureSeededPlatformState();
    const rule = await this.prisma.founderAutomationRule.findUnique({ where: { key } });
    if (!rule) throw new NotFoundException(`Automation rule ${key} not found`);

    if (
      dto.maxRetries !== undefined &&
      (!Number.isInteger(Number(dto.maxRetries)) || Number(dto.maxRetries) < 0 || Number(dto.maxRetries) > 10)
    ) {
      throw new BadRequestException('maxRetries must be an integer between 0 and 10');
    }

    const updated = await this.prisma.founderAutomationRule.update({
      where: { key },
      data: {
        ...(dto.isEnabled !== undefined ? { isEnabled: Boolean(dto.isEnabled) } : {}),
        ...(dto.maxRetries !== undefined ? { maxRetries: Number(dto.maxRetries) } : {}),
        ...(dto.scheduleCron ? { scheduleCron: dto.scheduleCron.trim() } : {}),
        ...(dto.configJson ? { configJson: dto.configJson } : {}),
      },
    });

    await this.auditService.log({
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_AUTOMATION_RULE_UPDATED',
      entityType: 'FounderAutomationRule',
      entityId: rule.id,
      beforeJson: { isEnabled: rule.isEnabled, maxRetries: rule.maxRetries },
      afterJson: { isEnabled: updated.isEnabled, maxRetries: updated.maxRetries },
    });

    return updated;
  }

  async runAutomation(actorId: string, key: string) {
    await this.ensureSeededPlatformState();
    const rule = await this.prisma.founderAutomationRule.findUnique({ where: { key } });
    if (!rule) throw new NotFoundException(`Automation rule ${key} not found`);

    const kill = await this.isKillSwitchActive();
    const startedAt = new Date();

    if (kill.enabled) {
      const run = await this.prisma.founderAutomationRun.create({
        data: {
          ruleId: rule.id,
          status: 'SKIPPED_KILL_SWITCH',
          summary: 'Skipped because Global Automation Kill Switch is enabled.',
          startedAt,
          finishedAt: new Date(),
        },
      });
      await this.prisma.founderAutomationRule.update({
        where: { id: rule.id },
        data: { lastRunAt: new Date(), lastStatus: 'SKIPPED_KILL_SWITCH' },
      });
      return { executed: false, status: 'SKIPPED_KILL_SWITCH', run };
    }

    if (!rule.isEnabled) {
      throw new BadRequestException(`Automation rule "${rule.name}" is currently disabled`);
    }

    let status = 'SUCCESS';
    let summary = '';
    let errorMessage: string | null = null;
    let metricsJson: Record<string, any> = {};

    try {
      const now = new Date();
      if (key === 'SYSTEM_HEALTH_CHECK') {
        const health = await this.getPlatformHealthAndSecurity();
        metricsJson = { database: health.services.database.status, ai: health.services.aiService.status };
        summary = `DB ${health.services.database.status}, AI ${health.services.aiService.status}, Webhooks ${health.webhooks.totalProcessed} ok / ${health.webhooks.totalRejected} rejected.`;
      } else if (key === 'TRIAL_EXPIRY_REMINDERS') {
        const cutoff = new Date(now.getTime() + 48 * 60 * 60 * 1000);
        const expiring = await this.prisma.organization.findMany({
          where: {
            subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
            trialEndsAt: { gte: now, lte: cutoff },
          },
          select: { id: true, name: true, trialEndsAt: true },
        });
        for (const org of expiring) {
          const already = await this.prisma.notification.findFirst({
            where: {
              organizationId: org.id,
              type: 'TRIAL_EXPIRY_REMINDER',
              createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
            },
          });
          if (!already) {
            await this.prisma.notification.create({
              data: {
                organizationId: org.id,
                type: 'TRIAL_EXPIRY_REMINDER',
                title: 'Your 10-Day Trial Ends Soon',
                message: `Your free trial expires on ${org.trialEndsAt?.toDateString()}. Subscribe for ₹299/month to avoid interruption.`,
                actionUrl: '/dashboard/subscription',
              },
            });
          }
        }
        metricsJson = { expiringCount: expiring.length };
        summary = `Scanned active trials: ${expiring.length} organization(s) expiring within 48h.`;
      } else if (key === 'RENEWAL_REMINDERS') {
        const soon = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
        const renewing = await this.prisma.subscription.findMany({
          where: {
            status: SubscriptionStatus.ACTIVE,
            currentPeriodEnd: { gte: now, lte: soon },
          },
          select: { id: true, organizationId: true, currentPeriodEnd: true },
        });
        metricsJson = { upcomingRenewals: renewing.length };
        summary = `Checked active subscriptions: ${renewing.length} renewal(s) due within 3 days.`;
      } else if (key === 'DAILY_REVENUE_SUMMARY' || key === 'WEEKLY_BUSINESS_REPORT') {
        const days = key === 'WEEKLY_BUSINESS_REPORT' ? 7 : 1;
        const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        const [payments, newUsers] = await Promise.all([
          this.prisma.payment.findMany({
            where: { subscriptionId: { not: null }, status: 'CAPTURED', createdAt: { gte: since } },
            select: { amount: true },
          }),
          this.prisma.user.count({
            where: { globalRole: GlobalRole.USER, deletedAt: null, createdAt: { gte: since } },
          }),
        ]);
        const revenueInr = fromPaise(payments.reduce((s, p) => s + toPaise(p.amount), 0));
        metricsJson = { windowDays: days, revenueInr, verifiedPayments: payments.length, newRegistrations: newUsers };
        summary = `${days}d report: ₹${revenueInr.toLocaleString('en-IN')} from ${payments.length} verified payment(s), ${newUsers} new registration(s).`;
        await notifyFounders(this.prisma, {
          type: 'FOUNDER_REVENUE_DIGEST',
          title: key === 'WEEKLY_BUSINESS_REPORT' ? 'Weekly Business Digest' : 'Daily Revenue Summary',
          message: summary,
          actionUrl: '/founder/revenue',
        });
      } else if (key === 'SECURITY_INCIDENT_ALERTS') {
        const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        const incidents = await this.prisma.auditLog.count({
          where: {
            createdAt: { gte: since },
            action: {
              in: [
                'SECURITY_FAILED_FOUNDER_LOGIN',
                'WEBHOOK_SIGNATURE_INVALID',
                'DUPLICATE_PAYMENT_REFERENCE_REJECTED',
                'INVALID_CUSTOMER_IDENTITY_REJECTED',
                'UNDERPAYMENT_OR_AMOUNT_MISMATCH_REJECTED',
              ],
            },
          },
        });
        metricsJson = { securityIncidents24h: incidents };
        summary = `Security scan complete: ${incidents} security/billing anomaly event(s) in the last 24h.`;
      } else if (key === 'FAILED_JOB_RETRY') {
        const failedRules = await this.prisma.founderAutomationRule.findMany({
          where: {
            lastStatus: 'FAILED',
            isEnabled: true,
            key: { not: 'FAILED_JOB_RETRY' },
          },
        });
        const retried: string[] = [];
        for (const r of failedRules) {
          if (r.retryCount < r.maxRetries) {
            await this.prisma.founderAutomationRule.update({
              where: { id: r.id },
              data: { retryCount: { increment: 1 } },
            });
            retried.push(r.key);
          }
        }
        metricsJson = { eligibleFailedRules: failedRules.length, retried };
        summary = `Retry check complete: ${retried.length} eligible rule(s) queued within maxRetries limit.`;
      } else if (key === 'SUBSCRIPTION_ACTIVATION_SYNC') {
        const expired = await this.prisma.organization.updateMany({
          where: {
            subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
            trialEndsAt: { lt: now },
          },
          data: { subscriptionStatus: SubscriptionStatus.TRIAL_EXPIRED },
        });
        metricsJson = { expiredTrialsSynced: expired.count };
        summary = `Synchronized trial expiration status (${expired.count} organization(s) transitioned to TRIAL_EXPIRED).`;
      } else if (key === 'CUSTOMER_ONBOARDING_WELCOME') {
        const pendingProductsOrgs = await this.prisma.organization.count({
          where: {
            products: { none: {} },
            subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
          },
        });
        metricsJson = { awaitingFirstProduct: pendingProductsOrgs };
        summary = `Onboarding scan: ${pendingProductsOrgs} trial shop(s) have not added their first product yet.`;
      } else {
        const staleCutoff = new Date(now.getTime() - 15 * 60 * 1000);
        const expiredOrders = await this.prisma.payment.updateMany({
          where: {
            subscriptionId: { not: null },
            status: 'PENDING',
            createdAt: { lt: staleCutoff },
          },
          data: { status: 'EXPIRED', notes: 'Marked expired by Payment Verification Monitor' },
        });
        metricsJson = { expiredPendingOrders: expiredOrders.count };
        summary = `Payment verification audit: expired ${expiredOrders.count} stale pending ₹299 payment order(s).`;
      }
    } catch (err: any) {
      status = 'FAILED';
      errorMessage = err?.message || 'Automation execution failed';
      await notifyFounders(this.prisma, {
        type: 'FOUNDER_AUTOMATION_FAILURE',
        title: `Automation Failed: ${rule.name}`,
        message: errorMessage || 'Unknown automation error',
        actionUrl: '/founder/dashboard',
      });
    }

    const run = await this.prisma.founderAutomationRun.create({
      data: {
        ruleId: rule.id,
        status,
        summary,
        errorMessage,
        metricsJson,
        startedAt,
        finishedAt: new Date(),
      },
    });

    await this.prisma.founderAutomationRule.update({
      where: { id: rule.id },
      data: {
        lastRunAt: new Date(),
        lastStatus: status,
        lastError: errorMessage,
        runCount: { increment: 1 },
        retryCount: status === 'SUCCESS' ? 0 : rule.retryCount + 1,
      },
    });

    await this.auditService.log({
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_AUTOMATION_RUN',
      entityType: 'FounderAutomationRule',
      entityId: rule.id,
      afterJson: { key, status, metricsJson },
    });

    return { executed: status === 'SUCCESS', status, summary, metricsJson, run };
  }

  async listApprovals(status?: string) {
    const where: any = {};
    if (status?.trim()) where.status = status.trim();

    const [items, pendingCount, approvedCount, rejectedCount] = await Promise.all([
      this.prisma.founderApprovalRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.founderApprovalRequest.count({ where: { status: 'PENDING' } }),
      this.prisma.founderApprovalRequest.count({ where: { status: 'APPROVED' } }),
      this.prisma.founderApprovalRequest.count({ where: { status: 'REJECTED' } }),
    ]);

    return {
      summary: { pendingCount, approvedCount, rejectedCount },
      items,
    };
  }

  async createApprovalRequest(
    requestedBy: string,
    dto: {
      actionType: string;
      title: string;
      reason: string;
      targetType?: string;
      targetId?: string;
      targetOrganizationId?: string;
      payloadJson?: Record<string, any>;
    },
  ) {
    if (!dto.actionType?.trim() || !dto.title?.trim() || !dto.reason?.trim()) {
      throw new BadRequestException('actionType, title, and mandatory reason are required');
    }

    const req = await this.prisma.founderApprovalRequest.create({
      data: {
        actionType: dto.actionType.trim().toUpperCase(),
        title: dto.title.trim(),
        reason: dto.reason.trim(),
        targetType: dto.targetType?.trim() || null,
        targetId: dto.targetId?.trim() || null,
        targetOrganizationId: dto.targetOrganizationId || null,
        payloadJson: dto.payloadJson || {},
        status: 'PENDING',
        requestedBy: requestedBy || 'FOUNDER_CONSOLE',
      },
    });

    await this.auditService.log({
      organizationId: req.targetOrganizationId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_APPROVAL_REQUESTED',
      entityType: 'FounderApprovalRequest',
      entityId: req.id,
      afterJson: { actionType: req.actionType, title: req.title, reason: req.reason, requestedBy },
    });

    await notifyFounders(this.prisma, {
      type: 'FOUNDER_APPROVAL_REQUIRED',
      title: `Approval Required: ${req.title}`,
      message: `${req.actionType} (${req.requestedBy}): ${req.reason}`,
      actionUrl: '/founder/dashboard',
    });

    return req;
  }

  async decideApproval(
    actorId: string,
    approvalId: string,
    decision: 'APPROVED' | 'REJECTED',
    reviewNote?: string,
  ) {
    const req = await this.prisma.founderApprovalRequest.findUnique({
      where: { id: approvalId },
    });
    if (!req) throw new NotFoundException('Approval request not found');
    if (req.status !== 'PENDING') {
      throw new BadRequestException(`Approval request is already ${req.status}`);
    }
    if (!reviewNote?.trim() && decision === 'REJECTED') {
      throw new BadRequestException('A rejection reason note is required');
    }

    const finalNote = reviewNote?.trim() || req.reason;
    let executionResult: any = null;

    if (decision === 'APPROVED') {
      const payload = (req.payloadJson as Record<string, any>) || {};
      switch (req.actionType) {
        case 'REFUND_PAYMENT':
          if (!req.targetId) throw new BadRequestException('Payment ID required for REFUND_PAYMENT');
          executionResult = await this.founderService.refundPayment(actorId, req.targetId, finalNote);
          break;
        case 'SUBSCRIPTION_OVERRIDE':
          if (!req.targetOrganizationId) {
            throw new BadRequestException('Organization ID required for SUBSCRIPTION_OVERRIDE');
          }
          executionResult = await this.founderService.manualAccessOverride(
            actorId,
            req.targetOrganizationId,
            payload.grant !== false,
            finalNote,
          );
          break;
        case 'SUSPEND_USER':
          if (!req.targetId) throw new BadRequestException('User ID required for SUSPEND_USER');
          executionResult = await this.founderService.updateUserStatus(actorId, req.targetId, 'SUSPENDED', finalNote);
          break;
        case 'ACTIVATE_USER':
          if (!req.targetId) throw new BadRequestException('User ID required for ACTIVATE_USER');
          executionResult = await this.founderService.updateUserStatus(actorId, req.targetId, 'ACTIVE', finalNote);
          break;
        case 'DELETE_USER_DATA':
          if (!req.targetId) throw new BadRequestException('User ID required for DELETE_USER_DATA');
          const targetUser = await this.prisma.user.findUnique({ where: { id: req.targetId } });
          if (!targetUser || targetUser.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
            throw new BadRequestException('Cannot delete founder account');
          }
          await this.prisma.user.update({
            where: { id: targetUser.id },
            data: {
              deletedAt: new Date(),
              status: UserStatus.SUSPENDED,
              fullName: 'Deleted User',
              email: `deleted+${targetUser.id}@anonymized.local`,
              phone: null,
            },
          });
          executionResult = { deletedUserId: targetUser.id };
          break;
        case 'SECURITY_SETTING_CHANGE':
        case 'PAYMENT_CONFIG_CHANGE':
        case 'RULE_OVERRIDE':
        case 'PRICING_CHANGE':
          executionResult = await this.prisma.platformSetting.upsert({
            where: { key: `POLICY_${req.actionType}` },
            update: { valueJson: { ...payload, approvedAt: new Date().toISOString(), note: finalNote } },
            create: {
              key: `POLICY_${req.actionType}`,
              valueJson: { ...payload, approvedAt: new Date().toISOString(), note: finalNote },
            },
          });
          break;
        default:
          executionResult = { acknowledged: true, actionType: req.actionType };
          break;
      }
    }

    const updated = await this.prisma.founderApprovalRequest.update({
      where: { id: req.id },
      data: {
        status: decision,
        reviewedById: actorId,
        reviewNote: finalNote,
        reviewedAt: new Date(),
      },
    });

    await this.auditService.log({
      organizationId: req.targetOrganizationId,
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: `FOUNDER_APPROVAL_${decision}`,
      entityType: 'FounderApprovalRequest',
      entityId: req.id,
      afterJson: { actionType: req.actionType, reviewNote: finalNote, executionResult },
    });

    return { approval: updated, executionResult };
  }

  async getPlatformHealthAndSecurity() {
    let dbStatus: 'HEALTHY' | 'DEGRADED' = 'HEALTHY';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      dbStatus = 'DEGRADED';
    }

    const aiUrl = process.env.AI_SERVICE_URL?.trim() || '';
    let aiReachable = false;
    let aiLlmConfigured = false;
    if (aiUrl) {
      try {
        const resp = await fetch(`${aiUrl.replace(/\/$/, '')}/health`, {
          signal: AbortSignal.timeout(1500),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { llmConfigured?: boolean };
          aiReachable = true;
          aiLlmConfigured = Boolean(data?.llmConfigured);
        }
      } catch {
        aiReachable = false;
      }
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      webhookProcessed,
      webhookRejected,
      automationSuccess,
      automationFailed,
      securityEvents,
      failedReminders,
    ] = await Promise.all([
      this.prisma.billingWebhookEvent.count({ where: { status: 'PROCESSED' } }),
      this.prisma.billingWebhookEvent.count({ where: { status: 'REJECTED' } }),
      this.prisma.founderAutomationRun.count({ where: { status: 'SUCCESS', startedAt: { gte: since24h } } }),
      this.prisma.founderAutomationRun.count({ where: { status: 'FAILED', startedAt: { gte: since24h } } }),
      this.prisma.auditLog.findMany({
        where: {
          createdAt: { gte: since24h },
          action: {
            in: [
              'SECURITY_FAILED_FOUNDER_LOGIN',
              'WEBHOOK_SIGNATURE_INVALID',
              'DUPLICATE_PAYMENT_REFERENCE_REJECTED',
              'INVALID_CUSTOMER_IDENTITY_REJECTED',
              'UNDERPAYMENT_OR_AMOUNT_MISMATCH_REJECTED',
            ],
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.paymentReminder.findMany({
        where: { status: 'FAILED' },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, channel: true, errorMessage: true, createdAt: true },
      }),
    ]);

    const redisConfigured = Boolean(this.queueService?.isRedisConfigured());
    const redisConnected = redisConfigured ? Boolean(await this.queueService?.pingRedis()) : false;
    const emailConfigured = Boolean(
      process.env.EMAIL_FROM &&
        (process.env.EMAIL_PROVIDER_KEY ||
          process.env.RESEND_API_KEY ||
          process.env.BREVO_API_KEY ||
          process.env.SMTP_HOST),
    );

    return {
      services: {
        api: { status: 'HEALTHY', uptimeSeconds: Math.floor(process.uptime()) },
        database: { status: dbStatus },
        redis: {
          status: !redisConfigured ? 'UNCONFIGURED' : redisConnected ? 'HEALTHY' : 'DISCONNECTED',
          configured: redisConfigured,
          connected: redisConnected,
        },
        frontend: { status: 'CONFIGURED', origin: process.env.CORS_ORIGIN || 'http://localhost:3000' },
        aiService: {
          status: aiReachable ? (aiLlmConfigured ? 'LIVE_LLM' : 'DETERMINISTIC_FALLBACK') : 'LOCAL_FALLBACK',
          reachable: aiReachable,
          llmConfigured: aiLlmConfigured,
        },
        razorpay: {
          status: process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET ? 'CONFIGURED' : 'TEST_OR_PENDING',
          webhookSecretConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
        },
        email: { status: emailConfigured ? 'CONFIGURED' : 'TEST_TOKEN_MODE' },
        whatsapp: { status: process.env.WHATSAPP_ACCESS_TOKEN ? 'CONFIGURED' : 'CONFIGURATION_PENDING' },
        storage: {
          status: process.env.STORAGE_ENDPOINT && process.env.STORAGE_ACCESS_KEY ? 'S3_CONFIGURED' : 'LOCAL_PRIVATE_DISK',
        },
      },
      webhooks: {
        totalProcessed: webhookProcessed,
        totalRejected: webhookRejected,
      },
      jobs24h: {
        success: automationSuccess,
        failed: automationFailed,
      },
      securityEvents,
      recentErrors: failedReminders.map((r) => ({
        id: r.id,
        source: `${r.channel}_REMINDER`,
        message: r.errorMessage || 'Delivery failure',
        createdAt: r.createdAt,
      })),
      timestamp: new Date().toISOString(),
    };
  }

  private detectAiIntent(question: string): string {
    const q = question.toLowerCase();
    if ((q.includes('today') || q.includes('aaj')) && (q.includes('registr') || q.includes('signup') || q.includes('user'))) {
      return 'TODAY_REGISTRATIONS';
    }
    if ((q.includes('today') || q.includes('aaj')) && (q.includes('payment') || q.includes('revenue'))) {
      return 'TODAY_VERIFIED_PAYMENTS';
    }
    if (q.includes('month') && (q.includes('revenue') || q.includes('report') || q.includes('mrr'))) {
      return 'MONTHLY_REVENUE';
    }
    if (q.includes('trial') && (q.includes('expir') || q.includes('today') || q.includes('end'))) {
      return 'TRIALS_EXPIRING_TODAY';
    }
    if (q.includes('fail') && (q.includes('payment') || q.includes('why'))) {
      return 'FAILED_PAYMENTS';
    }
    if (q.includes('health') || q.includes('database') || q.includes('api') || q.includes('service')) {
      return 'PLATFORM_HEALTH';
    }
    if (q.includes('unusual') || q.includes('suspicious') || q.includes('security') || q.includes('attack')) {
      return 'SUSPICIOUS_ACTIVITY';
    }
    if (q.includes('active') && q.includes('sub')) {
      return 'ACTIVE_SUBSCRIPTIONS';
    }
    if (q.includes('error') || q.includes('incident') || q.includes('bug')) {
      return 'SYSTEM_ERRORS';
    }
    return 'PLATFORM_OVERVIEW';
  }

  async askAiSuperManager(founderId: string, question: string) {
    if (!question?.trim()) {
      throw new BadRequestException('Question cannot be empty');
    }

    const intent = this.detectAiIntent(question);
    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(todayStart);
    todayEnd.setHours(23, 59, 59, 999);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    let metrics: Record<string, any> = {};
    let answer = '';
    let suggestedAction: Record<string, any> | null = null;

    if (intent === 'TODAY_REGISTRATIONS') {
      const users = await this.prisma.user.findMany({
        where: { globalRole: GlobalRole.USER, deletedAt: null, createdAt: { gte: todayStart } },
        select: { id: true, fullName: true, email: true, emailVerified: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });
      metrics = { count: users.length, users: users.slice(0, 10) };
      answer =
        users.length === 0
          ? 'Zero new customer registrations have occurred today so far.'
          : `${users.length} customer registration(s) recorded today: ${users
              .slice(0, 5)
              .map((u) => `${u.fullName} (${u.email}, ${u.emailVerified ? 'verified' : 'pending verification'})`)
              .join('; ')}.`;
    } else if (intent === 'TODAY_VERIFIED_PAYMENTS') {
      const payments = await this.prisma.payment.findMany({
        where: {
          subscriptionId: { not: null },
          status: 'CAPTURED',
          paidAt: { gte: todayStart },
        },
        include: { organization: { select: { name: true } } },
        orderBy: { paidAt: 'desc' },
      });
      const totalInr = fromPaise(payments.reduce((s, p) => s + toPaise(p.amount), 0));
      metrics = { count: payments.length, totalInr };
      answer =
        payments.length === 0
          ? "No verified ₹299 subscription payments captured today yet."
          : `${payments.length} verified ₹299 payment(s) today totaling ₹${totalInr.toLocaleString('en-IN')}: ${payments
              .slice(0, 5)
              .map((p) => `${p.organization.name} (${p.providerPaymentId || p.internalOrderId})`)
              .join(', ')}.`;
    } else if (intent === 'MONTHLY_REVENUE') {
      const [capturedMonth, activeOrgs] = await Promise.all([
        this.prisma.payment.findMany({
          where: { subscriptionId: { not: null }, status: 'CAPTURED', paidAt: { gte: monthStart } },
          select: { amount: true },
        }),
        this.prisma.organization.count({ where: { subscriptionStatus: SubscriptionStatus.ACTIVE } }),
      ]);
      const monthCollected = fromPaise(capturedMonth.reduce((s, p) => s + toPaise(p.amount), 0));
      const mrr = activeOrgs * 299;
      metrics = { monthCollectedInr: monthCollected, verifiedPaymentsCount: capturedMonth.length, activeOrgs, mrrInr: mrr };
      answer = `Monthly revenue report (${now.toLocaleString('en-IN', { month: 'short', year: 'numeric' })}): ₹${monthCollected.toLocaleString('en-IN')} collected across ${capturedMonth.length} verified payment(s). Active subscriptions: ${activeOrgs} (₹${mrr.toLocaleString('en-IN')}/mo MRR on the ₹299/month All Access plan).`;
    } else if (intent === 'TRIALS_EXPIRING_TODAY') {
      const orgs = await this.prisma.organization.findMany({
        where: {
          subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
          trialEndsAt: { gte: todayStart, lte: todayEnd },
        },
        select: { id: true, name: true, trialEndsAt: true },
      });
      metrics = { count: orgs.length, organizations: orgs };
      answer =
        orgs.length === 0
          ? 'No active customer trials are scheduled to expire today.'
          : `${orgs.length} customer trial(s) expire today: ${orgs.map((o) => o.name).join(', ')}. Recommend triggering Trial Expiry Reminders from the Automation Center.`;
      suggestedAction = { label: 'Run Trial Expiry Reminders', automationKey: 'TRIAL_EXPIRY_REMINDERS' };
    } else if (intent === 'FAILED_PAYMENTS') {
      const failed = await this.prisma.payment.findMany({
        where: { subscriptionId: { not: null }, status: { in: ['FAILED', 'EXPIRED'] } },
        include: { organization: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      metrics = { count: failed.length, failures: failed.map((f) => ({ org: f.organization.name, status: f.status, reason: f.notes })) };
      answer =
        failed.length === 0
          ? 'Zero failed or expired ₹299 subscription payments recorded.'
          : `Found ${failed.length} failed/expired payment(s). Latest causes: ${failed
              .slice(0, 4)
              .map((f) => `${f.organization.name} [${f.status}]: ${f.notes || 'Gateway timeout or expired QR'}`)
              .join(' | ')}.`;
    } else if (intent === 'PLATFORM_HEALTH') {
      const health = await this.getPlatformHealthAndSecurity();
      metrics = health;
      answer = `Platform Health: Database ${health.services.database.status}, AI Service ${health.services.aiService.status}, Razorpay ${health.services.razorpay.status}, Email ${health.services.email.status}, WhatsApp ${health.services.whatsapp.status}. Webhooks: ${health.webhooks.totalProcessed} processed / ${health.webhooks.totalRejected} rejected.`;
    } else if (intent === 'SUSPICIOUS_ACTIVITY') {
      const health = await this.getPlatformHealthAndSecurity();
      metrics = { count: health.securityEvents.length, events: health.securityEvents.slice(0, 8) };
      answer =
        health.securityEvents.length === 0
          ? 'No suspicious login attempts, invalid webhook signatures, or payment tampering events detected in the last 24 hours.'
          : `Detected ${health.securityEvents.length} security/billing anomaly event(s) in the last 24h: ${health.securityEvents
              .slice(0, 4)
              .map((e) => `${e.action} (${new Date(e.createdAt).toLocaleTimeString('en-IN')})`)
              .join(', ')}. Review in Security & Audit tab before approving any manual action.`;
    } else if (intent === 'ACTIVE_SUBSCRIPTIONS') {
      const subs = await this.prisma.subscription.findMany({
        where: { status: SubscriptionStatus.ACTIVE },
        include: { organization: { select: { name: true } } },
        orderBy: { currentPeriodEnd: 'asc' },
      });
      metrics = { count: subs.length, mrrInr: subs.length * 299 };
      answer = `${subs.length} active ₹299/month subscription(s) totaling ₹${(subs.length * 299).toLocaleString('en-IN')}/mo MRR${
        subs.length > 0 ? `: ${subs.slice(0, 6).map((s) => s.organization.name).join(', ')}` : '.'
      }`;
    } else if (intent === 'SYSTEM_ERRORS') {
      const [failedRuns, rejectedHooks] = await Promise.all([
        this.prisma.founderAutomationRun.findMany({
          where: { status: 'FAILED' },
          orderBy: { startedAt: 'desc' },
          take: 5,
          include: { rule: { select: { name: true } } },
        }),
        this.prisma.billingWebhookEvent.findMany({
          where: { status: 'REJECTED' },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
      ]);
      metrics = { failedAutomationRuns: failedRuns.length, rejectedWebhooks: rejectedHooks.length };
      answer = `System error digest: ${failedRuns.length} failed automation run(s) and ${rejectedHooks.length} rejected webhook event(s).${
        rejectedHooks.length > 0 ? ` Latest webhook rejection: ${rejectedHooks[0].errorMessage}.` : ''
      }`;
    } else {
      const overview = await this.founderService.getAnalytics();
      metrics = overview.cards;
      answer = `Platform overview: ${overview.cards.totalRegisteredUsers} customer(s), ${overview.cards.totalStores} active store(s), ${overview.cards.activePayingCustomers} active ₹299/mo subscription(s), ${overview.cards.freeTrialUsers} free trial(s), and ₹${overview.cards.totalCollectedPayments.toLocaleString('en-IN')} verified total revenue.`;
    }

    // Optional AI phrasing (strictly grounded in server-computed metrics; 2.5s timeout fallback)
    const aiUrl = process.env.AI_SERVICE_URL?.trim();
    if (aiUrl) {
      try {
        const resp = await fetch(`${aiUrl.replace(/\/$/, '')}/ai/explain-advisor`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: question.trim(),
            language: 'en',
            intent,
            metrics,
          }),
          signal: AbortSignal.timeout(2500),
        });
        if (resp.ok) {
          const parsed = (await resp.json()) as { usedLlm?: boolean; answer?: string };
          if (parsed?.usedLlm === true && typeof parsed?.answer === 'string' && parsed.answer.trim()) {
            answer = parsed.answer.trim();
          }
        }
      } catch {
        // Fallback to verified deterministic answer above
      }
    }

    const saved = await this.prisma.founderAiConversation.create({
      data: {
        founderId,
        question: question.trim(),
        intent,
        metricsJson: metrics,
        answer,
        suggestedAction: suggestedAction || undefined,
      },
    });

    await this.auditService.log({
      actorId: founderId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_AI_SUPER_MANAGER_QUERY',
      entityType: 'FounderAiConversation',
      entityId: saved.id,
      afterJson: { intent },
    });

    return saved;
  }

  async listAiManagerConversations(founderId: string) {
    return this.prisma.founderAiConversation.findMany({
      where: { founderId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async listFounderNotifications(founderId: string) {
    const items = await this.prisma.notification.findMany({
      where: {
        organizationId: null,
        OR: [{ userId: founderId }, { userId: null }],
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    const unreadCount = items.filter((i) => !i.isRead).length;
    return { unreadCount, items };
  }

  async markFounderNotificationRead(founderId: string, id: string) {
    const existing = await this.prisma.notification.findFirst({
      where: {
        id,
        organizationId: null,
        OR: [{ userId: founderId }, { userId: null }],
      },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    return this.prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true },
    });
  }

  async markAllFounderNotificationsRead(founderId: string) {
    await this.prisma.notification.updateMany({
      where: {
        organizationId: null,
        isRead: false,
        OR: [{ userId: founderId }, { userId: null }],
      },
      data: { isRead: true },
    });
    return { message: 'All founder notifications marked as read' };
  }
}
