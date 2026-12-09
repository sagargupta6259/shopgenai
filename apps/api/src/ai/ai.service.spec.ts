import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GlobalRole, TenantRole } from '@prisma/client';
import { AiService } from './ai.service';

describe('AiService (Real LLM Bridge, BI Coverage, RBAC & Fallbacks)', () => {
  const originalAiUrl = process.env.AI_SERVICE_URL;
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalAiUrl === undefined) {
      delete process.env.AI_SERVICE_URL;
    } else {
      process.env.AI_SERVICE_URL = originalAiUrl;
    }
    jest.restoreAllMocks();
  });

  function makeHarness(overrides?: { campaigns?: any[]; reminders?: any[] }) {
    const aiConversationCreate = jest.fn().mockImplementation(async ({ data }) => ({
      id: 'conv-1',
      createdAt: new Date('2026-12-09T01:00:00Z'),
      ...data,
    }));
    const usageRecordCreate = jest.fn().mockResolvedValue({ id: 'usage-1' });

    const prismaMock: any = {
      business: {
        findFirst: jest.fn().mockResolvedValue({ id: 'biz-1', name: 'Main Retail' }),
      },
      store: {
        findFirst: jest.fn().mockResolvedValue({ id: 'store-1', name: 'Delhi Flagship', businessId: 'biz-1' }),
      },
      aiConversation: {
        findMany: jest.fn().mockResolvedValue([
          { question: 'Prior question?', answer: 'Prior verified answer.' },
        ]),
        create: aiConversationCreate,
      },
      usageRecord: { create: usageRecordCreate },
      invoice: {
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([{ status: 'PAID', _count: { _all: 3 } }]),
        count: jest.fn().mockResolvedValue(2),
      },
      paymentReminder: {
        findMany: jest.fn().mockResolvedValue(
          overrides?.reminders ?? [
            { status: 'SIMULATED', deliveryStatus: 'SIMULATED', replyClass: null },
            { status: 'CANCELLED', deliveryStatus: 'PAID_CANCELLED', replyClass: null },
          ],
        ),
      },
      automationRule: {
        findFirst: jest.fn().mockResolvedValue({ isEnabled: true }),
      },
      purchase: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { totalAmount: 12000, paidAmount: 9000 },
          _count: { _all: 4 },
        }),
      },
      adCampaign: {
        findMany: jest.fn().mockResolvedValue(overrides?.campaigns ?? []),
        count: jest.fn().mockResolvedValue((overrides?.campaigns ?? []).length),
      },
      product: {
        count: jest.fn().mockResolvedValue(1),
      },
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };

    const reportsMock: any = {
      getDailyProfit: jest.fn().mockResolvedValue({
        orderCount: 12,
        grossSales: 25000,
        returns: 500,
        discounts: 500,
        revenue: 24000,
        cogs: 14000,
        grossProfit: 10000,
        expenses: 2500,
        netProfit: 7500,
        grossMarginPct: 41.67,
        netMarginPct: 31.25,
        expenseBreakdown: [{ category: 'Rent', amount: 2500 }],
      }),
      getProductProfitability: jest.fn().mockResolvedValue({
        topSelling: [
          { name: 'Steel Flask', qtySold: 18, revenue: 9000, grossProfit: 3600 },
          { name: 'Cotton Towel', qtySold: 2, revenue: 600, grossProfit: 120 },
        ],
        lossMaking: [],
      }),
    };

    const inventoryMock: any = {
      getInventoryIntelligence: jest.fn().mockResolvedValue({
        lowStockAlerts: [{ name: 'Steel Flask', availableQty: 2, minStockLevel: 5 }],
        deadStock: [{ name: 'Winter Scarf', availableQty: 9 }],
        expiringBatches: [],
        reorderSuggestions: [{ name: 'Steel Flask', suggestedQty: 15 }],
      }),
    };

    const businessesMock: any = {
      compareStores: jest.fn().mockResolvedValue([
        {
          storeId: 'store-1',
          storeName: 'Delhi Flagship',
          city: 'Delhi',
          orders: 12,
          revenue: 24000,
          grossProfit: 10000,
          netProfit: 7500,
        },
      ]),
    };

    const service = new AiService(
      prismaMock,
      reportsMock,
      inventoryMock,
      businessesMock,
    );

    return { service, prismaMock, reportsMock, aiConversationCreate };
  }

  it('uses live LLM response when Python AI service returns usedLlm=true with history & meta', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        usedLlm: true,
        provider: 'openai',
        model: 'gpt-4o-mini',
        answer: 'Today your verified revenue is ₹24,000 and net profit is ₹7,500.',
        followUps: ['Check store comparison', 'Review overdue dues'],
        fallbackReason: null,
      }),
    } as any);

    const { service } = makeHarness();
    const owner: any = {
      id: 'u-owner',
      organizationId: 'org-1',
      tenantRole: TenantRole.BUSINESS_OWNER,
      globalRole: GlobalRole.USER,
    };

    const res = await service.askAdvisor(owner, {
      question: 'How much profit did I make today?',
      language: 'en',
    });

    expect(res.meta.mode).toBe('live-llm');
    expect(res.meta.provider).toBe('openai');
    expect(res.meta.followUps).toEqual(['Check store comparison', 'Review overdue dues']);
    expect(res.answer).toContain('24,000');

    const [, fetchInit] = (global.fetch as jest.Mock).mock.calls[0];
    const sentBody = JSON.parse(fetchInit.body);
    expect(sentBody.history).toHaveLength(1);
    expect(sentBody.hideCostAndProfit).toBe(false);
  });

  it('falls back deterministically when LLM provider times out or is unreachable', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
    const timeoutErr = new Error('aborted');
    timeoutErr.name = 'TimeoutError';
    global.fetch = jest.fn().mockRejectedValue(timeoutErr);

    const { service } = makeHarness();
    const owner: any = {
      id: 'u-owner',
      organizationId: 'org-1',
      tenantRole: TenantRole.BUSINESS_OWNER,
      globalRole: GlobalRole.USER,
    };

    const res = await service.askAdvisor(owner, {
      question: 'How is our payment recovery performing?',
      language: 'en',
    });

    expect(res.intent).toBe('PAYMENT_RECOVERY_PERFORMANCE');
    expect(res.meta.mode).toBe('deterministic-fallback');
    expect(res.meta.fallbackReason).toBe('ai_service_timeout');
    expect(res.answer).toContain('1 simulated');
    expect(res.answer).toContain('1 auto-cancelled');
  });

  it('blocks STAFF from both askAdvisor and listConversations and isolates organization context', async () => {
    const { service } = makeHarness();
    const staff: any = {
      id: 'u-staff',
      organizationId: 'org-1',
      tenantRole: TenantRole.STAFF,
      globalRole: GlobalRole.USER,
    };
    const noOrg: any = {
      id: 'u-noorg',
      organizationId: null,
      tenantRole: null,
      globalRole: GlobalRole.USER,
    };

    await expect(service.askAdvisor(noOrg, { question: 'Revenue?' })).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.askAdvisor(staff, { question: 'Today sales?' })).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.listConversations(staff)).rejects.toThrow(ForbiddenException);
  });

  it('restricts STORE_MANAGER to assignedStoreId and passes effectiveStoreId on expenses/loss queries', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:59999';
    global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));

    const { service, reportsMock } = makeHarness();
    const manager: any = {
      id: 'u-mgr',
      organizationId: 'org-1',
      tenantRole: TenantRole.STORE_MANAGER,
      assignedBusinessId: 'biz-1',
      assignedStoreId: 'store-1',
      globalRole: GlobalRole.USER,
    };

    await expect(
      service.askAdvisor(manager, { question: 'Profit?', storeId: 'store-other' }),
    ).rejects.toThrow(ForbiddenException);

    await service.askAdvisor(manager, { question: 'What are our monthly expenses?' });
    expect(reportsMock.getDailyProfit).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ storeId: 'store-1', businessId: 'biz-1' }),
    );
  });

  it('redacts cost/profit from MARKETING_MANAGER while allowing ad campaign & revenue visibility', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
    let capturedBody: any = null;
    global.fetch = jest.fn().mockImplementation(async (_url, init: any) => {
      capturedBody = JSON.parse(init.body);
      return {
        ok: true,
        json: async () => ({ usedLlm: false, fallbackReason: 'no_api_key' }),
      };
    });

    const { service } = makeHarness({ campaigns: [] });
    const marketing: any = {
      id: 'u-mkt',
      organizationId: 'org-1',
      tenantRole: TenantRole.MARKETING_MANAGER,
      assignedBusinessId: 'biz-1',
      globalRole: GlobalRole.USER,
    };

    await expect(
      service.askAdvisor(marketing, { question: 'How much net profit today?' }),
    ).rejects.toThrow(ForbiddenException);

    const adRes = await service.askAdvisor(marketing, {
      question: 'How are our ad campaigns performing?',
    });
    expect(adRes.intent).toBe('AD_CAMPAIGN_PERFORMANCE');
    expect(adRes.meta.hideCostAndProfit).toBe(true);
    expect(adRes.meta.unavailableNotes.length).toBeGreaterThan(0);
    expect((adRes.sqlOrMetricSummary as any).netProfit).toBeUndefined();

    const storeRes = await service.askAdvisor(marketing, {
      question: 'Which store performed best?',
    });
    expect(capturedBody.hideCostAndProfit).toBe(true);
    expect(capturedBody.metrics.stores[0].netProfit).toBeUndefined();
    expect(storeRes.answer).not.toContain('net profit');
  });

  it('rejects cross-tenant storeId with NotFoundException', async () => {
    const { service, prismaMock } = makeHarness();
    prismaMock.store.findFirst.mockResolvedValueOnce(null);

    const owner: any = {
      id: 'u-owner',
      organizationId: 'org-1',
      tenantRole: TenantRole.BUSINESS_OWNER,
      globalRole: GlobalRole.USER,
    };

    await expect(
      service.askAdvisor(owner, { question: 'Sales?', storeId: 'foreign-store' }),
    ).rejects.toThrow(NotFoundException);
  });
});
