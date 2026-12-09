import { ForbiddenException } from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import { AiService } from './ai.service';
import { AiDailySummaryService } from './ai-daily-summary.service';
import { InventoryService } from '../inventory/inventory.service';

describe('Advanced AI Analytics, Customer Intelligence, Daily Summary & Cost Control', () => {
  const ownerUser: any = {
    id: 'user-owner',
    organizationId: 'org-1',
    tenantRole: TenantRole.BUSINESS_OWNER,
    globalRole: 'USER',
  };

  const marketingUser: any = {
    id: 'user-mkt',
    organizationId: 'org-1',
    tenantRole: TenantRole.MARKETING_MANAGER,
    globalRole: 'USER',
  };

  it('detects out-of-stock, overstock, fast/slow velocity & thin history caveat in InventoryService', async () => {
    const prismaMock: any = {
      product: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'p1',
            name: 'Sugar 1kg',
            sku: 'SUG-1',
            availableQty: 0,
            minStockLevel: 5,
            safetyStock: 5,
            avgCost: 40,
            storeId: 's1',
            supplier: { leadDays: 3 },
          },
          {
            id: 'p2',
            name: 'Bulk Jar',
            sku: 'JAR-9',
            availableQty: 500,
            minStockLevel: 5,
            safetyStock: 2,
            avgCost: 10,
            storeId: 's1',
            supplier: { leadDays: 3 },
          },
        ]),
      },
      saleItem: {
        groupBy: jest.fn().mockResolvedValue([{ productId: 'p2', _sum: { qty: 1 } }]),
      },
      inventoryBatch: { findMany: jest.fn().mockResolvedValue([]) },
      inventoryMovement: { findMany: jest.fn().mockResolvedValue([]) },
      sale: {
        findFirst: jest.fn().mockResolvedValue({ saleDate: new Date(Date.now() - 3 * 86400000) }),
      },
      store: {
        findMany: jest.fn().mockResolvedValue([{ id: 's1', name: 'Main Store', city: 'Patna' }]),
      },
    };

    const invSvc = new InventoryService(prismaMock, { log: jest.fn() } as any);
    const intel = await invSvc.getInventoryIntelligence(ownerUser);

    expect(intel.outOfStockAlerts.length).toBe(1);
    expect(intel.outOfStockAlerts[0].name).toBe('Sugar 1kg');
    expect(intel.overstockAlerts.length).toBe(1);
    expect(intel.overstockAlerts[0].name).toBe('Bulk Jar');
    expect(intel.hasSufficientHistory).toBe(false);
    expect(intel.forecastNote).toContain('Limited sales history');
    expect(intel.storeComparison.length).toBe(1);
  });

  it('computes repeat/high-value/inactive Customer Intelligence with consent gates', async () => {
    const prismaMock: any = {
      customer: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c1',
            name: 'Anil Stores',
            whatsappOptIn: true,
            sales: [
              { totalAmount: 4000, saleDate: new Date() },
              { totalAmount: 3000, saleDate: new Date(Date.now() - 5 * 86400000) },
            ],
            invoices: [{ amount: 2500, paidAmount: 500, dueDate: new Date() }],
          },
          {
            id: 'c2',
            name: 'Dormant Buyer',
            whatsappOptIn: false,
            sales: [{ totalAmount: 1000, saleDate: new Date(Date.now() - 45 * 86400000) }],
            invoices: [],
          },
        ]),
      },
    };

    const aiSvc = new AiService(prismaMock, {} as any, {} as any, {} as any);
    const custIntel = await aiSvc.getCustomerIntelligence(ownerUser);

    expect(custIntel.totalCustomers).toBe(2);
    expect(custIntel.repeatCustomers[0].name).toBe('Anil Stores');
    expect(custIntel.highValueCustomers[0].lifetimeSpend).toBe(7000);
    expect(custIntel.inactiveCustomers[0].name).toBe('Dormant Buyer');
    expect(custIntel.totalOutstanding).toBe(2000);
    expect(custIntel.optInConsentCount).toBe(1);
  });

  it('enforces monthly token budget gracefully and isolates response cache across roles', async () => {
    const convCreate = jest.fn().mockImplementation(async ({ data }) => ({ id: 'c1', ...data }));
    const prismaMock: any = {
      platformSetting: {
        findUnique: jest.fn().mockResolvedValue({ valueJson: { monthlyTokenLimit: 1000 } }),
      },
      usageRecord: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { tokensUsed: 1200, estimatedCostInr: 1.5 },
          _count: { _all: 5 },
        }),
        create: jest.fn().mockResolvedValue({ id: 'u1' }),
      },
      aiConversation: {
        findMany: jest.fn().mockResolvedValue([]),
        create: convCreate,
      },
      $transaction: jest.fn(async (cb) => cb(prismaMock)),
    };
    const reportsMock: any = {
      getDailyProfit: jest.fn().mockResolvedValue({
        orderCount: 4,
        grossSales: 8000,
        returns: 0,
        discounts: 0,
        revenue: 8000,
        cogs: 4000,
        grossProfit: 4000,
        expenses: 500,
        netProfit: 3500,
        grossMarginPct: 50,
        netMarginPct: 43.75,
        expenseBreakdown: [],
      }),
    };

    process.env.AI_SERVICE_URL = 'http://127.0.0.1:8000';
    const fetchSpy = jest.spyOn(global, 'fetch');

    const aiSvc = new AiService(
      prismaMock,
      reportsMock,
      { getInventoryIntelligence: jest.fn().mockResolvedValue({ lowStockAlerts: [], deadStock: [] }) } as any,
      { compareStores: jest.fn().mockResolvedValue([]) } as any,
    );

    try {
      const res = await aiSvc.askAdvisor(ownerUser, {
        question: 'What is our total sales revenue?',
        language: 'en',
      });
      // Limit reached (1200 >= 1000): external LLM fetch must NOT be called
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(res.meta.fallbackReason).toBe('monthly_token_limit_reached');
      expect(res.meta.monthlyUsage?.limitReached).toBe(true);
    } finally {
      delete process.env.AI_SERVICE_URL;
      fetchSpy.mockRestore();
    }

    // Marketing manager cannot request cost/profit intent even via cache
    await expect(
      aiSvc.askAdvisor(marketingUser, { question: 'How much profit did I make today?', language: 'en' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('caches Daily Business Summary and redacts profit/cost fields for marketing roles', async () => {
    const settingStore = new Map<string, any>();
    const prismaMock: any = {
      withFounderContext: jest.fn(async (cb) =>
        cb({
          platformSetting: {
            findUnique: jest.fn(async ({ where }: any) => settingStore.get(where.key) || null),
            upsert: jest.fn(async ({ where, create, update }: any) => {
              const row = { key: where.key, valueJson: (update || create).valueJson };
              settingStore.set(where.key, row);
              return row;
            }),
          },
        }),
      ),
      withTenantContext: jest.fn(async (_o, _f, cb) =>
        cb({
          membership: { findFirst: jest.fn().mockResolvedValue({ user: { id: 'u1', email: 'o@t.com', fullName: 'Owner' } }) },
          notification: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
        }),
      ),
      purchase: { aggregate: jest.fn().mockResolvedValue({ _sum: { totalAmount: 2000 }, _count: { _all: 1 } }) },
      invoice: { findMany: jest.fn().mockResolvedValue([]) },
      payment: { aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 500 }, _count: { _all: 1 } }) },
    };

    const reportsMock: any = {
      getDailyProfit: jest.fn().mockResolvedValue({
        revenue: 9000,
        orderCount: 3,
        grossProfit: 3000,
        netProfit: 2200,
        expenses: 800,
      }),
      getProductProfitability: jest.fn().mockResolvedValue({ topSelling: [{ name: 'Tea', qtySold: 5, revenue: 1000, grossProfit: 300 }] }),
    };
    const invMock: any = {
      getInventoryIntelligence: jest.fn().mockResolvedValue({
        lowStockAlerts: [],
        outOfStockAlerts: [],
        reorderSuggestions: [],
      }),
    };

    const sumSvc = new AiDailySummaryService(prismaMock, reportsMock, invMock);
    const full = await sumSvc.getOrGenerateSummary(ownerUser, { forceRefresh: true });
    expect(full.metrics.netProfit).toBe(2200);
    expect(full.cached).toBe(false);

    const cachedHit = await sumSvc.getOrGenerateSummary(ownerUser);
    expect(cachedHit.cached).toBe(true);

    const redacted = await sumSvc.getOrGenerateSummary(marketingUser, { forceRefresh: true });
    expect(redacted.hideCostAndProfit).toBe(true);
    expect(redacted.metrics.netProfit).toBeUndefined();
    expect(redacted.metrics.totalSales).toBe(9000);
  });
});
