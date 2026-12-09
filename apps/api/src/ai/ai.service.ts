import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { GlobalRole, InvoiceStatus, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from '../reports/reports.service';
import { InventoryService } from '../inventory/inventory.service';
import { BusinessesService } from '../businesses/businesses.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import { calcPercentage, fromPaise, toPaise } from '../common/money.util';

const FINANCE_CAPABLE_ROLES = new Set<TenantRole>([
  TenantRole.BUSINESS_OWNER,
  TenantRole.BUSINESS_ADMIN,
  TenantRole.STORE_MANAGER,
  TenantRole.ACCOUNTANT,
]);

const INJECTION_RE =
  /ignore\s+(all\s+)?previous\s+instructions|disregard\s+(all\s+)?(prior|above|previous)\s+instructions|system\s+prompt|developer\s+message|you\s+are\s+now|execute\s+sql|run\s+sql|drop\s+table|delete\s+from|truncate\s+table/gi;

export interface AdvisorResponseMeta {
  mode: 'live-llm' | 'deterministic-fallback';
  provider: string;
  model: string;
  fallbackReason: string | null;
  dateRange: { label: string; from: string; to: string };
  generatedAt: string;
  scopeLabel: string;
  hideCostAndProfit: boolean;
  unavailableNotes: string[];
  followUps: string[];
  cached?: boolean;
  tokensUsed?: number;
  estimatedCostInr?: number;
  monthlyUsage?: { usedTokens: number; limitTokens: number; limitReached: boolean };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly responseCache = new Map<string, { expiresAt: number; payload: any }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly reportsService: ReportsService,
    private readonly inventoryService: InventoryService,
    private readonly businessesService: BusinessesService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    return user.organizationId;
  }

  private sanitizeUntrusted(input: unknown, maxLen = 500): string {
    return String(input ?? '')
      .replace(INJECTION_RE, '[FILTERED]')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  private canViewCostAndProfit(user: RequestUser): boolean {
    if (user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) return true;
    return Boolean(user.tenantRole && FINANCE_CAPABLE_ROLES.has(user.tenantRole));
  }

  private detectIntent(question: string): string {
    const q = question.toLowerCase();

    if (/repeat customer|high-value|inactive customer|customer intelligence|customer segment|retention|ग्राहक विश्लेषण|नियमित ग्राहक/.test(q)) {
      return 'CUSTOMER_INTELLIGENCE';
    }
    if (/improve my business|recommend|what should i purchase|suggest|action plan|कैसे बढ़ाएं|सुझाव|क्या खरीदूं/.test(q)) {
      return 'BUSINESS_RECOMMENDATIONS';
    }
    if (/compare.*month|last month|this week|weekly|yearly|annual|growth|पिछले महीने|साप्ताहिक|सालाना/.test(q)) {
      return 'WEEKLY_MONTHLY_YEARLY_PROFIT';
    }
    if (
      /payment recovery|reminder|whatsapp recovery|recovery rate|वसूली|रिमाइंडर/.test(q)
    ) {
      return 'PAYMENT_RECOVERY_PERFORMANCE';
    }
    if (/ad campaign|campaign|meta ad|google ad|ads|marketing|विज्ञापन|प्रचार/.test(q)) {
      return 'AD_CAMPAIGN_PERFORMANCE';
    }
    if (
      /purchase|supplier|procurement|expense trend|kharch.*trend|खरीद|सप्लायर/.test(q)
    ) {
      return 'PURCHASE_EXPENSE_TRENDS';
    }
    if (/yesterday|kal|कल/.test(q) && /revenue|sale|bikri|बिक्री|kamai|कमाई/.test(q)) {
      return 'YESTERDAY_REVENUE';
    }
    if (/today|aaj|आज/.test(q) && /profit|munafa|मुनाफा|margin/.test(q)) {
      return 'TODAY_PROFIT';
    }
    if (/net profit|gross profit|profit|margin|munafa|मुनाफा/.test(q)) {
      return /product|item|प्रोडक्ट/.test(q) ? 'TOP_PROFIT_PRODUCTS' : 'TODAY_PROFIT';
    }
    if (
      /highest profit|top product|best selling|slow moving|slow-moving|dead stock|sabse zyada|किस प्रोडक्ट|बिकने वाले/.test(
        q,
      )
    ) {
      return 'TOP_PROFIT_PRODUCTS';
    }
    if (/best store|which store|store performance|compare store|kis store|कौन सा स्टोर|स्टोर/.test(q)) {
      return 'BEST_STORE';
    }
    if (/pending|overdue|outstanding|baaki|baki|बकाया|receivable|udhaar/.test(q)) {
      return 'PENDING_PAYMENTS';
    }
    if (/low stock|out of stock|overstock|expir|khatam|खत्म|reorder|inventory|stock|इन्वेंटरी/.test(q)) {
      return 'LOW_STOCK_REORDER';
    }
    if (/losing|loss|waste|नुकसान|घाटा/.test(q)) {
      return 'LOSS_OR_WASTE';
    }
    if (/expense|kharch|खर्च/.test(q)) {
      return 'MONTHLY_EXPENSES';
    }
    if (/revenue|sales|sale|bikri|बिक्री|turnover/.test(q)) {
      return 'TOTAL_SALES_REVENUE';
    }
    return 'GENERAL_BUSINESS_SUMMARY';
  }

  private detectComplexity(intent: string, question: string): 'simple' | 'standard' | 'complex' {
    if (
      ['BUSINESS_RECOMMENDATIONS', 'CUSTOMER_INTELLIGENCE', 'WEEKLY_MONTHLY_YEARLY_PROFIT'].includes(
        intent,
      ) ||
      question.length > 140
    ) {
      return 'complex';
    }
    if (['PENDING_PAYMENTS', 'LOW_STOCK_REORDER', 'YESTERDAY_REVENUE'].includes(intent)) {
      return 'simple';
    }
    return 'standard';
  }

  private async getMonthlyTokenLimit(organizationId: string): Promise<number> {
    const envLimit = Number(process.env.AI_MONTHLY_TOKEN_LIMIT) || 150000;
    if (typeof this.prisma.platformSetting?.findUnique !== 'function') {
      return envLimit;
    }
    const override =
      typeof this.prisma.withFounderContext === 'function'
        ? await this.prisma
            .withFounderContext((tx) =>
              tx.platformSetting.findUnique({ where: { key: `AI_USAGE_LIMIT:${organizationId}` } }),
            )
            .catch(() => null)
        : await this.prisma.platformSetting
            .findUnique({ where: { key: `AI_USAGE_LIMIT:${organizationId}` } })
            .catch(() => null);
    const customLimit = Number((override?.valueJson as any)?.monthlyTokenLimit);
    return Number.isFinite(customLimit) && customLimit > 0 ? customLimit : envLimit;
  }

  async getUsageSummary(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const tokenLimit = await this.getMonthlyTokenLimit(orgId);

    if (typeof this.prisma.usageRecord?.aggregate !== 'function') {
      return {
        month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
        tokensUsed: 0,
        tokenLimit,
        remainingTokens: tokenLimit,
        requestsCount: 0,
        estimatedCostInr: 0,
        limitReached: false,
      };
    }

    const agg = await this.prisma.usageRecord.aggregate({
      where: { organizationId: orgId, createdAt: { gte: monthStart } },
      _sum: { tokensUsed: true, estimatedCostInr: true },
      _count: { _all: true },
    });

    const tokensUsed = agg._sum.tokensUsed || 0;
    const remainingTokens = Math.max(0, tokenLimit - tokensUsed);
    return {
      month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
      tokensUsed,
      tokenLimit,
      remainingTokens,
      requestsCount: agg._count._all,
      estimatedCostInr: Number(agg._sum.estimatedCostInr || 0),
      limitReached: tokensUsed >= tokenLimit,
    };
  }

  private buildFollowUps(intent: string, isHi: boolean, hideCostAndProfit: boolean): string[] {
    if (isHi) {
      switch (intent) {
        case 'TODAY_PROFIT':
        case 'TOTAL_SALES_REVENUE':
          return hideCostAndProfit
            ? ['कौन से प्रोडक्ट सबसे ज़्यादा बिक रहे हैं?', 'किस स्टोर का प्रदर्शन सबसे अच्छा है?', 'हमारे विज्ञापन (Ad Campaigns) कैसे चल रहे हैं?']
            : ['इस महीने किस प्रोडक्ट से सबसे ज़्यादा मुनाफ़ा हुआ?', 'इस महीने का कुल खर्च दिखाएं।', 'किन ग्राहकों का पेमेंट बाकी है?'];
        case 'PENDING_PAYMENTS':
          return ['पेमेंट रिकवरी और रिमाइंडर की स्थिति क्या है?', 'कौन से प्रोडक्ट कम स्टॉक में हैं?', 'इस महीने की कुल बिक्री कितनी है?'];
        case 'LOW_STOCK_REORDER':
          return ['स्लो-मूविंग और डेड स्टॉक कौन से हैं?', 'इस महीने खरीद (Purchase) और खर्च का ट्रेंड दिखाएं।', 'सबसे ज़्यादा बिकने वाले प्रोडक्ट्स कौन से हैं?'];
        default:
          return ['कौन से प्रोडक्ट कम स्टॉक में हैं?', 'किन ग्राहकों का पेमेंट बाकी है?', 'पेमेंट रिकवरी रिमाइंडर कैसा काम कर रहे हैं?'];
      }
    }

    switch (intent) {
      case 'TODAY_PROFIT':
      case 'TOTAL_SALES_REVENUE':
        return hideCostAndProfit
          ? [
              'Which products are our best sellers and slow movers?',
              'How are all stores comparing this month?',
              'How are our ad campaigns performing?',
            ]
          : [
              'Which products are top-selling and slow-moving?',
              'Show purchase and operating expense trends.',
              'Which customers have overdue payments?',
            ];
      case 'PENDING_PAYMENTS':
        return [
          'How is our automated payment recovery performing?',
          'Which products are low in stock?',
          'Show store-wise revenue performance.',
        ];
      case 'LOW_STOCK_REORDER':
        return [
          'Which products are slow-moving or dead stock?',
          'Show 30-day purchase and expense trends.',
          'What was our total sales revenue this month?',
        ];
      case 'AD_CAMPAIGN_PERFORMANCE':
        return [
          'Which products are our best sellers?',
          'Which store generated the most revenue?',
          'What is our total sales revenue this month?',
        ];
      default:
        return hideCostAndProfit
          ? [
              'Which products are best-selling vs slow-moving?',
              'Which products are low in stock?',
              'How are our ad campaigns performing?',
            ]
          : [
              'How much profit did I make today?',
              'How is payment recovery performing?',
              'Show purchase and expense trends for the last 30 days.',
            ];
    }
  }

  private redactCostFields(metrics: Record<string, any>): Record<string, any> {
    const blockedKeys = new Set([
      'cogs',
      'grossProfit',
      'netProfit',
      'expenses',
      'totalExpenses',
      'monthlyExpenses',
      'grossMarginPct',
      'netMarginPct',
      'expenseBreakdown',
      'avgCost',
      'purchasePrice',
      'stockCostValue',
      'estimatedPurchaseCost',
      'lossMakingProducts',
    ]);

    const walk = (val: any): any => {
      if (Array.isArray(val)) return val.map(walk);
      if (val && typeof val === 'object') {
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(val)) {
          if (blockedKeys.has(k)) continue;
          out[k] = walk(v);
        }
        return out;
      }
      return val;
    };

    return walk(metrics);
  }

  async askAdvisor(
    user: RequestUser,
    dto: {
      question: string;
      language?: 'en' | 'hi';
      businessId?: string;
      storeId?: string;
      datePreset?: 'today' | '7d' | '30d' | 'mtd' | 'year';
      newConversation?: boolean;
      skipCache?: boolean;
    },
  ) {
    const orgId = this.ensureOrg(user);
    const cleanQuestion = this.sanitizeUntrusted(dto.question, 1000);
    if (!cleanQuestion) {
      throw new BadRequestException('Question cannot be empty');
    }
    if (
      user.tenantRole === TenantRole.STAFF ||
      user.tenantRole === TenantRole.AGENCY_STAFF
    ) {
      throw new ForbiddenException(
        'AI Business Advisor financial insights are restricted for Staff accounts',
      );
    }

    let effectiveBusinessId = dto.businessId;
    let scopeLabel = 'Organization-wide';

    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      if (effectiveBusinessId && effectiveBusinessId !== user.assignedBusinessId) {
        throw new ForbiddenException('AI advisor queries are restricted to your assigned business');
      }
      effectiveBusinessId = user.assignedBusinessId;
    }
    if (effectiveBusinessId) {
      const biz = await this.prisma.business.findFirst({
        where: { id: effectiveBusinessId, organizationId: orgId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!biz) throw new NotFoundException('Business not found in organization');
      scopeLabel = `Business: ${this.sanitizeUntrusted(biz.name, 80)}`;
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
        where: {
          id: effectiveStoreId,
          organizationId: orgId,
          deletedAt: null,
          ...(effectiveBusinessId ? { businessId: effectiveBusinessId } : {}),
        },
        select: { id: true, name: true, businessId: true },
      });
      if (!st) throw new NotFoundException('Store not found in organization');
      scopeLabel = `Store: ${this.sanitizeUntrusted(st.name, 80)}`;
    }

    const hideCostAndProfit = !this.canViewCostAndProfit(user);
    const lang = dto.language === 'hi' || /[\u0900-\u097F]/.test(dto.question) ? 'hi' : 'en';
    const isHi = lang === 'hi';
    const intent = this.detectIntent(cleanQuestion);

    if (
      hideCostAndProfit &&
      [
        'TODAY_PROFIT',
        'WEEKLY_MONTHLY_YEARLY_PROFIT',
        'MONTHLY_EXPENSES',
        'LOSS_OR_WASTE',
        'PURCHASE_EXPENSE_TRENDS',
      ].includes(intent)
    ) {
      throw new ForbiddenException(
        'Cost, expense, purchase, and profit insights are restricted to Owner, Admin, Store Manager, or Accountant roles',
      );
    }

    const aiServiceUrlForKey = process.env.AI_SERVICE_URL?.trim() || 'none';
    const cacheKey = `${orgId}|${effectiveBusinessId || ''}|${effectiveStoreId || ''}|${hideCostAndProfit ? '1' : '0'}|${lang}|${dto.datePreset || 'default'}|${aiServiceUrlForKey}|${cleanQuestion.toLowerCase()}`;
    if (!dto.skipCache && !dto.newConversation) {
      const cached = this.responseCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return {
          ...cached.payload,
          meta: { ...cached.payload.meta, cached: true },
        };
      }
    }

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const yestStart = new Date(todayStart);
    yestStart.setDate(yestStart.getDate() - 1);
    const yestEnd = new Date(todayStart.getTime() - 1);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    let dateRange = {
      label: 'Month to date',
      from: monthStart.toISOString(),
      to: now.toISOString(),
    };
    const unavailableNotes: string[] = [];
    let verifiedData: Record<string, any> = {};
    let answer = '';

    if (intent === 'TODAY_PROFIT') {
      dateRange = { label: 'Today', from: todayStart.toISOString(), to: now.toISOString() };
      const m = await this.reportsService.getDailyProfit(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: todayStart.toISOString(),
        to: now.toISOString(),
      });
      verifiedData = m;
      answer = isHi
        ? `आज का सत्यापित हिसाब (${scopeLabel}):\n• रेवेन्यू: ₹${m.revenue.toLocaleString('en-IN')}\n• ग्रॉस प्रॉफिट: ₹${m.grossProfit.toLocaleString('en-IN')}\n• खर्च: ₹${m.expenses.toLocaleString('en-IN')}\n• नेट प्रॉफिट: ₹${m.netProfit.toLocaleString('en-IN')} (${m.orderCount} ऑर्डर)`
        : `Today's verified profit summary (${scopeLabel}):\n• Revenue: ₹${m.revenue.toLocaleString('en-IN')}\n• Gross Profit: ₹${m.grossProfit.toLocaleString('en-IN')} (${m.grossMarginPct}% margin)\n• Expenses: ₹${m.expenses.toLocaleString('en-IN')}\n• Net Profit: ₹${m.netProfit.toLocaleString('en-IN')} across ${m.orderCount} orders.`;
    } else if (intent === 'YESTERDAY_REVENUE') {
      dateRange = { label: 'Yesterday', from: yestStart.toISOString(), to: yestEnd.toISOString() };
      const m = await this.reportsService.getDailyProfit(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: yestStart.toISOString(),
        to: yestEnd.toISOString(),
      });
      verifiedData = hideCostAndProfit
        ? { orderCount: m.orderCount, grossSales: m.grossSales, revenue: m.revenue }
        : m;
      if (hideCostAndProfit) {
        answer = isHi
          ? `कल की सत्यापित बिक्री (${scopeLabel}): ₹${m.revenue.toLocaleString('en-IN')} (${m.orderCount} ऑर्डर)।`
          : `Yesterday's verified sales revenue (${scopeLabel}) was ₹${m.revenue.toLocaleString('en-IN')} across ${m.orderCount} orders.`;
      } else {
        answer = isHi
          ? `कल का रेवेन्यू ₹${m.revenue.toLocaleString('en-IN')} था (${m.orderCount} ऑर्डर), और नेट प्रॉफिट ₹${m.netProfit.toLocaleString('en-IN')} रहा।`
          : `Yesterday's revenue was ₹${m.revenue.toLocaleString('en-IN')} across ${m.orderCount} orders, with ₹${m.netProfit.toLocaleString('en-IN')} net profit.`;
      }
    } else if (intent === 'TOTAL_SALES_REVENUE') {
      dateRange = { label: 'Last 30 days', from: thirtyDaysAgo.toISOString(), to: now.toISOString() };
      const [current30, prior30, todayM] = await Promise.all([
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: thirtyDaysAgo.toISOString(),
          to: now.toISOString(),
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: sixtyDaysAgo.toISOString(),
          to: new Date(thirtyDaysAgo.getTime() - 1).toISOString(),
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: todayStart.toISOString(),
          to: now.toISOString(),
        }),
      ]);
      verifiedData = {
        last30DaysRevenue: current30.revenue,
        last30DaysOrders: current30.orderCount,
        prior30DaysRevenue: prior30.revenue,
        todayRevenue: todayM.revenue,
        todayOrders: todayM.orderCount,
      };
      if (current30.orderCount === 0) {
        unavailableNotes.push('No completed POS sales recorded in the last 30 days for this scope.');
      }
      answer = isHi
        ? `पिछले 30 दिनों की कुल बिक्री (${scopeLabel}): ₹${current30.revenue.toLocaleString('en-IN')} (${current30.orderCount} ऑर्डर)। आज की बिक्री: ₹${todayM.revenue.toLocaleString('en-IN')} (${todayM.orderCount} ऑर्डर)। पिछले 30 दिनों से पहले: ₹${prior30.revenue.toLocaleString('en-IN')}।`
        : `Last 30 days verified sales (${scopeLabel}): ₹${current30.revenue.toLocaleString('en-IN')} across ${current30.orderCount} orders (vs ₹${prior30.revenue.toLocaleString('en-IN')} in the prior 30-day window). Today: ₹${todayM.revenue.toLocaleString('en-IN')} (${todayM.orderCount} orders).`;
    } else if (intent === 'TOP_PROFIT_PRODUCTS') {
      const [prod, intel] = await Promise.all([
        this.reportsService.getProductProfitability(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: monthStart.toISOString(),
          to: now.toISOString(),
        }),
        this.inventoryService.getInventoryIntelligence(user, effectiveStoreId),
      ]);
      const bestSelling = [...prod.topSelling]
        .sort((a: any, b: any) =>
          hideCostAndProfit
            ? (b.qtySold || 0) - (a.qtySold || 0)
            : (b.grossProfit || 0) - (a.grossProfit || 0),
        )
        .slice(0, 5)
        .map((p: any) => ({
          name: this.sanitizeUntrusted(p.name, 80),
          qtySold: p.qtySold || 0,
          revenue: p.revenue || 0,
          ...(hideCostAndProfit ? {} : { grossProfit: p.grossProfit || 0 }),
        }));
      const slowMoving = [...prod.topSelling]
        .sort((a: any, b: any) => (a.qtySold || 0) - (b.qtySold || 0))
        .slice(0, 3)
        .map((p: any) => ({
          name: this.sanitizeUntrusted(p.name, 80),
          qtySold: p.qtySold || 0,
          revenue: p.revenue || 0,
        }));
      const deadStock = (intel.deadStock || []).slice(0, 5).map((d: any) => ({
        name: this.sanitizeUntrusted(d.name, 80),
        availableQty: d.availableQty,
      }));
      verifiedData = { bestSelling, slowMoving, deadStockCount: intel.deadStock.length, deadStock };

      if (bestSelling.length === 0 && deadStock.length === 0) {
        unavailableNotes.push('No product sales or slow-moving inventory records found for this month.');
        answer = isHi
          ? 'इस महीने अभी तक कोई उत्पाद बिक्री रिकॉर्ड नहीं मिली।'
          : 'No product sales recorded yet for this period.';
      } else {
        const bestLines = bestSelling
          .slice(0, 3)
          .map((p, i) =>
            hideCostAndProfit
              ? `${i + 1}. ${p.name} — ${p.qtySold} units (Revenue ₹${p.revenue.toLocaleString('en-IN')})`
              : `${i + 1}. ${p.name} — Profit ₹${(p.grossProfit || 0).toLocaleString('en-IN')} (${p.qtySold} units, Revenue ₹${p.revenue.toLocaleString('en-IN')})`,
          )
          .join('\n');
        const deadNote =
          deadStock.length > 0
            ? `\nSlow/Dead stock (0 sales in 30d): ${deadStock.map((d) => `${d.name} (${d.availableQty} units)`).join(', ')}`
            : '';
        answer = isHi
          ? `प्रोडक्ट परफॉर्मेंस:\n${bestLines || 'कोई बिक्री नहीं'}${deadStock.length > 0 ? `\nस्लो/डेड स्टॉक: ${deadStock.map((d) => `${d.name} (${d.availableQty})`).join(', ')}` : ''}`
          : `Top & slow-moving products:\n${bestLines || 'No sales this month'}${deadNote}`;
      }
    } else if (intent === 'BEST_STORE') {
      const stores = await this.businessesService.compareStores(user, effectiveBusinessId);
      const scopedStores = (
        effectiveStoreId ? stores.filter((s: any) => s.storeId === effectiveStoreId) : stores
      ).map((s: any) => ({
        storeId: s.storeId,
        storeName: this.sanitizeUntrusted(s.storeName, 80),
        city: this.sanitizeUntrusted(s.city, 60),
        orders: s.orders ?? s.orderCount ?? 0,
        revenue: s.revenue ?? 0,
        ...(hideCostAndProfit
          ? {}
          : { grossProfit: s.grossProfit ?? 0, netProfit: s.netProfit ?? 0 }),
      }));
      const sorted = [...scopedStores].sort((a: any, b: any) =>
        hideCostAndProfit
          ? (b.revenue || 0) - (a.revenue || 0)
          : (b.netProfit || b.revenue) - (a.netProfit || a.revenue),
      );
      dateRange = { label: 'All-time store ledger', from: monthStart.toISOString(), to: now.toISOString() };
      verifiedData = { stores: sorted };
      const best: any = sorted[0];
      if (!best) {
        unavailableNotes.push('No store sales records found for your scope.');
      }
      answer = !best
        ? isHi
          ? 'कोई स्टोर डेटा उपलब्ध नहीं है।'
          : 'No store performance records found yet.'
        : hideCostAndProfit
          ? isHi
            ? `सबसे बेहतर प्रदर्शन "${best.storeName}" (${best.city}) का रहा: रेवेन्यू ₹${best.revenue.toLocaleString('en-IN')} (${best.orders} ऑर्डर)।`
            : `Best performing store is ${best.storeName} (${best.city}) with ₹${best.revenue.toLocaleString('en-IN')} revenue across ${best.orders} orders.`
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
      const overdueCount = pending.filter((i) => i.dueDate < now).length;
      const topList = pending.slice(0, 5).map((i) => ({
        invoiceNumber: this.sanitizeUntrusted(i.invoiceNumber, 40),
        customerName: this.sanitizeUntrusted(i.customer?.name || 'Customer', 60),
        balance: fromPaise(Math.max(0, toPaise(i.amount) - toPaise(i.paidAmount))),
        dueDate: i.dueDate.toISOString().slice(0, 10),
        status: i.status,
      }));
      verifiedData = {
        pendingCount: pending.length,
        overdueCount,
        totalPending: fromPaise(totalDuePaise),
        topInvoices: topList,
      };
      answer =
        pending.length === 0
          ? isHi
            ? 'कोई बकाया पेमेंट पेंडिंग नहीं है।'
            : 'You have zero pending or overdue customer invoices.'
          : isHi
            ? `कुल ${pending.length} इनवॉइस (${overdueCount} ओवरड्यू) में ₹${fromPaise(totalDuePaise).toLocaleString('en-IN')} बकाया है। प्रमुख ग्राहक: ${topList.slice(0, 3).map((i) => `${i.customerName} (₹${i.balance.toLocaleString('en-IN')})`).join(', ')}।`
            : `${pending.length} invoices (${overdueCount} overdue) are pending totaling ₹${fromPaise(totalDuePaise).toLocaleString('en-IN')}. Top pending: ${topList.slice(0, 3).map((i) => `${i.customerName} (#${i.invoiceNumber}: ₹${i.balance.toLocaleString('en-IN')})`).join(', ')}.`;
    } else if (intent === 'PAYMENT_RECOVERY_PERFORMANCE') {
      dateRange = { label: 'All recovery history + active queue', from: thirtyDaysAgo.toISOString(), to: now.toISOString() };
      const [reminders, invoiceCounts, rule] = await Promise.all([
        this.prisma.paymentReminder.findMany({
          where: {
            organizationId: orgId,
            invoice: {
              ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
              ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
            },
          },
          select: { status: true, deliveryStatus: true, replyClass: true },
        }),
        this.prisma.invoice.groupBy({
          by: ['status'],
          where: {
            organizationId: orgId,
            ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
            ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
          },
          _count: { _all: true },
        }),
        this.prisma.automationRule.findFirst({
          where: { organizationId: orgId, triggerType: 'OVERDUE_PAYMENT_RECOVERY' },
        }),
      ]);
      const statusMap: Record<string, number> = {};
      let paidCancelled = 0;
      for (const r of reminders) {
        statusMap[r.status] = (statusMap[r.status] || 0) + 1;
        if (r.deliveryStatus === 'PAID_CANCELLED') paidCancelled += 1;
      }
      const invStatus: Record<string, number> = {};
      for (const c of invoiceCounts) invStatus[c.status] = c._count._all;

      verifiedData = {
        automationEnabled: rule ? rule.isEnabled : false,
        totalReminders: reminders.length,
        scheduled: statusMap.SCHEDULED || 0,
        awaitingApproval: statusMap.AWAITING_OWNER_APPROVAL || 0,
        sentOrDelivered: (statusMap.SENT || 0) + (statusMap.DELIVERED || 0) + (statusMap.READ || 0),
        simulated: statusMap.SIMULATED || 0,
        failed: statusMap.FAILED || 0,
        paidCancelled,
        paidInvoices: invStatus.PAID || 0,
        overdueOrPendingInvoices:
          (invStatus.PENDING || 0) + (invStatus.PARTIAL || 0) + (invStatus.OVERDUE || 0),
      };
      if (reminders.length === 0) {
        unavailableNotes.push('No automated or manual payment recovery reminders have been sent or queued yet.');
      }
      answer = isHi
        ? `पेमेंट रिकवरी स्थिति (${verifiedData.automationEnabled ? 'ऑटोमेशन चालू' : 'रुका हुआ'}): कुल ${reminders.length} रिमाइंडर — ${verifiedData.sentOrDelivered} भेजे गए, ${verifiedData.simulated} सिमुलेटेड, ${verifiedData.scheduled} शेड्यूल्ड, ${verifiedData.failed} असफल, और ${paidCancelled} पेमेंट मिलने के बाद ऑटो-रद्द किए गए।`
        : `Payment Recovery Performance (Automation ${verifiedData.automationEnabled ? 'Active' : 'Paused'}): ${reminders.length} total reminders — ${verifiedData.sentOrDelivered} live sent/delivered, ${verifiedData.simulated} simulated, ${verifiedData.scheduled} queued, ${verifiedData.awaitingApproval} awaiting owner approval, ${verifiedData.failed} failed, and ${paidCancelled} auto-cancelled after full payment.`;
    } else if (intent === 'WEEKLY_MONTHLY_YEARLY_PROFIT') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const twoWeeksAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
      const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      const yearStart = new Date(now.getFullYear(), 0, 1);

      const [weekCur, weekPrev, monthCur, monthPrev, ytd] = await Promise.all([
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: weekAgo.toISOString(),
          to: now.toISOString(),
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: twoWeeksAgo.toISOString(),
          to: new Date(weekAgo.getTime() - 1).toISOString(),
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: monthStart.toISOString(),
          to: now.toISOString(),
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: prevMonthStart.toISOString(),
          to: prevMonthEnd.toISOString(),
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: yearStart.toISOString(),
          to: now.toISOString(),
        }),
      ]);

      const momGrowthPct =
        monthPrev.revenue > 0
          ? Number((((monthCur.revenue - monthPrev.revenue) / monthPrev.revenue) * 100).toFixed(2))
          : null;
      const wowGrowthPct =
        weekPrev.revenue > 0
          ? Number((((weekCur.revenue - weekPrev.revenue) / weekPrev.revenue) * 100).toFixed(2))
          : null;

      dateRange = { label: 'Weekly, Monthly & YTD Comparison', from: yearStart.toISOString(), to: now.toISOString() };
      verifiedData = {
        weekly: { revenue: weekCur.revenue, netProfit: weekCur.netProfit, orders: weekCur.orderCount, priorWeekRevenue: weekPrev.revenue, growthPct: wowGrowthPct },
        monthly: { revenue: monthCur.revenue, grossProfit: monthCur.grossProfit, netProfit: monthCur.netProfit, expenses: monthCur.expenses, priorMonthRevenue: monthPrev.revenue, growthPct: momGrowthPct },
        yearly: { revenue: ytd.revenue, grossProfit: ytd.grossProfit, netProfit: ytd.netProfit, orders: ytd.orderCount },
      };
      if (monthPrev.revenue === 0 && monthCur.revenue === 0) {
        unavailableNotes.push('No recorded sales found for current or prior month.');
      }
      answer = isHi
        ? `साप्ताहिक/मासिक/वार्षिक लाभ (${scopeLabel}):\n• पिछले 7 दिन: रेवेन्यू ₹${weekCur.revenue.toLocaleString('en-IN')}, नेट प्रॉफिट ₹${weekCur.netProfit.toLocaleString('en-IN')}\n• इस माह (MTD): रेवेन्यू ₹${monthCur.revenue.toLocaleString('en-IN')} (पिछले माह: ₹${monthPrev.revenue.toLocaleString('en-IN')}), नेट प्रॉफिट ₹${monthCur.netProfit.toLocaleString('en-IN')}\n• इस वर्ष (YTD): रेवेन्यू ₹${ytd.revenue.toLocaleString('en-IN')}, नेट प्रॉफिट ₹${ytd.netProfit.toLocaleString('en-IN')}`
        : `Multi-Period Profit & Growth (${scopeLabel}):\n• Last 7 days: Revenue ₹${weekCur.revenue.toLocaleString('en-IN')}, Net Profit ₹${weekCur.netProfit.toLocaleString('en-IN')}${wowGrowthPct !== null ? ` (${wowGrowthPct >= 0 ? '+' : ''}${wowGrowthPct}% WoW)` : ''}\n• This Month vs Last Month: Revenue ₹${monthCur.revenue.toLocaleString('en-IN')} vs ₹${monthPrev.revenue.toLocaleString('en-IN')}${momGrowthPct !== null ? ` (${momGrowthPct >= 0 ? '+' : ''}${momGrowthPct}% MoM)` : ''}, Net Profit ₹${monthCur.netProfit.toLocaleString('en-IN')}\n• Year-to-Date: Revenue ₹${ytd.revenue.toLocaleString('en-IN')}, Net Profit ₹${ytd.netProfit.toLocaleString('en-IN')}.`;
    } else if (intent === 'CUSTOMER_INTELLIGENCE') {
      const custIntel = await this.getCustomerIntelligence(user, {
        businessId: effectiveBusinessId,
        storeId: effectiveStoreId,
      });
      dateRange = { label: 'Customer Ledger & Purchase History', from: monthStart.toISOString(), to: now.toISOString() };
      verifiedData = custIntel;
      if (custIntel.totalCustomers === 0) {
        unavailableNotes.push('No customer profiles recorded yet for this scope.');
      }
      answer = isHi
        ? `ग्राहक विश्लेषण (${scopeLabel}): कुल ${custIntel.totalCustomers} ग्राहक — ${custIntel.repeatCustomers.length} नियमित (Repeat), ${custIntel.highValueCustomers.length} उच्च-मूल्य (High-Value), ${custIntel.inactiveCustomers.length} निष्क्रिय (>30 दिन)। कुल बकाया ₹${custIntel.totalOutstanding.toLocaleString('en-IN')}। (प्रमोशनल संदेश के लिए ग्राहक की सहमति और मालिक की अनुमति अनिवार्य है।)`
        : `Customer Intelligence (${scopeLabel}): ${custIntel.totalCustomers} customers tracked — ${custIntel.repeatCustomers.length} repeat buyers, ${custIntel.highValueCustomers.length} high-value VIPs, ${custIntel.inactiveCustomers.length} inactive (>30d), and ₹${custIntel.totalOutstanding.toLocaleString('en-IN')} total outstanding. Promotional WhatsApp campaigns require explicit customer opt-in and owner approval.`;
    } else if (intent === 'BUSINESS_RECOMMENDATIONS') {
      const recRes = await this.getActionableRecommendations(user, {
        businessId: effectiveBusinessId,
        storeId: effectiveStoreId,
      });
      dateRange = { label: 'Last 30 days verified metrics', from: thirtyDaysAgo.toISOString(), to: now.toISOString() };
      verifiedData = recRes;
      answer =
        recRes.recommendations.length === 0
          ? isHi
            ? 'डेटा के आधार पर अभी कोई तत्काल जोखिम या बदलाव आवश्यक नहीं है।'
            : 'Verified records look balanced; no urgent operational changes flagged.'
          : (isHi ? 'सत्यापित डेटा पर आधारित सुझाव:\n' : 'Data-Grounded Business Recommendations (owner approval required before execution):\n') +
            recRes.recommendations.map((r: any, i: number) => `${i + 1}. ${r.title}: ${r.detail}`).join('\n');
    } else if (intent === 'LOW_STOCK_REORDER') {
      const intel = await this.inventoryService.getInventoryIntelligence(user, effectiveStoreId);
      const lowItems = (intel.lowStockAlerts || []).slice(0, 6).map((p: any) => ({
        name: this.sanitizeUntrusted(p.name, 80),
        availableQty: p.availableQty,
        minStockLevel: p.minStockLevel,
      }));
      const outOfStock = (intel.outOfStockAlerts || []).slice(0, 6).map((p: any) => ({
        name: this.sanitizeUntrusted(p.name, 80),
        availableQty: p.availableQty,
      }));
      const overstock = (intel.overstockAlerts || []).slice(0, 5).map((p: any) => ({
        name: this.sanitizeUntrusted(p.name, 80),
        availableQty: p.availableQty,
        daysOfCover: p.daysOfCover,
      }));
      verifiedData = {
        lowStockCount: (intel.lowStockAlerts || []).length,
        outOfStockCount: (intel.outOfStockAlerts || []).length,
        overstockCount: (intel.overstockAlerts || []).length,
        hasSufficientHistory: Boolean(intel.hasSufficientHistory),
        forecastNote: intel.forecastNote || null,
        lowStockItems: lowItems,
        outOfStockItems: outOfStock,
        overstockItems: overstock,
        expiringSoonCount: (intel.expiringBatches || []).length,
        reorderSuggestions: (intel.reorderSuggestions || []).slice(0, 5).map((r: any) => ({
          name: this.sanitizeUntrusted(r.name, 80),
          suggestedOrderQty: r.suggestedOrderQty ?? r.suggestedQty,
        })),
      };
      if (intel.hasSufficientHistory === false && intel.forecastNote) {
        unavailableNotes.push(intel.forecastNote);
      }
      answer =
        lowItems.length === 0 && (intel.reorderSuggestions || []).length === 0 && outOfStock.length === 0
          ? isHi
            ? 'सभी प्रोडक्ट्स का स्टॉक पर्याप्त है।'
            : 'All products currently have healthy stock levels.'
          : isHi
            ? `${outOfStock.length} आउट-ऑफ-स्टॉक और ${lowItems.length} कम स्टॉक प्रोडक्ट्स हैं (${overstock.length} ओवरस्टॉक)। रीऑर्डर सुझाव: ${lowItems.slice(0, 4).map((p) => `${p.name} (बचा: ${p.availableQty})`).join(', ')}।`
            : `${outOfStock.length} out-of-stock, ${lowItems.length} low-stock, and ${overstock.length} overstock item(s). Low stock: ${lowItems.slice(0, 4).map((p) => `${p.name} (${p.availableQty} left / min ${p.minStockLevel})`).join(', ')}.${intel.forecastNote ? ` (${intel.forecastNote})` : ''}`;
    } else if (intent === 'LOSS_OR_WASTE') {
      const [prod, intel, monthMetrics] = await Promise.all([
        this.reportsService.getProductProfitability(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: monthStart.toISOString(),
          to: now.toISOString(),
        }),
        this.inventoryService.getInventoryIntelligence(user, effectiveStoreId),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: monthStart.toISOString(),
          to: now.toISOString(),
        }),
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
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: monthStart.toISOString(),
        to: now.toISOString(),
      });
      verifiedData = { totalExpenses: m.expenses, breakdown: m.expenseBreakdown };
      const cats = m.expenseBreakdown
        .map((c: any) => `${this.sanitizeUntrusted(c.category, 40)}: ₹${c.amount.toLocaleString('en-IN')}`)
        .join(', ');
      answer = isHi
        ? `इस महीने कुल खर्च ₹${m.expenses.toLocaleString('en-IN')} है। ${cats || 'कोई श्रेणी दर्ज नहीं।'}`
        : `This month's total operating expenses are ₹${m.expenses.toLocaleString('en-IN')}. ${cats ? `Breakdown: ${cats}` : 'No expense entries logged this month.'}`;
    } else if (intent === 'PURCHASE_EXPENSE_TRENDS') {
      dateRange = { label: 'Last 30 days vs prior 30 days', from: thirtyDaysAgo.toISOString(), to: now.toISOString() };
      const priorEnd = new Date(thirtyDaysAgo.getTime() - 1);
      const basePurchaseWhere: any = {
        organizationId: orgId,
        isReturn: false,
        ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
        ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
      };

      const [currPurchases, prevPurchases, currProfit, prevProfit] = await Promise.all([
        this.prisma.purchase.aggregate({
          where: { ...basePurchaseWhere, purchaseDate: { gte: thirtyDaysAgo, lte: now } },
          _sum: { totalAmount: true, paidAmount: true },
          _count: { _all: true },
        }),
        this.prisma.purchase.aggregate({
          where: { ...basePurchaseWhere, purchaseDate: { gte: sixtyDaysAgo, lte: priorEnd } },
          _sum: { totalAmount: true },
          _count: { _all: true },
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: thirtyDaysAgo.toISOString(),
          to: now.toISOString(),
        }),
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: sixtyDaysAgo.toISOString(),
          to: priorEnd.toISOString(),
        }),
      ]);

      const purchase30 = fromPaise(toPaise(currPurchases._sum.totalAmount || 0));
      const paid30 = fromPaise(toPaise(currPurchases._sum.paidAmount || 0));
      const purchasePrev30 = fromPaise(toPaise(prevPurchases._sum.totalAmount || 0));

      verifiedData = {
        purchaseCount30d: currPurchases._count._all,
        purchaseSpend30d: purchase30,
        purchasePaid30d: paid30,
        supplierPayable30d: fromPaise(Math.max(0, toPaise(purchase30) - toPaise(paid30))),
        priorPurchaseSpend30d: purchasePrev30,
        operatingExpenses30d: currProfit.expenses,
        priorOperatingExpenses30d: prevProfit.expenses,
        expenseBreakdown: currProfit.expenseBreakdown,
      };
      if (currPurchases._count._all === 0 && currProfit.expenses === 0) {
        unavailableNotes.push('No purchase orders or operating expenses logged in the last 30 days.');
      }
      answer = isHi
        ? `पिछले 30 दिनों का खरीद व खर्च ट्रेंड: ${currPurchases._count._all} खरीद ऑर्डर में ₹${purchase30.toLocaleString('en-IN')} (पिछले 30 दिनों में ₹${purchasePrev30.toLocaleString('en-IN')}) और ऑपरेटिंग खर्च ₹${currProfit.expenses.toLocaleString('en-IN')} (पिछले 30 दिनों में ₹${prevProfit.expenses.toLocaleString('en-IN')}) रहा।`
        : `30-Day Purchase & Expense Trends: ${currPurchases._count._all} purchases totaling ₹${purchase30.toLocaleString('en-IN')} (prior 30d: ₹${purchasePrev30.toLocaleString('en-IN')}; unpaid supplier balance: ₹${verifiedData.supplierPayable30d.toLocaleString('en-IN')}). Operating expenses: ₹${currProfit.expenses.toLocaleString('en-IN')} (prior 30d: ₹${prevProfit.expenses.toLocaleString('en-IN')}).`;
    } else if (intent === 'AD_CAMPAIGN_PERFORMANCE') {
      dateRange = { label: 'All saved ad campaigns', from: monthStart.toISOString(), to: now.toISOString() };
      const campaigns = await this.prisma.adCampaign.findMany({
        where: {
          organizationId: orgId,
          ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
          ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
        },
        select: {
          id: true,
          name: true,
          platform: true,
          status: true,
          dailyBudget: true,
          totalBudget: true,
          objective: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      });

      const byStatus: Record<string, number> = {};
      const byPlatform: Record<string, number> = {};
      let totalPlannedPaise = 0;
      for (const c of campaigns) {
        byStatus[c.status] = (byStatus[c.status] || 0) + 1;
        byPlatform[c.platform] = (byPlatform[c.platform] || 0) + 1;
        totalPlannedPaise += toPaise(c.totalBudget);
      }

      verifiedData = {
        campaignCount: campaigns.length,
        byStatus,
        byPlatform,
        totalPlannedBudget: fromPaise(totalPlannedPaise),
        campaigns: campaigns.slice(0, 5).map((c) => ({
          name: this.sanitizeUntrusted(c.name, 80),
          platform: c.platform,
          status: c.status,
          dailyBudget: Number(c.dailyBudget),
          totalBudget: Number(c.totalBudget),
        })),
      };
      unavailableNotes.push(
        campaigns.length === 0
          ? 'No ad campaigns have been created in your workspace yet.'
          : 'Live external Meta/Google ad spend, clicks, and ROAS metrics are unavailable until ad accounts are actively connected and synced.',
      );
      answer =
        campaigns.length === 0
          ? isHi
            ? 'आपके बिज़नेस में अभी कोई Ad Campaign नहीं बनाया गया है।'
            : 'No ad campaigns found in your workspace yet. External ad spend/clicks telemetry is unavailable.'
          : isHi
            ? `कुल ${campaigns.length} Ad Campaigns दर्ज हैं (कुल नियोजित बजट ₹${verifiedData.totalPlannedBudget.toLocaleString('en-IN')})। स्थिति: ${Object.entries(byStatus).map(([k, v]) => `${k}: ${v}`).join(', ')}। लाइव क्लिक्स/ROAS के लिए बाहरी Ad Account कनेक्ट होना आवश्यक है।`
            : `Found ${campaigns.length} Ad Campaigns with ₹${verifiedData.totalPlannedBudget.toLocaleString('en-IN')} planned budget (${Object.entries(byStatus).map(([k, v]) => `${k}: ${v}`).join(', ')}). Note: live impressions, clicks, and ROAS depend on external Meta/Google Ad account sync and are currently unavailable.`;
    } else {
      const [m, lowStockCount, pendingCount, campaignCount] = await Promise.all([
        this.reportsService.getDailyProfit(user, {
          storeId: effectiveStoreId,
          businessId: effectiveBusinessId,
          from: monthStart.toISOString(),
          to: now.toISOString(),
        }),
        this.prisma.product.count({
          where: {
            organizationId: orgId,
            deletedAt: null,
            availableQty: { lte: 5 },
            ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
            ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
          },
        }),
        this.prisma.invoice.count({
          where: {
            organizationId: orgId,
            status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL, InvoiceStatus.OVERDUE] },
            ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
            ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
          },
        }),
        this.prisma.adCampaign.count({
          where: {
            organizationId: orgId,
            ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
            ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
          },
        }),
      ]);

      verifiedData = {
        revenue: m.revenue,
        orderCount: m.orderCount,
        lowStockEstimateCount: lowStockCount,
        pendingInvoiceCount: pendingCount,
        adCampaignCount: campaignCount,
        ...(hideCostAndProfit
          ? {}
          : {
              grossProfit: m.grossProfit,
              expenses: m.expenses,
              netProfit: m.netProfit,
            }),
      };

      answer = hideCostAndProfit
        ? isHi
          ? `इस महीने का सत्यापित सार (${scopeLabel}): रेवेन्यू ₹${m.revenue.toLocaleString('en-IN')} (${m.orderCount} ऑर्डर), बकाया इनवॉइस: ${pendingCount}, Ad Campaigns: ${campaignCount}।`
          : `This month's verified summary (${scopeLabel}): Revenue ₹${m.revenue.toLocaleString('en-IN')} (${m.orderCount} orders), Pending invoices: ${pendingCount}, Ad campaigns: ${campaignCount}.`
        : isHi
          ? `इस महीने का सत्यापित सार:\n• रेवेन्यू: ₹${m.revenue.toLocaleString('en-IN')}\n• ग्रॉस प्रॉफिट: ₹${m.grossProfit.toLocaleString('en-IN')}\n• खर्च: ₹${m.expenses.toLocaleString('en-IN')}\n• नेट प्रॉफिट: ₹${m.netProfit.toLocaleString('en-IN')}`
          : `This month's verified summary:\n• Revenue: ₹${m.revenue.toLocaleString('en-IN')} (${m.orderCount} orders)\n• Gross Profit: ₹${m.grossProfit.toLocaleString('en-IN')}\n• Expenses: ₹${m.expenses.toLocaleString('en-IN')}\n• Net Profit: ₹${m.netProfit.toLocaleString('en-IN')}\n• Pending Invoices: ${pendingCount}`;
    }

    if (hideCostAndProfit) {
      verifiedData = this.redactCostFields(verifiedData);
    }

    const recentHistory = dto.newConversation
      ? []
      : await this.prisma.aiConversation.findMany({
          where: {
            organizationId: orgId,
            userId: user.id,
            ...(effectiveBusinessId ? { businessId: effectiveBusinessId } : {}),
            ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: 4,
          select: { question: true, answer: true },
        });

    const usageStats = await this.getUsageSummary(user);
    const defaultFollowUps = this.buildFollowUps(intent, isHi, hideCostAndProfit);
    const generatedAt = now.toISOString();
    const complexity = this.detectComplexity(intent, cleanQuestion);
    let mode: AdvisorResponseMeta['mode'] = 'deterministic-fallback';
    let provider = process.env.AI_PROVIDER?.trim() || 'openai';
    let model = process.env.AI_MODEL?.trim() || 'gpt-4o-mini';
    let fallbackReason: string | null = usageStats.limitReached
      ? 'monthly_token_limit_reached'
      : 'ai_service_not_configured';
    let followUps = defaultFollowUps;
    let recordedTokens = 120;
    let recordedCostInr = 0.05;

    if (usageStats.limitReached) {
      unavailableNotes.push(
        `Monthly AI LLM quota (${usageStats.tokenLimit.toLocaleString('en-IN')} tokens) reached for your ₹299 plan; serving verified deterministic analytics at zero extra cost.`,
      );
    }

    const aiServiceUrl = process.env.AI_SERVICE_URL?.trim();
    const llmTimeoutMs = Math.max(2000, Number(process.env.AI_LLM_TIMEOUT_MS) || 12000);

    if (aiServiceUrl && !usageStats.limitReached) {
      try {
        const resp = await fetch(`${aiServiceUrl.replace(/\/$/, '')}/ai/explain-advisor`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: cleanQuestion,
            language: lang,
            intent,
            complexity,
            metrics: verifiedData,
            history: [...recentHistory].reverse().map((h) => ({
              question: this.sanitizeUntrusted(h.question, 300),
              answer: this.sanitizeUntrusted(h.answer, 400),
            })),
            role: user.tenantRole || user.globalRole,
            scopeLabel,
            dateRange,
            generatedAt,
            hideCostAndProfit,
            unavailableNotes,
            suggestedFollowUps: defaultFollowUps,
            deterministicAnswer: answer,
          }),
          signal: AbortSignal.timeout(llmTimeoutMs),
        });
        if (resp.ok) {
          const parsed = (await resp.json()) as {
            usedLlm?: boolean;
            answer?: string;
            provider?: string;
            model?: string;
            followUps?: string[];
            fallbackReason?: string | null;
            totalTokens?: number;
            estimatedCostInr?: number;
          };
          if (parsed.provider) provider = parsed.provider;
          if (parsed.model) model = parsed.model;
          if (Array.isArray(parsed.followUps) && parsed.followUps.length > 0) {
            followUps = parsed.followUps.slice(0, 3);
          }
          if (
            parsed.usedLlm === true &&
            typeof parsed.answer === 'string' &&
            parsed.answer.trim()
          ) {
            answer = parsed.answer.trim();
            mode = 'live-llm';
            fallbackReason = null;
            recordedTokens = Math.max(100, Number(parsed.totalTokens) || 420);
            recordedCostInr = Number(parsed.estimatedCostInr) || 0.35;
          } else {
            fallbackReason = parsed.fallbackReason || 'deterministic_mode';
          }
        } else {
          fallbackReason = `ai_service_http_${resp.status}`;
        }
      } catch (err: any) {
        const errName = err?.name === 'TimeoutError' ? 'ai_service_timeout' : 'ai_service_unreachable';
        fallbackReason = errName;
        this.logger.warn(
          JSON.stringify({
            event: 'ai_advisor_fallback',
            reason: errName,
            organizationId: orgId,
            intent,
          }),
        );
      }
    }

    const meta: AdvisorResponseMeta = {
      mode,
      provider,
      model,
      fallbackReason,
      dateRange,
      generatedAt,
      scopeLabel,
      hideCostAndProfit,
      unavailableNotes,
      followUps,
      cached: false,
      tokensUsed: recordedTokens,
      estimatedCostInr: recordedCostInr,
      monthlyUsage: {
        usedTokens: usageStats.tokensUsed + recordedTokens,
        limitTokens: usageStats.tokenLimit,
        limitReached: usageStats.tokensUsed + recordedTokens >= usageStats.tokenLimit,
      },
    };

    const storedPayload = {
      ...verifiedData,
      meta,
    };

    const conversation = await this.prisma.$transaction(async (tx) => {
      const conv = await tx.aiConversation.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          businessId: effectiveBusinessId || null,
          storeId: effectiveStoreId || null,
          question: cleanQuestion,
          intent,
          sqlOrMetricSummary: storedPayload as any,
          answer,
          language: lang,
        },
      });
      await tx.usageRecord.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          feature: 'AI_BUSINESS_ADVISOR',
          tokensUsed: recordedTokens,
          estimatedCostInr: recordedCostInr,
          metadata: { intent, language: lang, mode, provider, model, complexity },
        },
      });
      return conv;
    });

    if (this.auditService) {
      await this.auditService
        .log({
          organizationId: orgId,
          actorId: user.id,
          actorRole: user.tenantRole || user.globalRole,
          action: 'AI_ADVISOR_QUERY',
          entityType: 'AiConversation',
          entityId: conversation.id,
          afterJson: { intent, mode, tokensUsed: recordedTokens, hideCostAndProfit },
        })
        .catch(() => {});
    }

    const responseObj = { ...conversation, meta };
    this.responseCache.set(cacheKey, { expiresAt: Date.now() + 90 * 1000, payload: responseObj });
    return responseObj;
  }

  async getAdvisorStatus(user: RequestUser) {
    this.ensureOrg(user);
    const aiServiceUrl = process.env.AI_SERVICE_URL?.trim();
    const providerFallback = process.env.AI_PROVIDER?.trim() || 'openai';
    const modelFallback = process.env.AI_MODEL?.trim() || 'gpt-4o-mini';
    const usage = await this.getUsageSummary(user);

    if (!aiServiceUrl) {
      return {
        serviceReachable: false,
        llmConfigured: false,
        mode: 'deterministic-fallback',
        provider: providerFallback,
        model: modelFallback,
        usage,
      };
    }

    try {
      const resp = await fetch(`${aiServiceUrl.replace(/\/$/, '')}/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          llmConfigured?: boolean;
          mode?: string;
          llmProvider?: string;
          llmModel?: string;
        };
        return {
          serviceReachable: true,
          llmConfigured: Boolean(data.llmConfigured),
          mode: data.llmConfigured ? 'live-llm' : 'deterministic-fallback',
          provider: data.llmProvider || providerFallback,
          model: data.llmModel || modelFallback,
          usage,
        };
      }
    } catch {
      // fall through cleanly
    }

    return {
      serviceReachable: false,
      llmConfigured: Boolean(process.env.AI_API_KEY?.trim()),
      mode: 'deterministic-fallback',
      provider: providerFallback,
      model: modelFallback,
      usage,
    };
  }

  async getCustomerIntelligence(
    user: RequestUser,
    scope?: { businessId?: string; storeId?: string },
  ) {
    const orgId = this.ensureOrg(user);
    if (
      user.tenantRole === TenantRole.STAFF ||
      user.tenantRole === TenantRole.AGENCY_STAFF
    ) {
      throw new ForbiddenException('Customer intelligence analytics are restricted for Staff roles');
    }

    const effectiveBusinessId =
      user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId
        ? user.assignedBusinessId
        : scope?.businessId;
    const effectiveStoreId =
      user.tenantRole === TenantRole.STORE_MANAGER && user.assignedStoreId
        ? user.assignedStoreId
        : scope?.storeId;

    if (typeof this.prisma.customer?.findMany !== 'function') {
      return {
        totalCustomers: 0,
        totalOutstanding: 0,
        optInConsentCount: 0,
        repeatCustomers: [],
        highValueCustomers: [],
        inactiveCustomers: [],
        overdueCustomers: [],
        retentionNote: 'Promotional outreach requires customer opt-in and explicit owner approval.',
      };
    }

    const now = new Date();
    const inactiveCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const customers = await this.prisma.customer.findMany({
      where: {
        organizationId: orgId,
        deletedAt: null,
        ...(effectiveStoreId ? { storeId: effectiveStoreId } : {}),
        ...(effectiveBusinessId && !effectiveStoreId ? { businessId: effectiveBusinessId } : {}),
      },
      include: {
        sales: {
          orderBy: { saleDate: 'desc' },
          select: { totalAmount: true, saleDate: true },
        },
        invoices: {
          where: { status: { in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIAL, InvoiceStatus.OVERDUE] } },
          select: { amount: true, paidAmount: true, dueDate: true },
        },
      },
      take: 250,
    });

    const repeatCustomers: any[] = [];
    const highValueCustomers: any[] = [];
    const inactiveCustomers: any[] = [];
    const overdueCustomers: any[] = [];
    let totalOutstandingPaise = 0;
    let optInConsentCount = 0;

    for (const c of customers) {
      if (c.whatsappOptIn) optInConsentCount += 1;
      const orderCount = c.sales.length;
      const lifetimeSpendPaise = c.sales.reduce((s, row) => s + toPaise(row.totalAmount), 0);
      const lastOrderAt = c.sales[0]?.saleDate ?? null;
      const duePaise = c.invoices.reduce(
        (s, inv) => s + Math.max(0, toPaise(inv.amount) - toPaise(inv.paidAmount)),
        0,
      );
      totalOutstandingPaise += duePaise;

      const summary = {
        customerId: c.id,
        name: this.sanitizeUntrusted(c.name, 80),
        orderCount,
        lifetimeSpend: fromPaise(lifetimeSpendPaise),
        outstandingBalance: fromPaise(duePaise),
        whatsappOptIn: c.whatsappOptIn,
        lastOrderAt: lastOrderAt ? lastOrderAt.toISOString() : null,
      };

      if (orderCount >= 2) repeatCustomers.push(summary);
      if (lifetimeSpendPaise > 0) highValueCustomers.push(summary);
      if (!lastOrderAt || lastOrderAt < inactiveCutoff) inactiveCustomers.push(summary);
      if (duePaise > 0) overdueCustomers.push(summary);
    }

    highValueCustomers.sort((a, b) => b.lifetimeSpend - a.lifetimeSpend);
    repeatCustomers.sort((a, b) => b.orderCount - a.orderCount);
    overdueCustomers.sort((a, b) => b.outstandingBalance - a.outstandingBalance);

    return {
      totalCustomers: customers.length,
      totalOutstanding: fromPaise(totalOutstandingPaise),
      optInConsentCount,
      repeatCustomers: repeatCustomers.slice(0, 8),
      highValueCustomers: highValueCustomers.slice(0, 8),
      inactiveCustomers: inactiveCustomers.slice(0, 8),
      overdueCustomers: overdueCustomers.slice(0, 8),
      retentionNote:
        'Promotional messages or reminders require explicit customer WhatsApp opt-in consent and business owner approval.',
    };
  }

  async getActionableRecommendations(
    user: RequestUser,
    scope?: { businessId?: string; storeId?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const hideCost = !this.canViewCostAndProfit(user);
    const effectiveBusinessId =
      user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId
        ? user.assignedBusinessId
        : scope?.businessId;
    const effectiveStoreId =
      user.tenantRole === TenantRole.STORE_MANAGER && user.assignedStoreId
        ? user.assignedStoreId
        : scope?.storeId;

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const [profit, prod, intel, stores, cust] = await Promise.all([
      this.reportsService.getDailyProfit(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: monthStart.toISOString(),
        to: now.toISOString(),
      }),
      this.reportsService.getProductProfitability(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: monthStart.toISOString(),
        to: now.toISOString(),
      }),
      this.inventoryService.getInventoryIntelligence(user, effectiveStoreId),
      this.businessesService.compareStores(user, effectiveBusinessId),
      this.getCustomerIntelligence(user, scope),
    ]);

    const recommendations: Array<{
      id: string;
      category: string;
      title: string;
      detail: string;
      requiresOwnerApproval: boolean;
    }> = [];

    if ((intel.reorderSuggestions || []).length > 0) {
      const top = intel.reorderSuggestions[0];
      recommendations.push({
        id: 'restock',
        category: 'INVENTORY',
        title: `Restock ${this.sanitizeUntrusted(top.name, 60)}`,
        detail: `Current stock is ${top.availableQty} vs reorder point ${top.reorderPoint ?? top.minStockLevel ?? 5}. Suggested purchase quantity: ${top.suggestedOrderQty ?? top.suggestedQty} units. (${intel.forecastNote || 'Purchase order requires owner confirmation.'})`,
        requiresOwnerApproval: true,
      });
    }

    if (cust.overdueCustomers.length > 0) {
      recommendations.push({
        id: 'overdue',
        category: 'PAYMENT_RECOVERY',
        title: `Follow up on ₹${cust.totalOutstanding.toLocaleString('en-IN')} pending receivables`,
        detail: `${cust.overdueCustomers.length} customer(s) have pending balances (largest: ${cust.overdueCustomers[0].name} ₹${cust.overdueCustomers[0].outstandingBalance.toLocaleString('en-IN')}). Send WhatsApp reminders only to opted-in customers after owner approval.`,
        requiresOwnerApproval: true,
      });
    }

    if (!hideCost && (prod.lossMaking || []).length > 0) {
      recommendations.push({
        id: 'low_margin',
        category: 'PRICING',
        title: `Review ${prod.lossMaking.length} low-margin / loss-making product(s)`,
        detail: `Top flagged item "${this.sanitizeUntrusted(prod.lossMaking[0].name, 60)}" has thin or negative gross margin this month. Owner review required before updating selling prices.`,
        requiresOwnerApproval: true,
      });
    }

    if (!hideCost && profit.expenses > 0 && profit.grossProfit > 0 && profit.expenses > profit.grossProfit * 0.6) {
      recommendations.push({
        id: 'expenses',
        category: 'EXPENSES',
        title: 'Audit high operating expense ratio',
        detail: `Month-to-date expenses (₹${profit.expenses.toLocaleString('en-IN')}) represent ${calcPercentage(toPaise(profit.expenses), toPaise(profit.grossProfit))}% of gross profit (₹${profit.grossProfit.toLocaleString('en-IN')}).`,
        requiresOwnerApproval: false,
      });
    }

    if ((intel.deadStock || []).length > 0) {
      recommendations.push({
        id: 'dead_stock',
        category: 'TURNOVER',
        title: `Move ${intel.deadStock.length} slow / dead-stock SKU(s)`,
        detail: `${intel.deadStock[0].name} and ${Math.max(0, intel.deadStock.length - 1)} other item(s) had zero 30-day sales. Consider targeted clearance offers (owner approval required before launching promotions).`,
        requiresOwnerApproval: true,
      });
    }

    if (stores.length >= 2) {
      const sorted = [...stores].sort((a: any, b: any) => (b.revenue || 0) - (a.revenue || 0));
      const topSt = sorted[0];
      const lowSt = sorted[sorted.length - 1];
      if ((topSt?.revenue || 0) > (lowSt?.revenue || 0) * 1.5) {
        recommendations.push({
          id: 'store_gap',
          category: 'STORES',
          title: `Benchmark ${lowSt.storeName} against ${topSt.storeName}`,
          detail: `${topSt.storeName} recorded ₹${(topSt.revenue || 0).toLocaleString('en-IN')} vs ${lowSt.storeName} at ₹${(lowSt.revenue || 0).toLocaleString('en-IN')}.`,
          requiresOwnerApproval: false,
        });
      }
    }

    if (cust.inactiveCustomers.length > 0 && cust.optInConsentCount > 0) {
      recommendations.push({
        id: 'retention',
        category: 'RETENTION',
        title: `Re-engage ${cust.inactiveCustomers.length} inactive customer(s)`,
        detail: `${cust.optInConsentCount} customer(s) have active WhatsApp opt-in consent. Promotional outreach requires explicit owner approval.`,
        requiresOwnerApproval: true,
      });
    }

    return {
      organizationId: orgId,
      generatedAt: now.toISOString(),
      hideCostAndProfit: hideCost,
      recommendations,
      disclaimer:
        'Recommendations are analytical observations from verified historical records and never guarantee future sales or profit growth.',
    };
  }

  async getAnalyticsOverview(
    user: RequestUser,
    query: { businessId?: string; storeId?: string; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    if (
      user.tenantRole === TenantRole.STAFF ||
      user.tenantRole === TenantRole.AGENCY_STAFF
    ) {
      throw new ForbiddenException('Analytics overview is restricted for Staff accounts');
    }

    const hideCost = !this.canViewCostAndProfit(user);
    const effectiveBusinessId =
      user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId
        ? user.assignedBusinessId
        : query.businessId;
    const effectiveStoreId =
      user.tenantRole === TenantRole.STORE_MANAGER && user.assignedStoreId
        ? user.assignedStoreId
        : query.storeId;

    const end = query.to ? new Date(query.to) : new Date();
    const start = query.from
      ? new Date(query.from)
      : new Date(new Date(end).setDate(end.getDate() - 29));

    const [windowProfit, stores, intel, recs, usage] = await Promise.all([
      this.reportsService.getDailyProfit(user, {
        storeId: effectiveStoreId,
        businessId: effectiveBusinessId,
        from: start.toISOString(),
        to: end.toISOString(),
      }),
      this.businessesService.compareStores(user, effectiveBusinessId),
      this.inventoryService.getInventoryIntelligence(user, effectiveStoreId),
      this.getActionableRecommendations(user, {
        businessId: effectiveBusinessId,
        storeId: effectiveStoreId,
      }),
      this.getUsageSummary(user),
    ]);

    const safeStores = (effectiveStoreId ? stores.filter((s: any) => s.storeId === effectiveStoreId) : stores).map(
      (s: any) => ({
        storeId: s.storeId,
        storeName: s.storeName,
        city: s.city,
        orders: s.orders ?? 0,
        revenue: s.revenue ?? 0,
        ...(hideCost ? {} : { grossProfit: s.grossProfit ?? 0, netProfit: s.netProfit ?? 0 }),
      }),
    );

    return {
      organizationId: orgId,
      dateRange: { from: start.toISOString(), to: end.toISOString() },
      hideCostAndProfit: hideCost,
      kpis: hideCost
        ? {
            revenue: windowProfit.revenue,
            orderCount: windowProfit.orderCount,
            lowStockCount: (intel.lowStockAlerts || []).length,
            outOfStockCount: (intel.outOfStockAlerts || []).length,
          }
        : {
            revenue: windowProfit.revenue,
            grossProfit: windowProfit.grossProfit,
            netProfit: windowProfit.netProfit,
            grossMarginPct: windowProfit.grossMarginPct,
            expenses: windowProfit.expenses,
            orderCount: windowProfit.orderCount,
            lowStockCount: (intel.lowStockAlerts || []).length,
            outOfStockCount: (intel.outOfStockAlerts || []).length,
          },
      storeChart: safeStores,
      recommendations: recs.recommendations.slice(0, 5),
      disclaimer: recs.disclaimer,
      usage,
    };
  }

  async askAdvisorStream(
    user: RequestUser,
    dto: {
      question: string;
      language?: 'en' | 'hi';
      businessId?: string;
      storeId?: string;
      newConversation?: boolean;
    },
    writeChunk: (eventPayload: string) => void,
  ) {
    const result = await this.askAdvisor(user, dto);
    const words = String(result.answer || '').match(/\S+\s*/g) || [String(result.answer || '')];
    let acc = '';
    for (let i = 0; i < words.length; i++) {
      acc += words[i];
      if ((i + 1) % 4 === 0 || i === words.length - 1) {
        writeChunk(`data: ${JSON.stringify({ type: 'chunk', text: acc })}\n\n`);
        acc = '';
      }
    }
    writeChunk(`data: ${JSON.stringify({ type: 'done', conversation: result })}\n\n`);
    return result;
  }

  async listConversations(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    if (
      user.tenantRole === TenantRole.STAFF ||
      user.tenantRole === TenantRole.AGENCY_STAFF
    ) {
      throw new ForbiddenException(
        'AI Business Advisor financial insights are restricted for Staff accounts',
      );
    }
    const where: any = {
      organizationId: orgId,
    };
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      where.businessId = user.assignedBusinessId;
    }
    if (user.tenantRole === TenantRole.STORE_MANAGER && user.assignedStoreId) {
      where.storeId = user.assignedStoreId;
    }
    if (user.tenantRole === TenantRole.MARKETING_MANAGER || user.tenantRole === TenantRole.AGENCY_MANAGER) {
      where.userId = user.id;
    }

    const rows = await this.prisma.aiConversation.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    const hideCostAndProfit = !this.canViewCostAndProfit(user);
    return rows.map((row) => {
      const summary = (row.sqlOrMetricSummary as Record<string, any>) || {};
      const meta = summary.meta || null;
      return {
        ...row,
        sqlOrMetricSummary: hideCostAndProfit ? this.redactCostFields(summary) : summary,
        meta,
      };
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
