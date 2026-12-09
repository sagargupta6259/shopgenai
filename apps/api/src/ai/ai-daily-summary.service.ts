import { ForbiddenException, Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { InvoiceStatus, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { InventoryService } from '../inventory/inventory.service';
import { QueueService } from '../queue/queue.service';
import { IntegrationDiagnosticsService } from '../integrations/integrations.service';
import { RequestUser } from '../auth/auth.types';
import { fromPaise, toPaise } from '../common/money.util';

export const AI_DAILY_SUMMARY_QUEUE = 'ai-daily-summary';
export const AI_DAILY_SUMMARY_JOB = 'generate-daily-business-summaries';

@Injectable()
export class AiDailySummaryService implements OnModuleInit {
  private readonly logger = new Logger(AiDailySummaryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly reportsService: ReportsService,
    private readonly inventoryService: InventoryService,
    @Optional() private readonly queueService?: QueueService,
    @Optional() private readonly integrations?: IntegrationDiagnosticsService,
  ) {}

  async onModuleInit() {
    if (!this.queueService?.isRedisConfigured()) return;
    try {
      this.queueService.registerWorker(AI_DAILY_SUMMARY_QUEUE, async () => {
        return this.runScheduledSummaries();
      });
      const q = this.queueService.getQueue(AI_DAILY_SUMMARY_QUEUE);
      if (q) {
        await q.add(
          AI_DAILY_SUMMARY_JOB,
          {},
          {
            jobId: 'ai_daily_summary_repeatable_24h',
            repeat: { every: 24 * 3600 * 1000 },
            removeOnComplete: 15,
            removeOnFail: 15,
          },
        );
      }
    } catch (err: any) {
      this.logger.warn(`AI Daily Summary BullMQ init skipped: ${err?.message || 'error'}`);
    }
  }

  private ensureAuthorized(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    if (
      user.tenantRole === TenantRole.STAFF ||
      user.tenantRole === TenantRole.AGENCY_STAFF
    ) {
      throw new ForbiddenException('Daily business summary is restricted for Staff roles');
    }
    return user.organizationId;
  }

  private canViewProfit(user: RequestUser): boolean {
    return (
      user.globalRole === 'FOUNDER_SUPER_ADMIN' ||
      user.tenantRole === TenantRole.BUSINESS_OWNER ||
      user.tenantRole === TenantRole.BUSINESS_ADMIN ||
      user.tenantRole === TenantRole.STORE_MANAGER ||
      user.tenantRole === TenantRole.ACCOUNTANT
    );
  }

  async getSettings(user: RequestUser) {
    const orgId = this.ensureAuthorized(user);
    const key = `AI_DAILY_SUMMARY_CFG:${orgId}`;
    const row = await this.prisma.withFounderContext((tx) =>
      tx.platformSetting.findUnique({ where: { key } }),
    );
    const val = (row?.valueJson as Record<string, any>) || {};
    return {
      organizationId: orgId,
      enabled: val.enabled !== false,
      dashboardNotification: val.dashboardNotification !== false,
      emailNotification: Boolean(val.emailNotification),
      whatsappRequiresApproval: true,
      lastGeneratedDate: val.lastGeneratedDate || null,
    };
  }

  async updateSettings(
    user: RequestUser,
    dto: { enabled?: boolean; dashboardNotification?: boolean; emailNotification?: boolean },
  ) {
    const orgId = this.ensureAuthorized(user);
    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.tenantRole !== TenantRole.BUSINESS_ADMIN &&
      user.globalRole !== 'FOUNDER_SUPER_ADMIN'
    ) {
      throw new ForbiddenException('Only Business Owners or Admins can modify summary notification settings');
    }

    const current = await this.getSettings(user);
    const next = {
      enabled: dto.enabled !== undefined ? Boolean(dto.enabled) : current.enabled,
      dashboardNotification:
        dto.dashboardNotification !== undefined
          ? Boolean(dto.dashboardNotification)
          : current.dashboardNotification,
      emailNotification:
        dto.emailNotification !== undefined
          ? Boolean(dto.emailNotification)
          : current.emailNotification,
      whatsappRequiresApproval: true,
      lastGeneratedDate: current.lastGeneratedDate,
    };

    await this.prisma.withFounderContext((tx) =>
      tx.platformSetting.upsert({
        where: { key: `AI_DAILY_SUMMARY_CFG:${orgId}` },
        update: { valueJson: next },
        create: { key: `AI_DAILY_SUMMARY_CFG:${orgId}`, valueJson: next },
      }),
    );

    return { organizationId: orgId, ...next };
  }

  async getOrGenerateSummary(
    user: RequestUser,
    options?: { businessId?: string; storeId?: string; forceRefresh?: boolean; notify?: boolean },
  ): Promise<Record<string, any>> {
    const orgId = this.ensureAuthorized(user);
    const todayIso = new Date().toISOString().slice(0, 10);
    const hideProfit = !this.canViewProfit(user);
    const cacheKey = `AI_DAILY_SUMMARY_CACHE:${orgId}:${options?.businessId || 'all'}:${options?.storeId || 'all'}:${hideProfit ? 'nopft' : 'full'}:${todayIso}`;

    if (!options?.forceRefresh) {
      const cached = await this.prisma.withFounderContext((tx) =>
        tx.platformSetting.findUnique({ where: { key: cacheKey } }),
      );
      if (cached?.valueJson) {
        return { ...(cached.valueJson as Record<string, any>), cached: true };
      }
    }

    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    const effectiveBusinessId =
      user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId
        ? user.assignedBusinessId
        : options?.businessId;
    const effectiveStoreId =
      user.tenantRole === TenantRole.STORE_MANAGER && user.assignedStoreId
        ? user.assignedStoreId
        : options?.storeId;

    const scopeWhere: any = {
      organizationId: orgId,
      ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
      ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
    };

    const [dailyMetrics, purchasesAgg, pendingInvoices, recoveredAgg, prodProfit, inventory] =
      await Promise.all([
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: startOfDay.toISOString(),
          to: endOfDay.toISOString(),
        }),
        this.prisma.purchase.aggregate({
          where: {
            ...scopeWhere,
            isReturn: false,
            purchaseDate: { gte: startOfDay, lte: endOfDay },
          },
          _sum: { totalAmount: true },
          _count: { _all: true },
        }),
        this.prisma.invoice.findMany({
          where: {
            ...scopeWhere,
            status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL, InvoiceStatus.OVERDUE] },
          },
          select: { amount: true, paidAmount: true, dueDate: true },
        }),
        this.prisma.payment.aggregate({
          where: {
            organizationId: orgId,
            invoiceId: { not: null },
            status: 'CAPTURED',
            createdAt: { gte: startOfDay, lte: endOfDay },
          },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        this.reportsService.getProductProfitability(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: startOfDay.toISOString(),
          to: endOfDay.toISOString(),
        }),
        this.inventoryService.getInventoryIntelligence(user, effectiveStoreId),
      ]);

    const pendingTotalPaise = pendingInvoices.reduce(
      (sum, inv) => sum + Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)),
      0,
    );
    const overdueCount = pendingInvoices.filter((inv) => inv.dueDate < now).length;
    const totalPurchases = fromPaise(toPaise(purchasesAgg._sum.totalAmount || 0));
    const recoveredPayments = fromPaise(toPaise(recoveredAgg._sum.amount || 0));

    const alerts: string[] = [];
    if ((inventory.outOfStockAlerts || []).length > 0) {
      alerts.push(`${inventory.outOfStockAlerts.length} product(s) are currently out of stock.`);
    }
    if ((inventory.lowStockAlerts || []).length > 0) {
      alerts.push(`${inventory.lowStockAlerts.length} product(s) reached low-stock thresholds.`);
    }
    if (overdueCount > 0) {
      alerts.push(
        `${overdueCount} invoice(s) are overdue within ₹${fromPaise(pendingTotalPaise).toLocaleString('en-IN')} pending receivables.`,
      );
    }

    const recommendedActions: string[] = [];
    if ((inventory.reorderSuggestions || []).length > 0) {
      const topReorder = inventory.reorderSuggestions[0];
      recommendedActions.push(
        `Review restock for ${topReorder.name} (current: ${topReorder.availableQty}, suggested order: ${topReorder.suggestedOrderQty} units; owner purchase confirmation required).`,
      );
    }
    if (overdueCount > 0) {
      recommendedActions.push(
        `Follow up on ${overdueCount} overdue customer invoice(s) via Payment Recovery (customer opt-in & owner approval required).`,
      );
    }
    if (!hideProfit && dailyMetrics.expenses > dailyMetrics.grossProfit && dailyMetrics.expenses > 0) {
      recommendedActions.push(
        `Today's operating expenses (₹${dailyMetrics.expenses.toLocaleString('en-IN')}) exceeded gross profit (₹${dailyMetrics.grossProfit.toLocaleString('en-IN')}); review expense categories.`,
      );
    }
    if (recommendedActions.length === 0) {
      recommendedActions.push('Keep monitoring daily POS sales and inventory levels.');
    }

    const summaryPayload = {
      date: todayIso,
      generatedAt: now.toISOString(),
      organizationId: orgId,
      hideCostAndProfit: hideProfit,
      metrics: {
        totalSales: dailyMetrics.revenue,
        orderCount: dailyMetrics.orderCount,
        totalPurchases: hideProfit ? undefined : totalPurchases,
        purchaseOrdersCount: hideProfit ? undefined : purchasesAgg._count._all,
        grossProfit: hideProfit ? undefined : dailyMetrics.grossProfit,
        netProfit: hideProfit ? undefined : dailyMetrics.netProfit,
        totalExpenses: hideProfit ? undefined : dailyMetrics.expenses,
        pendingPayments: fromPaise(pendingTotalPaise),
        pendingInvoiceCount: pendingInvoices.length,
        overdueInvoiceCount: overdueCount,
        recoveredPayments,
        recoveredPaymentsCount: recoveredAgg._count._all,
        lowStockCount: (inventory.lowStockAlerts || []).length,
        outOfStockCount: (inventory.outOfStockAlerts || []).length,
      },
      topProducts: (prodProfit.topSelling || []).slice(0, 5).map((p: any) => ({
        name: p.name,
        qtySold: p.qtySold,
        revenue: p.revenue,
        ...(hideProfit ? {} : { grossProfit: p.grossProfit }),
      })),
      lowStockProducts: (inventory.lowStockAlerts || []).slice(0, 5),
      alerts,
      recommendedActions,
      disclaimer:
        'Summary metrics reflect verified database records. Recommendations are analytical suggestions and do not guarantee future profits.',
      cached: false,
    };

    await this.prisma.withFounderContext((tx) =>
      tx.platformSetting.upsert({
        where: { key: cacheKey },
        update: { valueJson: summaryPayload as any },
        create: { key: cacheKey, valueJson: summaryPayload as any },
      }),
    );

    if (options?.notify) {
      await this.dispatchSummaryNotifications(orgId, todayIso, summaryPayload);
    }

    return summaryPayload;
  }

  private async dispatchSummaryNotifications(
    organizationId: string,
    todayIso: string,
    summaryPayload: Record<string, any>,
  ) {
    const cfg = await this.prisma.withFounderContext((tx) =>
      tx.platformSetting.findUnique({ where: { key: `AI_DAILY_SUMMARY_CFG:${organizationId}` } }),
    );
    const val = (cfg?.valueJson as Record<string, any>) || {};
    if (val.enabled === false) return;

    const notifType = `DAILY_BUSINESS_SUMMARY_${todayIso}`;
    const ownerMembership = await this.prisma.withTenantContext(organizationId, false, (tx) =>
      tx.membership.findFirst({
        where: { organizationId, role: TenantRole.BUSINESS_OWNER, status: 'ACTIVE' },
        include: { user: { select: { id: true, email: true, fullName: true } } },
      }),
    );

    if (val.dashboardNotification !== false) {
      await this.prisma.withTenantContext(organizationId, false, async (tx) => {
        const existing = await tx.notification.findFirst({
          where: { organizationId, type: notifType },
        });
        if (!existing) {
          const m = summaryPayload.metrics || {};
          await tx.notification.create({
            data: {
              organizationId,
              userId: ownerMembership?.user?.id ?? null,
              type: notifType,
              title: `Daily Business Summary (${todayIso})`,
              message: `Sales: ₹${Number(m.totalSales || 0).toLocaleString('en-IN')} (${m.orderCount || 0} orders) • Pending: ₹${Number(m.pendingPayments || 0).toLocaleString('en-IN')} • Low-stock items: ${m.lowStockCount || 0}.`,
              actionUrl: '/dashboard/advisor',
            },
          });
        }
      });
    }

    if (val.emailNotification && ownerMembership?.user?.email && this.integrations) {
      const m = summaryPayload.metrics || {};
      await this.integrations
        .sendTransactionalEmailIfReady({
          to: ownerMembership.user.email,
          subject: `ShopGen AI Daily Summary (${todayIso})`,
          html: `<p>Hi ${ownerMembership.user.fullName},</p><p>Verified sales today: <strong>₹${Number(m.totalSales || 0).toLocaleString('en-IN')}</strong> (${m.orderCount || 0} orders). Pending receivables: <strong>₹${Number(m.pendingPayments || 0).toLocaleString('en-IN')}</strong>. Low stock alerts: ${m.lowStockCount || 0}.</p>`,
          text: `Daily Summary (${todayIso}): Sales Rs ${m.totalSales || 0}, Pending Rs ${m.pendingPayments || 0}, Low stock: ${m.lowStockCount || 0}.`,
        })
        .catch(() => {});
    }
  }

  async runScheduledSummaries() {
    const orgs = await this.prisma.withFounderContext((tx) =>
      tx.organization.findMany({
        where: { status: 'ACTIVE' },
        select: {
          id: true,
          memberships: {
            where: { role: TenantRole.BUSINESS_OWNER, status: 'ACTIVE' },
            include: { user: true },
            take: 1,
          },
        },
      }),
    );

    let generated = 0;
    for (const org of orgs) {
      const ownerMem = org.memberships[0];
      if (!ownerMem?.user) continue;
      const cfgRow = await this.prisma.withFounderContext((tx) =>
        tx.platformSetting.findUnique({ where: { key: `AI_DAILY_SUMMARY_CFG:${org.id}` } }),
      );
      const cfgVal = (cfgRow?.valueJson as Record<string, any>) || {};
      if (cfgVal.enabled === false) continue;

      const syntheticUser: RequestUser = {
        id: ownerMem.user.id,
        email: ownerMem.user.email,
        fullName: ownerMem.user.fullName,
        globalRole: ownerMem.user.globalRole,
        organizationId: org.id,
        tenantRole: ownerMem.role,
        assignedBusinessId: ownerMem.businessId,
        assignedStoreId: ownerMem.storeId,
        subscriptionStatus: null,
        trialDaysRemaining: null,
      };
      await this.getOrGenerateSummary(syntheticUser, { notify: true }).catch(() => {});
      generated += 1;
    }

    return { processedOrgs: generated };
  }
}
