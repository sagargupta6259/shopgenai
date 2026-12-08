import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GlobalRole, SubscriptionStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { fromPaise, toPaise } from '../common/money.util';
import { formatInr } from '../common/search-format.util';
import {
  IntegrationDiagnosticsService,
  IntegrationKey,
} from '../integrations/integrations.service';
import { RequestUser } from '../auth/auth.types';

@Injectable()
export class FounderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly integrationDiagnostics: IntegrationDiagnosticsService,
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
    ] = await Promise.all([
      this.prisma.user.count({
        where: { globalRole: GlobalRole.USER, deletedAt: null },
      }),
      this.prisma.organization.count({
        where: { subscriptionStatus: SubscriptionStatus.ACTIVE },
      }),
      this.prisma.organization.count({
        where: { subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE },
      }),
      this.prisma.organization.count({
        where: { subscriptionStatus: SubscriptionStatus.TRIAL_EXPIRED },
      }),
      this.prisma.business.count({ where: { deletedAt: null } }),
      this.prisma.store.count({ where: { deletedAt: null } }),
      this.prisma.payment.findMany({
        where: { subscriptionId: { not: null }, status: 'CAPTURED' },
        select: { amount: true, paidAt: true, createdAt: true },
      }),
      this.prisma.payment.count({
        where: { status: 'FAILED' },
      }),
      this.prisma.payment.count({
        where: { subscriptionId: { not: null }, status: 'CAPTURED' },
      }),
      this.prisma.payment.count({
        where: { method: 'DYNAMIC_UPI_QR', status: 'PENDING' },
      }),
      this.prisma.user.count({
        where: { globalRole: GlobalRole.USER, deletedAt: null, createdAt: { gte: todayStart } },
      }),
      this.prisma.organization.count({
        where: {
          subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
          trialEndsAt: { gte: todayStart, lte: todayEnd },
        },
      }),
      this.prisma.founderApprovalRequest.count({
        where: { status: 'PENDING' },
      }),
      this.prisma.founderAutomationRule.count({
        where: { isEnabled: true },
      }),
      this.prisma.platformSetting.findUnique({
        where: { key: 'AUTOMATION_GLOBAL_KILL_SWITCH' },
      }),
      this.prisma.notification.count({
        where: { organizationId: null, isRead: false },
      }),
      this.prisma.user.findMany({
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
      this.prisma.usageRecord.groupBy({
        by: ['feature'],
        _count: { _all: true },
        _sum: { tokensUsed: true, estimatedCostInr: true },
      }),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 15,
        include: {
          actor: { select: { email: true, fullName: true, globalRole: true } },
        },
      }),
    ]);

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
        razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        aiConfigured: Boolean(process.env.AI_API_KEY),
        emailConfigured: Boolean(process.env.EMAIL_PROVIDER_KEY),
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
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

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
            notes: reason,
          },
        });
      }
    });

    await this.auditService.log({
      organizationId,
      actorId,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: grant ? 'FOUNDER_GRANT_SUBSCRIPTION' : 'FOUNDER_REVOKE_SUBSCRIPTION',
      entityType: 'Subscription',
      entityId: org.subscriptions[0]?.id ?? organizationId,
      beforeJson: { status: org.subscriptionStatus },
      afterJson: { status: nextStatus, reason },
    });

    return { organizationId, status: nextStatus };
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
}
