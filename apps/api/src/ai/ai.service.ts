import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { InventoryService } from '../inventory/inventory.service';
import { BusinessesService } from '../businesses/businesses.service';
import { RequestUser } from '../auth/auth.types';
import { fromPaise, toPaise } from '../common/money.util';

@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reportsService: ReportsService,
    private readonly inventoryService: InventoryService,
    private readonly businessesService: BusinessesService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    return user.organizationId;
  }

  private detectIntent(question: string): string {
    const q = question.toLowerCase();
    if (/yesterday|kal|कल/.test(q) && /revenue|sale|bikri|बिक्री/.test(q)) {
      return 'YESTERDAY_REVENUE';
    }
    if (/today|aaj|आज/.test(q) && /profit|munafa|मुनाफा/.test(q)) {
      return 'TODAY_PROFIT';
    }
    if (/highest profit|top product|sabse zyada profit|किस प्रोडक्ट/.test(q)) {
      return 'TOP_PROFIT_PRODUCTS';
    }
    if (/best store|which store|kis store|कौन सा स्टोर/.test(q)) {
      return 'BEST_STORE';
    }
    if (/pending|overdue|baaki|baki|बकाया|payment/.test(q)) {
      return 'PENDING_PAYMENTS';
    }
    if (/low stock|khatam|खत्म|reorder|order/.test(q)) {
      return 'LOW_STOCK_REORDER';
    }
    if (/losing|loss|waste|नुकसान|घाटा/.test(q)) {
      return 'LOSS_OR_WASTE';
    }
    if (/expense|kharch|खर्च/.test(q)) {
      return 'MONTHLY_EXPENSES';
    }
    return 'GENERAL_BUSINESS_SUMMARY';
  }

  async askAdvisor(
    user: RequestUser,
    dto: { question: string; language?: 'en' | 'hi'; businessId?: string; storeId?: string },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.question?.trim()) {
      throw new BadRequestException('Question cannot be empty');
    }
    if (user.tenantRole === TenantRole.STAFF) {
      throw new ForbiddenException('AI Business Advisor financial insights are restricted for Staff accounts');
    }

    let effectiveBusinessId = dto.businessId;
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      if (effectiveBusinessId && effectiveBusinessId !== user.assignedBusinessId) {
        throw new ForbiddenException('AI advisor queries are restricted to your assigned business');
      }
      effectiveBusinessId = user.assignedBusinessId;
    }
    if (effectiveBusinessId) {
      const biz = await this.prisma.business.findFirst({
        where: { id: effectiveBusinessId, organizationId: orgId, deletedAt: null },
      });
      if (!biz) throw new NotFoundException('Business not found in organization');
    }

    let effectiveStoreId = dto.storeId;
    if (user.tenantRole === TenantRole.STORE_MANAGER && user.assignedStoreId) {
      if (effectiveStoreId && effectiveStoreId !== user.assignedStoreId) {
        throw new ForbiddenException('AI advisor queries are restricted to your assigned store');
      }
      effectiveStoreId = user.assignedStoreId;
    }
    if (effectiveStoreId) {
      const st = await this.prisma.store.findFirst({
        where: { id: effectiveStoreId, organizationId: orgId, deletedAt: null },
      });
      if (!st) throw new NotFoundException('Store not found in organization');
    }

    const lang = dto.language === 'hi' || /[\u0900-\u097F]/.test(dto.question) ? 'hi' : 'en';
    const intent = this.detectIntent(dto.question);
    const isHi = lang === 'hi';

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const yestStart = new Date(todayStart);
    yestStart.setDate(yestStart.getDate() - 1);
    const yestEnd = new Date(todayStart.getTime() - 1);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    let verifiedData: Record<string, any> = {};
    let answer = '';

    if (intent === 'TODAY_PROFIT') {
      const m = await this.reportsService.getDailyProfit(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: todayStart.toISOString(),
        to: now.toISOString(),
      });
      verifiedData = m;
      answer = isHi
        ? `आज का सत्यापित हिसाब:\n• रेवेन्यू: ₹${m.revenue.toLocaleString('en-IN')}\n• ग्रॉस प्रॉफिट: ₹${m.grossProfit.toLocaleString('en-IN')}\n• खर्च: ₹${m.expenses.toLocaleString('en-IN')}\n• नेट प्रॉफिट: ₹${m.netProfit.toLocaleString('en-IN')} (${m.orderCount} ऑर्डर)`
        : `Today's verified profit summary:\n• Revenue: ₹${m.revenue.toLocaleString('en-IN')}\n• Gross Profit: ₹${m.grossProfit.toLocaleString('en-IN')}\n• Expenses: ₹${m.expenses.toLocaleString('en-IN')}\n• Net Profit: ₹${m.netProfit.toLocaleString('en-IN')} across ${m.orderCount} orders.`;
    } else if (intent === 'YESTERDAY_REVENUE') {
      const m = await this.reportsService.getDailyProfit(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: yestStart.toISOString(),
        to: yestEnd.toISOString(),
      });
      verifiedData = m;
      answer = isHi
        ? `कल का रेवेन्यू ₹${m.revenue.toLocaleString('en-IN')} था (${m.orderCount} ऑर्डर), और नेट प्रॉफिट ₹${m.netProfit.toLocaleString('en-IN')} रहा।`
        : `Yesterday's revenue was ₹${m.revenue.toLocaleString('en-IN')} across ${m.orderCount} orders, with ₹${m.netProfit.toLocaleString('en-IN')} net profit.`;
    } else if (intent === 'TOP_PROFIT_PRODUCTS') {
      const prod = await this.reportsService.getProductProfitability(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: monthStart.toISOString(),
        to: now.toISOString(),
      });
      const sorted = [...prod.topSelling].sort(
        (a: any, b: any) => (b.grossProfit || 0) - (a.grossProfit || 0),
      );
      const top3 = sorted.slice(0, 3);
      verifiedData = { topProducts: top3 };
      if (top3.length === 0) {
        answer = isHi
          ? 'इस महीने अभी तक कोई बिक्री रिकॉर्ड नहीं मिली।'
          : 'No product sales recorded yet for this period.';
      } else {
        const lines = top3
          .map(
            (p: any, i: number) =>
              `${i + 1}. ${p.name} — Profit ₹${(p.grossProfit || 0).toLocaleString('en-IN')} (Revenue ₹${p.revenue.toLocaleString('en-IN')})`,
          )
          .join('\n');
        answer = isHi ? `सबसे ज्यादा प्रॉफिट देने वाले प्रोडक्ट्स:\n${lines}` : `Top profit-generating products:\n${lines}`;
      }
    } else if (intent === 'BEST_STORE') {
      const stores = await this.businessesService.compareStores(user, effectiveBusinessId);
      const scopedStores = effectiveStoreId
        ? stores.filter((s: any) => s.storeId === effectiveStoreId)
        : stores;
      const sorted = [...scopedStores].sort((a: any, b: any) => (b.netProfit || b.revenue) - (a.netProfit || a.revenue));
      verifiedData = { stores: sorted };
      const best: any = sorted[0];
      answer = !best
        ? isHi ? 'कोई स्टोर डेटा उपलब्ध नहीं है।' : 'No store performance records found yet.'
        : isHi
          ? `इस अवधि में सबसे बेहतर प्रदर्शन "${best.storeName}" (${best.city}) का रहा: रेवेन्यू ₹${best.revenue.toLocaleString('en-IN')}, नेट प्रॉफिट ₹${(best.netProfit ?? 0).toLocaleString('en-IN')}।`
          : `Best performing store is ${best.storeName} (${best.city}) with ₹${best.revenue.toLocaleString('en-IN')} revenue and ₹${(best.netProfit ?? 0).toLocaleString('en-IN')} net profit.`;
    } else if (intent === 'PENDING_PAYMENTS') {
      const pending = await this.prisma.invoice.findMany({
        where: {
          organizationId: orgId,
          status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL, InvoiceStatus.OVERDUE] },
          ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
          ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
        },
        include: { customer: { select: { name: true, phone: true } } },
        orderBy: { dueDate: 'asc' },
      });
      const totalDuePaise = pending.reduce(
        (s, i) => s + Math.max(0, toPaise(i.amount) - toPaise(i.paidAmount)),
        0,
      );
      verifiedData = { pendingCount: pending.length, totalPending: fromPaise(totalDuePaise), invoices: pending.slice(0, 5) };
      answer =
        pending.length === 0
          ? isHi ? 'कोई बकाया पेमेंट पेंडिंग नहीं है।' : 'You have zero pending or overdue customer invoices.'
          : isHi
            ? `कुल ${pending.length} ग्राहकों से ₹${fromPaise(totalDuePaise).toLocaleString('en-IN')} बकाया है। सबसे पहले: ${pending.slice(0, 3).map((i) => `${i.customer?.name || 'Customer'} (₹${fromPaise(toPaise(i.amount) - toPaise(i.paidAmount))})`).join(', ')}।`
            : `${pending.length} invoices are pending totaling ₹${fromPaise(totalDuePaise).toLocaleString('en-IN')}. Top pending: ${pending.slice(0, 3).map((i) => `${i.customer?.name || 'Customer'} (₹${fromPaise(toPaise(i.amount) - toPaise(i.paidAmount))})`).join(', ')}.`;
    } else if (intent === 'LOW_STOCK_REORDER') {
      const intel = await this.inventoryService.getInventoryIntelligence(user, effectiveStoreId);
      verifiedData = {
        lowStockCount: intel.lowStockAlerts.length,
        reorderSuggestions: intel.reorderSuggestions.slice(0, 5),
      };
      answer =
        intel.lowStockAlerts.length === 0 && intel.reorderSuggestions.length === 0
          ? isHi ? 'सभी प्रोडक्ट्स का स्टॉक पर्याप्त है।' : 'All products currently have healthy stock levels.'
          : isHi
            ? `${intel.lowStockAlerts.length} प्रोडक्ट्स का स्टॉक कम है। रीऑर्डर सुझाव: ${intel.lowStockAlerts.slice(0, 4).map((p) => `${p.name} (बचा: ${p.availableQty})`).join(', ')}।`
            : `${intel.lowStockAlerts.length} products are below minimum stock: ${intel.lowStockAlerts.slice(0, 4).map((p) => `${p.name} (${p.availableQty} left)`).join(', ')}.`;
    } else if (intent === 'LOSS_OR_WASTE') {
      const [prod, intel, monthMetrics] = await Promise.all([
        this.reportsService.getProductProfitability(user, { storeId: effectiveStoreId, businessId: effectiveBusinessId, from: monthStart.toISOString(), to: now.toISOString() }),
        this.inventoryService.getInventoryIntelligence(user, effectiveStoreId),
        this.reportsService.getDailyProfit(user, { storeId: dto.storeId, from: monthStart.toISOString(), to: now.toISOString() }),
      ]);
      verifiedData = {
        lossMakingProducts: prod.lossMaking,
        deadStockCount: intel.deadStock.length,
        monthlyExpenses: monthMetrics.expenses,
      };
      answer = isHi
        ? `इस महीने नुकसान/कम मार्जिन वाले ${prod.lossMaking.length} प्रोडक्ट्स, ${intel.deadStock.length} डेड-स्टॉक आइटम और ₹${monthMetrics.expenses.toLocaleString('en-IN')} ऑपरेटिंग खर्च पाए गए हैं।`
        : `Found ${prod.lossMaking.length} low-margin/loss-making products (<5% margin), ${intel.deadStock.length} dead-stock items with no 30-day sales, and ₹${monthMetrics.expenses.toLocaleString('en-IN')} in operating expenses this month.`;
    } else if (intent === 'MONTHLY_EXPENSES') {
      const m = await this.reportsService.getDailyProfit(user, {
        storeId: dto.storeId,
        businessId: dto.businessId,
        from: monthStart.toISOString(),
        to: now.toISOString(),
      });
      verifiedData = { totalExpenses: m.expenses, breakdown: m.expenseBreakdown };
      const cats = m.expenseBreakdown.map((c: any) => `${c.category}: ₹${c.amount.toLocaleString('en-IN')}`).join(', ');
      answer = isHi
        ? `इस महीने कुल खर्च ₹${m.expenses.toLocaleString('en-IN')} है। ${cats || 'कोई श्रेणी दर्ज नहीं।'}`
        : `This month's total operating expenses are ₹${m.expenses.toLocaleString('en-IN')}. ${cats ? `Breakdown: ${cats}` : ''}`;
    } else {
      const m = await this.reportsService.getDailyProfit(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: monthStart.toISOString(),
        to: now.toISOString(),
      });
      verifiedData = m;
      answer = isHi
        ? `इस महीने का सत्यापित सार:\n• रेवेन्यू: ₹${m.revenue.toLocaleString('en-IN')}\n• ग्रॉस प्रॉफिट: ₹${m.grossProfit.toLocaleString('en-IN')}\n• खर्च: ₹${m.expenses.toLocaleString('en-IN')}\n• नेट प्रॉफिट: ₹${m.netProfit.toLocaleString('en-IN')}`
        : `This month's verified summary:\n• Revenue: ₹${m.revenue.toLocaleString('en-IN')}\n• Gross Profit: ₹${m.grossProfit.toLocaleString('en-IN')}\n• Expenses: ₹${m.expenses.toLocaleString('en-IN')}\n• Net Profit: ₹${m.netProfit.toLocaleString('en-IN')}`;
    }

    const aiServiceUrl = process.env.AI_SERVICE_URL?.trim();
    if (aiServiceUrl) {
      try {
        const resp = await fetch(`${aiServiceUrl.replace(/\/$/, '')}/ai/explain-advisor`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: dto.question.trim(),
            language: lang,
            intent,
            metrics: verifiedData,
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
        // Resilient deterministic fallback: preserve database-verified answer above.
      }
    }

    const conversation = await this.prisma.$transaction(async (tx) => {
      const conv = await tx.aiConversation.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          businessId: effectiveBusinessId || null,
          storeId: effectiveStoreId || null,
          question: dto.question.trim(),
          intent,
          sqlOrMetricSummary: verifiedData,
          answer,
          language: lang,
        },
      });
      await tx.usageRecord.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          feature: 'AI_BUSINESS_ADVISOR',
          tokensUsed: 180,
          estimatedCostInr: 0.15,
          metadata: { intent, language: lang },
        },
      });
      return conv;
    });

    return conversation;
  }

  async listConversations(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.prisma.aiConversation.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async setFeedback(user: RequestUser, id: string, feedback: 'UP' | 'DOWN') {
    const orgId = this.ensureOrg(user);
    const existing = await this.prisma.aiConversation.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!existing) throw new NotFoundException('Conversation not found');
    return this.prisma.aiConversation.update({
      where: { id },
      data: { feedback },
    });
  }

  async listNotifications(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.prisma.notification.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async markNotificationRead(user: RequestUser, id: string) {
    const orgId = this.ensureOrg(user);
    await this.prisma.notification.updateMany({
      where: { id, organizationId: orgId },
      data: { isRead: true },
    });
    return { message: 'Marked as read' };
  }

  async listAutomationRules(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.prisma.automationRule.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createAutomationRule(
    user: RequestUser,
    dto: {
      name: string;
      triggerType: string;
      conditionJson: Record<string, any>;
      actionType: string;
      requiresApproval?: boolean;
    },
  ) {
    const orgId = this.ensureOrg(user);
    return this.prisma.automationRule.create({
      data: {
        organizationId: orgId,
        name: dto.name.trim(),
        triggerType: dto.triggerType,
        conditionJson: dto.conditionJson || {},
        actionType: dto.actionType,
        requiresApproval: dto.requiresApproval !== false,
      },
    });
  }
}
