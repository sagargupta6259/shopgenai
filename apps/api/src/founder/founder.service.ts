import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { GlobalRole, SubscriptionStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { escapeCsvCell } from '../common/csv.util';
import { fromPaise, toPaise } from '../common/money.util';
import { formatInr } from '../common/search-format.util';
import {
  IntegrationDiagnosticsService,
  IntegrationKey,
} from '../integrations/integrations.service';
import { QueueService } from '../queue/queue.service';
import { RequestUser } from '../auth/auth.types';

@Injectable()
export class FounderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly integrationDiagnostics: IntegrationDiagnosticsService,
    @Optional() private readonly queueService?: QueueService,
  ) {}

  async getAnalytics() {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(todayStart);
    todayEnd.setHours(23, 59, 59, 999);

    const [
      totalUsers,
      activePayingOrgs,
      freeTrialOrgs,
      expiredTrialOrgs,
      totalBusinesses,
      totalStores,
      capturedPayments,
      failedPaymentsCount,
      renewalPaymentsCount,
      pendingUpiVerifications,
      todayRegistrations,
      expiringTodayCount,
      pendingApprovalsCount,
      activeAutomationCount,
      killSwitchSetting,
      unreadFounderNotifications,
      recentUsers,
      aiUsageAgg,
      recentAuditLogs,
      cancelledOrgs,
      pastDueOrgs,
      suspendedOrgs,
      refundedPayments,
      whatsappOutboundCount,
      whatsappInboundCount,
    ] = await this.prisma.withFounderContext((tx) =>
      Promise.all([
        tx.user.count({
          where: { globalRole: GlobalRole.USER, deletedAt: null },
        }),
        tx.organization.count({
          where: { subscriptionStatus: SubscriptionStatus.ACTIVE },
        }),
        tx.organization.count({
          where: { subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE },
        }),
        tx.organization.count({
          where: { subscriptionStatus: SubscriptionStatus.TRIAL_EXPIRED },
        }),
        tx.business.count({ where: { deletedAt: null } }),
        tx.store.count({ where: { deletedAt: null } }),
        tx.payment.findMany({
          where: { subscriptionId: { not: null }, status: 'CAPTURED' },
          select: { amount: true, paidAt: true, createdAt: true },
        }),
        tx.payment.count({
          where: { status: 'FAILED' },
        }),
        tx.payment.count({
          where: { subscriptionId: { not: null }, status: 'CAPTURED' },
        }),
        tx.payment.count({
          where: { method: 'DYNAMIC_UPI_QR', status: 'PENDING' },
        }),
        tx.user.count({
          where: { globalRole: GlobalRole.USER, deletedAt: null, createdAt: { gte: todayStart } },
        }),
        tx.organization.count({
          where: {
            subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
            trialEndsAt: { gte: todayStart, lte: todayEnd },
          },
        }),
        tx.founderApprovalRequest.count({
          where: { status: 'PENDING' },
        }),
        tx.founderAutomationRule.count({
          where: { isEnabled: true },
        }),
        tx.platformSetting.findUnique({
          where: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH' },
        }),
        tx.notification.count({
          where: { organizationId: null, isRead: false },
        }),
        tx.user.findMany({
          where: { globalRole: GlobalRole.USER, deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            fullName: true,
            email: true,
            status: true,
            emailVerified: true,
            createdAt: true,
            lastLoginAt: true,
            memberships: {
              include: {
                organization: {
                  select: {
                    id: true,
                    name: true,
                    subscriptionStatus: true,
                    trialEndsAt: true,
                  },
                },
              },
            },
          },
        }),
        tx.usageRecord.groupBy({
          by: ['feature'],
          _count: { _all: true },
          _sum: { tokensUsed: true, estimatedCostInr: true },
        }),
        tx.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 15,
          include: {
            actor: { select: { email: true, fullName: true, globalRole: true } },
          },
        }),
        tx.organization.count({
          where: { subscriptionStatus: SubscriptionStatus.CANCELLED },
        }),
        tx.organization.count({
          where: {
            subscriptionStatus: {
              in: [SubscriptionStatus.PAST_DUE, SubscriptionStatus.PAYMENT_FAILED],
            },
          },
        }),
        tx.organization.count({
          where: { subscriptionStatus: SubscriptionStatus.SUSPENDED },
        }),
        tx.payment.findMany({
          where: { subscriptionId: { not: null }, status: 'REFUNDED' },
          select: { amount: true },
        }),
        tx.whatsappMessage.count({ where: { direction: 'OUTBOUND' } }),
        tx.whatsappMessage.count({ where: { direction: 'INBOUND' } }),
      ]),
    );

    const refundedAmountPaise = refundedPayments.reduce(
      (sum, p) => sum + toPaise(p.amount),
      0,
    );

    const totalCollectedPaise = capturedPayments.reduce(
      (sum, p) => sum + toPaise(p.amount),
      0,
    );
    const todayVerifiedPaymentsList = capturedPayments.filter(
      (p) => (p.paidAt || p.createdAt) >= todayStart,
    );
    const todayRevenuePaise = todayVerifiedPaymentsList.reduce(
      (sum, p) => sum + toPaise(p.amount),
      0,
    );
    const killSwitchVal = (killSwitchSetting?.valueJson as any) || {};

    const mrrPaise = activePayingOrgs * toPaise(299);
    const totalEligibleTrials = activePayingOrgs + freeTrialOrgs + expiredTrialOrgs;
    const trialConversionRate =
      totalEligibleTrials > 0
        ? Number(((activePayingOrgs / totalEligibleTrials) * 100).toFixed(2))
        : 0;

    // Group revenue by month
    const monthlyRevMap = new Map<string, number>();
    for (const p of capturedPayments) {
      const dt = p.paidAt || p.createdAt;
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      monthlyRevMap.set(key, (monthlyRevMap.get(key) || 0) + toPaise(p.amount));
    }
    const monthlyRevenueSeries = Array.from(monthlyRevMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, paise]) => ({ month, revenue: fromPaise(paise) }));

    return {
      cards: {
        totalRegisteredUsers: totalUsers,
        activePayingCustomers: activePayingOrgs,
        freeTrialUsers: freeTrialOrgs,
        expiredTrialUsers: expiredTrialOrgs,
        totalBusinesses,
        totalStores,
        monthlyRecurringRevenue: fromPaise(mrrPaise),
        totalCollectedPayments: fromPaise(totalCollectedPaise),
        todayRevenueInr: fromPaise(todayRevenuePaise),
        todayRegistrations,
        todayVerifiedPayments: todayVerifiedPaymentsList.length,
        expiringTodayCount,
        failedPayments: failedPaymentsCount,
        subscriptionRenewals: renewalPaymentsCount,
        pendingUpiVerifications,
        pendingApprovalsCount,
        activeAutomationCount,
        automationKillSwitch: Boolean(killSwitchVal.enabled),
        unreadFounderNotifications,
        cancelledSubscriptions: cancelledOrgs,
        pastDueSubscriptions: pastDueOrgs,
        suspendedSubscriptions: suspendedOrgs,
        refundsCount: refundedPayments.length,
        refundedAmountInr: fromPaise(refundedAmountPaise),
        whatsappMessagesSent: whatsappOutboundCount,
        whatsappMessagesInbound: whatsappInboundCount,
      },
      trialConversionRate,
      monthlyRevenueSeries,
      recentUsers,
      aiUsage: aiUsageAgg.map((item) => ({
        feature: item.feature,
        requests: item._count._all,
        tokensUsed: item._sum.tokensUsed || 0,
        estimatedCostInr: Number(item._sum.estimatedCostInr || 0),
      })),
      recentAuditLogs,
      platformHealth: {
        database: 'HEALTHY',
        redisConfigured: Boolean(this.queueService?.isRedisConfigured()),
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        aiConfigured: Boolean(process.env.AI_API_KEY),
        emailConfigured: Boolean(
          process.env.EMAIL_FROM &&
            (process.env.EMAIL_PROVIDER_KEY ||
              process.env.RESEND_API_KEY ||
              process.env.BREVO_API_KEY ||
              process.env.SMTP_HOST),
        ),
        timestamp: new Date().toISOString(),
      },
    };
  }

  async listUsers(params: {
    search?: string;
    status?: SubscriptionStatus;
    accountStatus?: UserStatus;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.limit) || 20));
    const skip = (page - 1) * limit;

    const where: any = {
      globalRole: GlobalRole.USER,
      deletedAt: null,
    };

    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { fullName: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q, mode: 'insensitive' } },
      ];
    }

    if (params.accountStatus) {
      where.status = params.accountStatus;
    }

    if (params.status) {
      where.memberships = {
        some: {
          organization: {
            subscriptionStatus: params.status,
          },
        },
      };
    }

    const [users, total, activeUsers, suspendedUsers, trialUsers, expiredTrials] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          status: true,
          emailVerified: true,
          trialUsed: true,
          lastLoginAt: true,
          createdAt: true,
          memberships: {
            include: {
              organization: {
                include: {
                  businesses: {
                    where: { deletedAt: null },
                    include: { stores: { where: { deletedAt: null } } },
                  },
                  subscriptions: { orderBy: { createdAt: 'desc' } },
                  payments: { orderBy: { createdAt: 'desc' }, take: 10 },
                  _count: { select: { usageRecords: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
      this.prisma.user.count({ where: { globalRole: GlobalRole.USER, deletedAt: null, status: UserStatus.ACTIVE } }),
      this.prisma.user.count({ where: { globalRole: GlobalRole.USER, deletedAt: null, status: UserStatus.SUSPENDED } }),
      this.prisma.user.count({
        where: {
          globalRole: GlobalRole.USER,
          deletedAt: null,
          memberships: { some: { organization: { subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE } } },
        },
      }),
      this.prisma.user.count({
        where: {
          globalRole: GlobalRole.USER,
          deletedAt: null,
          memberships: { some: { organization: { subscriptionStatus: SubscriptionStatus.TRIAL_EXPIRED } } },
        },
      }),
    ]);

    return {
      data: users,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
      summary: { activeUsers, suspendedUsers, trialUsers, expiredTrials },
    };
  }

  async getUserDetail(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        status: true,
        emailVerified: true,
        emailVerifiedAt: true,
        trialUsed: true,
        preferredLang: true,
        twoFactorEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: {
          include: {
            organization: {
              include: {
                businesses: {
                  where: { deletedAt: null },
                  include: { stores: { where: { deletedAt: null } } },
                },
                subscriptions: { orderBy: { createdAt: 'desc' }, include: { plan: true } },
                payments: { orderBy: { createdAt: 'desc' }, take: 20 },
                notifications: { orderBy: { createdAt: 'desc' }, take: 15 },
              },
            },
          },
        },
      },
    });
    if (!user) throw new NotFoundException('Customer user not found');

    const orgId = user.memberships[0]?.organizationId;
    const recentActivity = await this.prisma.auditLog.findMany({
      where: {
        OR: [{ actorId: user.id }, ...(orgId ? [{ organizationId: orgId }] : [])],
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    return { user, recentActivity };
  }

  async updateUserStatus(
    actorId: string,
    targetUserId: string,
    status: 'ACTIVE' | 'SUSPENDED',
    reason?: string,
  ) {
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target || target.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
      throw new NotFoundException('Customer user not found');
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: { status: status as UserStatus },
      select: { id: true, email: true, fullName: true, status: true },
    });

    await this.auditService.log({
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: `FOUNDER_USER_STATUS_${status}`,
      entityType: 'User',
      entityId: targetUserId,
      beforeJson: { status: target.status },
      afterJson: { status: updated.status, reason: reason || null },
    });

    return updated;
  }

  async extendTrial(
    actorId: string,
    targetUserId: string,
    days: number,
    reason?: string,
  ) {
    if (!days || days < 1 || days > 90) {
      throw new BadRequestException('Trial extension days must be between 1 and 90');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        memberships: {
          include: {
            organization: {
              include: { subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 } },
            },
          },
        },
      },
    });

    const org = user?.memberships[0]?.organization;
    if (!user || !org) {
      throw new NotFoundException('Customer organization not found');
    }

    const baseDate =
      org.trialEndsAt && org.trialEndsAt > new Date() ? org.trialEndsAt : new Date();
    const newTrialEndsAt = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: org.id },
        data: {
          trialEndsAt: newTrialEndsAt,
          subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
        },
      });
      const sub = org.subscriptions[0];
      if (sub) {
        await tx.subscription.update({
          where: { id: sub.id },
          data: {
            trialEndDate: newTrialEndsAt,
            status: SubscriptionStatus.TRIAL_ACTIVE,
          },
        });
      }
      await tx.notification.create({
        data: {
          organizationId: org.id,
          userId: user.id,
          type: 'TRIAL_EXTENDED',
          title: `Free Trial Extended by ${days} Days`,
          message: `Your ShopGen AI All Access trial has been extended until ${newTrialEndsAt.toDateString()}.`,
          actionUrl: '/dashboard/subscription',
        },
      });
    });

    await this.auditService.log({
      organizationId: org.id,
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_EXTEND_TRIAL',
      entityType: 'Organization',
      entityId: org.id,
      beforeJson: { trialEndsAt: org.trialEndsAt },
      afterJson: { trialEndsAt: newTrialEndsAt, daysAdded: days, reason: reason || null },
    });

    return { organizationId: org.id, newTrialEndsAt };
  }

  async listSubscriptions(status?: SubscriptionStatus) {
    const where: any = {};
    if (status) where.status = status;

    return this.prisma.subscription.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        plan: true,
        organization: {
          include: {
            memberships: {
              where: { role: 'BUSINESS_OWNER' },
              include: { user: { select: { id: true, fullName: true, email: true } } },
            },
          },
        },
        payments: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
  }

  async manualAccessOverride(
    actorId: string,
    organizationId: string,
    grant: boolean,
    reason: string,
    options?: { days?: number; expiresAt?: string },
  ) {
    if (!reason?.trim()) {
      throw new BadRequestException('Audit reason is mandatory for manual access overrides');
    }

    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      include: { subscriptions: { orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!org) throw new NotFoundException('Organization not found');

    const nextStatus = grant ? SubscriptionStatus.ACTIVE : SubscriptionStatus.SUSPENDED;
    const now = new Date();
    let periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    if (grant && options?.expiresAt) {
      const parsed = new Date(options.expiresAt);
      if (Number.isNaN(parsed.getTime()) || parsed <= now) {
        throw new BadRequestException('Complimentary expiry date must be in the future');
      }
      periodEnd = parsed;
    } else if (grant && options?.days !== undefined) {
      const days = Number(options.days);
      if (!Number.isFinite(days) || days < 1 || days > 3650) {
        throw new BadRequestException('Complimentary access duration must be between 1 and 3650 days');
      }
      periodEnd = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: organizationId },
        data: { subscriptionStatus: nextStatus },
      });
      if (org.subscriptions[0]) {
        await tx.subscription.update({
          where: { id: org.subscriptions[0].id },
          data: {
            status: nextStatus,
            grantedByFounder: grant,
            currentPeriodStart: grant ? now : undefined,
            currentPeriodEnd: grant ? periodEnd : undefined,
            complimentaryExpiresAt: grant ? periodEnd : null,
            notes: reason.trim(),
          },
        });
      }
      await tx.notification.create({
        data: {
          organizationId,
          type: grant ? 'COMPLIMENTARY_GRANTED' : 'SUBSCRIPTION_SUSPENDED',
          title: grant ? 'Complimentary Access Granted' : 'Subscription Access Suspended',
          message: grant
            ? `Founder granted complimentary ShopGen AI All Access until ${periodEnd.toDateString()}. Reason: ${reason.trim()}`
            : `Subscription access suspended (${reason.trim()}). Contact ShopGen AI support.`,
          actionUrl: '/dashboard/subscription',
        },
      });
    });

    await this.auditService.log({
      organizationId,
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: grant ? 'FOUNDER_GRANT_SUBSCRIPTION' : 'FOUNDER_REVOKE_SUBSCRIPTION',
      entityType: 'Subscription',
      entityId: org.subscriptions[0]?.id ?? organizationId,
      beforeJson: { status: org.subscriptionStatus },
      afterJson: {
        status: nextStatus,
        reason: reason.trim(),
        complimentaryExpiresAt: grant ? periodEnd.toISOString() : null,
      },
    });

    return {
      organizationId,
      status: nextStatus,
      complimentaryExpiresAt: grant ? periodEnd : null,
    };
  }

  async getRevenueAndPayments() {
    const [payments, recentInvoices] = await Promise.all([
      this.prisma.payment.findMany({
        where: { subscriptionId: { not: null } },
        orderBy: { createdAt: 'desc' },
        include: {
          organization: { select: { id: true, name: true } },
          subscription: { include: { plan: true } },
        },
      }),
      this.prisma.invoice.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: {
          organization: { select: { id: true, name: true } },
          business: { select: { id: true, name: true } },
          customer: { select: { id: true, name: true } },
        },
      }),
    ]);

    const totalCapturedPaise = payments
      .filter((p) => p.status === 'CAPTURED')
      .reduce((acc, p) => acc + toPaise(p.amount), 0);

    const totalRefundedPaise = payments
      .filter((p) => p.status === 'REFUNDED')
      .reduce((acc, p) => acc + toPaise(p.amount), 0);

    const pendingList = payments.filter((p) => p.status === 'PENDING');
    const pendingPaise = pendingList.reduce((acc, p) => acc + toPaise(p.amount), 0);
    const failedCount = payments.filter((p) => p.status === 'FAILED').length;
    const capturedCount = payments.filter((p) => p.status === 'CAPTURED').length;
    const refundedCount = payments.filter((p) => p.status === 'REFUNDED').length;

    return {
      summary: {
        totalCapturedInr: fromPaise(totalCapturedPaise),
        totalRefundedInr: fromPaise(totalRefundedPaise),
        netRevenueInr: fromPaise(totalCapturedPaise - totalRefundedPaise),
        pendingInr: fromPaise(pendingPaise),
        capturedCount,
        pendingCount: pendingList.length,
        failedCount,
        refundedCount,
        transactionCount: payments.length,
      },
      payments,
      recentInvoices,
    };
  }

  async refundPayment(actorId: string, paymentId: string, reason: string) {
    if (!reason?.trim()) {
      throw new BadRequestException('Refund reason is required');
    }
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.status !== 'CAPTURED') {
      throw new BadRequestException('Only captured payments can be refunded');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const refunded = await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: 'REFUNDED',
          notes: `Refunded by Founder: ${reason.trim()}`,
        },
      });

      if (payment.subscriptionId) {
        const remainingCaptured = await tx.payment.count({
          where: {
            subscriptionId: payment.subscriptionId,
            status: 'CAPTURED',
            id: { not: payment.id },
          },
        });
        if (remainingCaptured === 0) {
          await tx.subscription.update({
            where: { id: payment.subscriptionId },
            data: {
              status: SubscriptionStatus.CANCELLED,
              cancelledAt: new Date(),
              notes: `Refunded by Founder: ${reason.trim()}`,
            },
          });
          await tx.organization.update({
            where: { id: payment.organizationId },
            data: { subscriptionStatus: SubscriptionStatus.CANCELLED },
          });
        }
      }

      await tx.notification.create({
        data: {
          organizationId: payment.organizationId,
          type: 'PAYMENT_REFUNDED',
          title: 'Subscription Payment Refunded',
          message: `A refund for payment ₹${payment.amount.toString()} was recorded (${reason.trim()}).`,
          actionUrl: '/dashboard/subscription',
        },
      });

      return refunded;
    });

    await this.auditService.log({
      organizationId: payment.organizationId,
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_PAYMENT_REFUNDED',
      entityType: 'Payment',
      entityId: paymentId,
      beforeJson: { status: payment.status, amount: payment.amount },
      afterJson: { status: 'REFUNDED', reason: reason.trim() },
    });

    return updated;
  }

  async listDynamicOrders(status?: string) {
    const where: any = { subscriptionId: { not: null } };
    if (status?.trim()) where.status = status.trim();
    return this.prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            subscriptionStatus: true,
            businesses: { where: { deletedAt: null }, select: { id: true, name: true } },
          },
        },
        subscription: true,
      },
    });
  }

  async listBusinessesAndStores() {
    const businesses = await this.prisma.business.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            status: true,
            subscriptionStatus: true,
            memberships: {
              where: { role: 'BUSINESS_OWNER' },
              include: {
                user: { select: { id: true, fullName: true, email: true, status: true } },
              },
            },
          },
        },
        stores: { where: { deletedAt: null } },
        _count: { select: { products: true, sales: true, customers: true } },
      },
    });
    return { businesses };
  }

  async getBusinessDetail(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      include: {
        organization: {
          include: {
            memberships: {
              include: { user: { select: { id: true, fullName: true, email: true, status: true, lastLoginAt: true } } },
            },
            subscriptions: { orderBy: { createdAt: 'desc' }, take: 5, include: { plan: true } },
          },
        },
        stores: { where: { deletedAt: null } },
        _count: { select: { products: true, sales: true, purchases: true, customers: true, invoices: true } },
      },
    });
    if (!business) throw new NotFoundException('Business not found');

    const [recentActivity, salesAgg] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { organizationId: business.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: { actor: { select: { email: true, fullName: true } } },
      }),
      this.prisma.sale.aggregate({
        where: { businessId: business.id },
        _sum: { totalAmount: true },
        _count: { _all: true },
      }),
    ]);

    return {
      business,
      salesTotalInr: Number(salesAgg._sum.totalAmount || 0),
      salesCount: salesAgg._count._all,
      recentActivity,
    };
  }

  async searchPlatform(query: string) {
    const q = (query || '').trim();
    if (!q) return { query: q, groups: {} };

    const [users, businesses, stores, subscriptions, payments, invoices] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          globalRole: GlobalRole.USER,
          deletedAt: null,
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          status: true,
          memberships: { include: { organization: { select: { subscriptionStatus: true } } } },
        },
        take: 6,
      }),
      this.prisma.business.findMany({
        where: {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { gstin: { contains: q, mode: 'insensitive' } },
            { organization: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          name: true,
          gstin: true,
          organization: { select: { name: true, subscriptionStatus: true } },
        },
        take: 6,
      }),
      this.prisma.store.findMany({
        where: {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { city: { contains: q, mode: 'insensitive' } },
            { code: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          name: true,
          city: true,
          businessId: true,
          business: { select: { name: true } },
        },
        take: 6,
      }),
      this.prisma.subscription.findMany({
        where: {
          OR: [
            { organization: { name: { contains: q, mode: 'insensitive' } } },
            { razorpaySubscriptionId: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          organizationId: true,
          status: true,
          organization: { select: { name: true } },
          plan: { select: { name: true } },
        },
        take: 6,
      }),
      this.prisma.payment.findMany({
        where: {
          OR: [
            { internalOrderId: { contains: q, mode: 'insensitive' } },
            { providerPaymentId: { contains: q, mode: 'insensitive' } },
            { providerOrderId: { contains: q, mode: 'insensitive' } },
            { organization: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          internalOrderId: true,
          providerPaymentId: true,
          amount: true,
          status: true,
          organization: { select: { name: true } },
        },
        take: 6,
      }),
      this.prisma.invoice.findMany({
        where: {
          OR: [
            { invoiceNumber: { contains: q, mode: 'insensitive' } },
            { customer: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          invoiceNumber: true,
          amount: true,
          status: true,
          organization: { select: { name: true } },
        },
        take: 6,
      }),
    ]);

    return {
      query: q,
      groups: {
        users: users.map((u) => ({
          id: u.id,
          title: u.fullName,
          subtitle: `${u.email} • ${u.status} • Sub: ${u.memberships?.[0]?.organization?.subscriptionStatus || 'NONE'}`,
          href: `/founder/users?search=${encodeURIComponent(u.email)}`,
          badge: u.status,
        })),
        businesses: businesses.map((b) => ({
          id: b.id,
          title: b.name,
          subtitle: `Org: ${b.organization?.name || '—'}${b.gstin ? ` • GSTIN ${b.gstin}` : ''}`,
          href: `/founder/businesses?businessId=${b.id}`,
          badge: b.organization?.subscriptionStatus,
        })),
        stores: stores.map((s) => ({
          id: s.id,
          title: `${s.name} (${s.city})`,
          subtitle: `Business: ${s.business?.name || '—'}`,
          href: `/founder/businesses?businessId=${s.businessId}`,
        })),
        subscriptions: subscriptions.map((sub) => ({
          id: sub.id,
          title: sub.organization?.name || sub.id.slice(0, 8),
          subtitle: `${sub.plan?.name || 'All Access'} • ${sub.status}`,
          href: `/founder/subscriptions?orgId=${sub.organizationId}`,
          badge: sub.status,
        })),
        payments: payments.map((p) => ({
          id: p.id,
          title: p.internalOrderId || p.providerPaymentId || p.id.slice(0, 8),
          subtitle: `${p.organization?.name || 'Tenant'} • ${formatInr(toPaise(p.amount))} (${p.status})`,
          href: `/founder/revenue?search=${encodeURIComponent(p.internalOrderId || p.providerPaymentId || '')}`,
          badge: p.status,
        })),
        invoices: invoices.map((inv) => ({
          id: inv.id,
          title: inv.invoiceNumber,
          subtitle: `${inv.organization?.name || 'Tenant'} • ${formatInr(toPaise(inv.amount))} (${inv.status})`,
          href: `/founder/revenue?tab=invoices&search=${encodeURIComponent(inv.invoiceNumber)}`,
          badge: inv.status,
        })),
      },
    };
  }

  async listAuditLogs(
    pageOrQuery:
      | number
      | {
          page?: number;
          limit?: number;
          search?: string;
          action?: string;
          actorRole?: string;
          from?: string;
          to?: string;
        } = 1,
    limitArg = 50,
  ) {
    const query =
      typeof pageOrQuery === 'number'
        ? { page: pageOrQuery, limit: limitArg }
        : pageOrQuery || {};
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.action && query.action !== 'ALL') {
      where.action = query.action.trim();
    }
    if (query.actorRole && query.actorRole !== 'ALL') {
      where.actorRole = query.actorRole.trim();
    }
    if (query.from || query.to) {
      where.createdAt = {};
      if (query.from) {
        const dFrom = new Date(query.from);
        if (!Number.isNaN(dFrom.getTime())) where.createdAt.gte = dFrom;
      }
      if (query.to) {
        const dTo = new Date(query.to);
        if (!Number.isNaN(dTo.getTime())) where.createdAt.lte = dTo;
      }
      if (Object.keys(where.createdAt).length === 0) delete where.createdAt;
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { action: { contains: q, mode: 'insensitive' } },
        { entityType: { contains: q, mode: 'insensitive' } },
        { entityId: { contains: q, mode: 'insensitive' } },
        { ipAddress: { contains: q, mode: 'insensitive' } },
        { actor: { email: { contains: q, mode: 'insensitive' } } },
        { actor: { fullName: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [logs, total, actionGroups, roleGroups] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          actor: { select: { id: true, email: true, fullName: true, globalRole: true } },
          organization: { select: { id: true, name: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.groupBy({
        by: ['action'],
        _count: { _all: true },
        orderBy: { action: 'asc' },
      }),
      this.prisma.auditLog.groupBy({
        by: ['actorRole'],
        _count: { _all: true },
        orderBy: { actorRole: 'asc' },
      }),
    ]);

    return {
      data: logs,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      filters: {
        actions: actionGroups.map((a) => ({ value: a.action, count: a._count._all })),
        actorRoles: roleGroups.map((r) => ({ value: r.actorRole, count: r._count._all })),
      },
    };
  }

  async getPlatformSettings(probe = false) {
    const [plan, integrationReport, prefSetting] = await Promise.all([
      this.prisma.plan.findUnique({ where: { code: 'ALL_ACCESS' } }),
      this.integrationDiagnostics.inspectAll({ probe }),
      this.prisma.platformSetting.findUnique({ where: { key: 'FOUNDER_PLATFORM_PREFERENCES' } }),
    ]);
    const defaultPreferences = {
      defaultCurrency: 'INR',
      defaultTimezone: 'Asia/Kolkata',
      notifyTrialExpiring: true,
      notifyFailedPayments: true,
      notifySecurityAlerts: true,
      requireReasonForOverrides: true,
      strictWebhookSignatures: true,
    };
    return {
      plan,
      preferences: { ...defaultPreferences, ...((prefSetting?.valueJson as any) || {}) },
      environmentStatus: integrationReport.legacyEnvironmentStatus,
      integrationReport,
    };
  }

  async updatePlatformPreferences(actorId: string, body: Record<string, any>) {
    const allowed = {
      defaultCurrency: String(body.defaultCurrency || 'INR').slice(0, 8),
      defaultTimezone: String(body.defaultTimezone || 'Asia/Kolkata').slice(0, 64),
      notifyTrialExpiring: Boolean(body.notifyTrialExpiring ?? true),
      notifyFailedPayments: Boolean(body.notifyFailedPayments ?? true),
      notifySecurityAlerts: Boolean(body.notifySecurityAlerts ?? true),
      requireReasonForOverrides: Boolean(body.requireReasonForOverrides ?? true),
      strictWebhookSignatures: Boolean(body.strictWebhookSignatures ?? true),
    };
    await this.prisma.platformSetting.upsert({
      where: { key: 'FOUNDER_PLATFORM_PREFERENCES' },
      update: { valueJson: allowed },
      create: { key: 'FOUNDER_PLATFORM_PREFERENCES', valueJson: allowed },
    });
    await this.auditService.log({
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_PLATFORM_PREFERENCES_UPDATED',
      entityType: 'PlatformSetting',
      entityId: 'FOUNDER_PLATFORM_PREFERENCES',
      afterJson: allowed,
    });
    return { preferences: allowed };
  }

  async testIntegration(actor: RequestUser, key: IntegrationKey) {
    const validKeys: IntegrationKey[] = [
      'razorpayBilling',
      'razorpayWebhooks',
      'llmAiApi',
      'emailProvider',
      'whatsappBusinessApi',
      's3Storage',
    ];
    if (!validKeys.includes(key)) {
      throw new BadRequestException(`Unknown integration key: ${key}`);
    }
    const report = await this.integrationDiagnostics.inspectAll({ targetKey: key });
    const item = report.integrations.find((i) => i.key === key)!;

    await this.auditService.log({
      actorId: actor.id,
      actorRole: actor.globalRole,
      action: 'FOUNDER_INTEGRATION_TESTED',
      entityType: 'PlatformIntegration',
      entityId: key,
      afterJson: {
        status: item.status,
        mode: item.mode,
        liveCheckOk: item.liveCheckOk,
        latencyMs: item.latencyMs ?? null,
      },
    });

    return {
      item,
      database: report.database,
      checkedAt: report.timestamp,
    };
  }

  async exportPlatformReport(
    actorId: string,
    type: 'subscriptions' | 'payments' | 'businesses',
  ): Promise<{ filename: string; csv: string }> {
    const safeType = ['subscriptions', 'payments', 'businesses'].includes(type)
      ? type
      : 'subscriptions';

    const lines: string[] = [];

    if (safeType === 'subscriptions') {
      lines.push(
        'Organization,Owner Email,Plan,Status,Trial Start,Trial End,Period Start,Period End,Auto Renew,Complimentary Expiry',
      );
      const subs = await this.listSubscriptions();
      for (const s of subs) {
        const ownerEmail = s.organization?.memberships?.[0]?.user?.email || '';
        lines.push(
          [
            escapeCsvCell(s.organization?.name || ''),
            escapeCsvCell(ownerEmail),
            escapeCsvCell(`${s.plan?.name || 'All Access'} (Rs ${Number(s.plan?.priceInr || 299)})`),
            escapeCsvCell(s.status),
            escapeCsvCell(s.trialStartDate ? new Date(s.trialStartDate).toISOString() : ''),
            escapeCsvCell(s.trialEndDate ? new Date(s.trialEndDate).toISOString() : ''),
            escapeCsvCell(s.currentPeriodStart ? new Date(s.currentPeriodStart).toISOString() : ''),
            escapeCsvCell(s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toISOString() : ''),
            escapeCsvCell(s.autoRenewEnabled ? 'YES' : 'NO'),
            escapeCsvCell(
              s.complimentaryExpiresAt ? new Date(s.complimentaryExpiresAt).toISOString() : '',
            ),
          ].join(','),
        );
      }
    } else if (safeType === 'payments') {
      lines.push('Date,Organization,Method,Order ID,Gateway Payment ID,Amount INR,Status');
      const rev = await this.getRevenueAndPayments();
      for (const p of rev.payments) {
        lines.push(
          [
            escapeCsvCell(new Date(p.createdAt).toISOString()),
            escapeCsvCell(p.organization?.name || ''),
            escapeCsvCell(p.method),
            escapeCsvCell(p.internalOrderId || p.providerOrderId || ''),
            escapeCsvCell(p.providerPaymentId || ''),
            escapeCsvCell(Number(p.amount).toFixed(2)),
            escapeCsvCell(p.status),
          ].join(','),
        );
      }
    } else {
      lines.push('Business Name,Organization,Owner Email,Subscription Status,Stores Count,Created At');
      const res = await this.listBusinessesAndStores();
      for (const b of res.businesses) {
        const ownerEmail = b.organization?.memberships?.[0]?.user?.email || '';
        lines.push(
          [
            escapeCsvCell(b.name),
            escapeCsvCell(b.organization?.name || ''),
            escapeCsvCell(ownerEmail),
            escapeCsvCell(b.organization?.subscriptionStatus || ''),
            escapeCsvCell((b.stores || []).length),
            escapeCsvCell(new Date(b.createdAt).toISOString()),
          ].join(','),
        );
      }
    }

    await this.auditService.log({
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_REPORT_EXPORTED',
      entityType: 'PlatformReport',
      entityId: safeType,
      afterJson: { reportType: safeType, rows: Math.max(0, lines.length - 1) },
    });

    return {
      filename: `shopgen-founder-${safeType}-${new Date().toISOString().slice(0, 10)}.csv`,
      csv: '\uFEFF' + lines.join('\n'),
    };
  }

  async getFounderAiUsageOverview() {
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const defaultLimit = Number(process.env.AI_MONTHLY_TOKEN_LIMIT) || 150000;

    const [grouped, totalAgg, limitSettings] = await Promise.all([
      this.prisma.usageRecord.groupBy({
        by: ['organizationId', 'feature'],
        where: { createdAt: { gte: monthStart } },
        _sum: { tokensUsed: true, estimatedCostInr: true },
        _count: { _all: true },
      }),
      this.prisma.usageRecord.aggregate({
        where: { createdAt: { gte: monthStart } },
        _sum: { tokensUsed: true, estimatedCostInr: true },
        _count: { _all: true },
      }),
      this.prisma.platformSetting.findMany({
        where: { key: { startsWith: 'AI_USAGE_LIMIT:' } },
      }),
    ]);

    const orgIds = Array.from(new Set(grouped.map((g) => g.organizationId)));
    const orgs = orgIds.length
      ? await this.prisma.organization.findMany({
          where: { id: { in: orgIds } },
          select: { id: true, name: true, subscriptionStatus: true },
        })
      : [];
    const orgMap = new Map(orgs.map((o) => [o.id, o]));
    const limitMap = new Map(
      limitSettings.map((s) => [
        s.key.replace('AI_USAGE_LIMIT:', ''),
        Number((s.valueJson as any)?.monthlyTokenLimit) || defaultLimit,
      ]),
    );

    const byOrgMap = new Map<
      string,
      {
        organizationId: string;
        organizationName: string;
        subscriptionStatus: string;
        requests: number;
        tokensUsed: number;
        estimatedCostInr: number;
        monthlyTokenLimit: number;
      }
    >();

    for (const row of grouped) {
      const org = orgMap.get(row.organizationId);
      const cur = byOrgMap.get(row.organizationId) || {
        organizationId: row.organizationId,
        organizationName: org?.name || row.organizationId,
        subscriptionStatus: org?.subscriptionStatus || 'UNKNOWN',
        requests: 0,
        tokensUsed: 0,
        estimatedCostInr: 0,
        monthlyTokenLimit: limitMap.get(row.organizationId) || defaultLimit,
      };
      cur.requests += row._count._all;
      cur.tokensUsed += row._sum.tokensUsed || 0;
      cur.estimatedCostInr = Number(
        (cur.estimatedCostInr + Number(row._sum.estimatedCostInr || 0)).toFixed(4),
      );
      byOrgMap.set(row.organizationId, cur);
    }

    const advertisingMonitoring = await this.getFounderAdvertisingMonitoring();

    return {
      month: `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, '0')}`,
      defaultMonthlyTokenLimit: defaultLimit,
      totalRequests: totalAgg._count._all,
      totalTokensUsed: totalAgg._sum.tokensUsed || 0,
      totalEstimatedCostInr: Number(totalAgg._sum.estimatedCostInr || 0),
      organizations: Array.from(byOrgMap.values()).sort((a, b) => b.tokensUsed - a.tokensUsed),
      advertisingMonitoring,
    };
  }

  async getFounderAdvertisingMonitoring() {
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const [
      connectedAdAccountsCount,
      oauthAccountsCount,
      adAccountErrorsCount,
      totalCampaignsCount,
      approvedCampaignsCount,
      campaignSyncErrorsCount,
      adUsageGroups,
      recentSyncErrors,
    ] = await Promise.all([
      this.prisma.adAccount.count({
        where: { status: { not: 'DISCONNECTED' } },
      }),
      this.prisma.adAccount.count({
        where: { providerOAuthMode: 'OAUTH', status: { not: 'DISCONNECTED' } },
      }),
      this.prisma.adAccount.count({
        where: { lastError: { not: null } },
      }),
      this.prisma.adCampaign.count(),
      this.prisma.adCampaign.count({
        where: { status: { in: ['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'] } },
      }),
      this.prisma.adCampaign.count({
        where: { lastSyncError: { not: null } },
      }),
      this.prisma.usageRecord.groupBy({
        by: ['feature'],
        where: {
          createdAt: { gte: monthStart },
          feature: { in: ['AD_GENERATION', 'AD_IMAGE_GENERATION'] },
        },
        _count: { _all: true },
        _sum: { tokensUsed: true, estimatedCostInr: true },
      }),
      this.prisma.adAccount.findMany({
        where: { lastError: { not: null } },
        select: {
          id: true,
          platform: true,
          status: true,
          lastError: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      }),
    ]);

    let failedAdJobsCount = 0;
    let redisConfigured = false;
    try {
      if (this.queueService) {
        redisConfigured = this.queueService.isRedisConfigured();
        const q = this.queueService.getQueue('ads-automation');
        if (q) {
          failedAdJobsCount = await q.getFailedCount();
        }
      }
    } catch {
      failedAdJobsCount = 0;
    }

    let adCopyGenerations = 0;
    let adImageGenerations = 0;
    let adAiTokens = 0;
    let adAiCostInr = 0;
    for (const row of adUsageGroups) {
      adAiTokens += row._sum.tokensUsed || 0;
      adAiCostInr += Number(row._sum.estimatedCostInr || 0);
      if (row.feature === 'AD_GENERATION') adCopyGenerations = row._count._all;
      if (row.feature === 'AD_IMAGE_GENERATION') adImageGenerations = row._count._all;
    }

    return {
      month: `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, '0')}`,
      connectedAdAccountsCount,
      oauthAccountsCount,
      totalCampaignsCount,
      approvedCampaignsCount,
      adCopyGenerations,
      adImageGenerations,
      adAiTokens,
      adAiCostInr: Number(adAiCostInr.toFixed(4)),
      integrationErrorsCount: adAccountErrorsCount + campaignSyncErrorsCount,
      failedAdJobsCount,
      redisConfigured,
      recentSanitizedErrors: recentSyncErrors,
    };
  }

  async updateOrganizationAiLimit(
    actorId: string,
    organizationId: string,
    monthlyTokenLimit: number,
  ) {
    const limit = Math.round(Number(monthlyTokenLimit));
    if (!Number.isFinite(limit) || limit < 1000 || limit > 10000000) {
      throw new BadRequestException('Monthly token limit must be between 1,000 and 10,000,000');
    }

    await this.prisma.platformSetting.upsert({
      where: { key: `AI_USAGE_LIMIT:${organizationId}` },
      update: { valueJson: { monthlyTokenLimit: limit, updatedBy: actorId } },
      create: {
        key: `AI_USAGE_LIMIT:${organizationId}`,
        valueJson: { monthlyTokenLimit: limit, updatedBy: actorId },
      },
    });

    await this.auditService.log({
      organizationId,
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_AI_LIMIT_UPDATED',
      entityType: 'Organization',
      entityId: organizationId,
      afterJson: { monthlyTokenLimit: limit },
    });

    return { organizationId, monthlyTokenLimit: limit };
  }

  async getFounderEmailLogs(filters?: { status?: string; search?: string; limit?: number }) {
    const where: any = {};
    if (filters?.status) where.status = filters.status;
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      where.OR = [
        { recipientEmail: { contains: q, mode: 'insensitive' } },
        { subject: { contains: q, mode: 'insensitive' } },
        { template: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [logs, grouped] = await Promise.all([
      this.prisma.emailDeliveryLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: Math.min(150, Math.max(1, filters?.limit || 50)),
      }),
      this.prisma.emailDeliveryLog.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
    ]);

    return {
      logs,
      countsByStatus: Object.fromEntries(grouped.map((g) => [g.status, g._count._all])),
    };
  }

  private async getCoFounderRegistry(): Promise<any[]> {
    const row = await this.prisma.platformSetting.findUnique({
      where: { key: 'CO_FOUNDER_REGISTRY' },
    });
    return Array.isArray(row?.valueJson) ? (row.valueJson as any[]) : [];
  }

  private async assertMainFounder(actorId: string) {
    const registry = await this.getCoFounderRegistry();
    if (registry.some((r) => r.userId === actorId)) {
      throw new ForbiddenException('Only the Main Founder can manage Co-Founder accounts.');
    }
  }

  async listCoFounders(actorId: string) {
    await this.assertMainFounder(actorId);
    const registry = await this.getCoFounderRegistry();
    const founders = await this.prisma.user.findMany({
      where: { globalRole: 'FOUNDER_SUPER_ADMIN' },
      select: {
        id: true,
        fullName: true,
        email: true,
        status: true,
        lastLoginAt: true,
        twoFactorEnabled: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    return founders.map((f) => {
      const reg = registry.find((r) => r.userId === f.id);
      return {
        id: f.id,
        name: f.fullName,
        email: f.email,
        role: reg ? reg.tier : 'MAIN_FOUNDER',
        status: f.status,
        permissions: reg ? reg.permissions : ['ALL_PERMISSIONS'],
        lastLoginAt: f.lastLoginAt,
        twoFactorEnabled: f.twoFactorEnabled,
      };
    });
  }

  async updateCoFounderStatus(actorId: string, targetUserId: string, isActive: boolean) {
    await this.assertMainFounder(actorId);
    if (actorId === targetUserId) {
      throw new BadRequestException('Main Founder cannot deactivate their own account.');
    }
    const registry = await this.getCoFounderRegistry();
    if (!registry.some((r) => r.userId === targetUserId)) {
      throw new ForbiddenException('Target user is not a subordinate Co-Founder.');
    }
    await this.prisma.user.update({
      where: { id: targetUserId },
      data: { status: isActive ? 'ACTIVE' : 'SUSPENDED' },
    });
    if (!isActive) {
      await this.prisma.refreshToken.deleteMany({ where: { userId: targetUserId } });
    }
    const updated = registry.map((r) =>
      r.userId === targetUserId ? { ...r, isActive } : r,
    );
    await this.prisma.platformSetting.upsert({
      where: { key: 'CO_FOUNDER_REGISTRY' },
      update: { valueJson: updated as any },
      create: { key: 'CO_FOUNDER_REGISTRY', valueJson: updated as any },
    });
    return { ok: true, userId: targetUserId, isActive };
  }

  async revokeCoFounderSessions(actorId: string, targetUserId: string) {
    await this.assertMainFounder(actorId);
    const registry = await this.getCoFounderRegistry();
    if (!registry.some((r) => r.userId === targetUserId)) {
      throw new ForbiddenException('Target user is not a subordinate Co-Founder.');
    }
    await this.prisma.refreshToken.deleteMany({ where: { userId: targetUserId } });
    return { ok: true, userId: targetUserId };
  }
}
