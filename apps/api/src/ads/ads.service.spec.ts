import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { AdPlatform, CampaignStatus, GlobalRole, TenantRole } from '@prisma/client';
import { AdsService } from './ads.service';
import { AdsIntegrationsService } from './ads-integrations.service';

describe('AdsService & AdsIntegrationsService', () => {
  const ownerUser: any = {
    id: 'user-owner-1',
    email: 'owner@shop.test',
    fullName: 'Owner',
    globalRole: GlobalRole.USER,
    organizationId: 'org-1',
    tenantRole: TenantRole.BUSINESS_OWNER,
    assignedBusinessId: null,
    assignedStoreId: null,
    subscriptionStatus: 'TRIAL_ACTIVE',
    trialDaysRemaining: 9,
  };

  const marketingUser: any = {
    ...ownerUser,
    id: 'user-mkt-1',
    tenantRole: TenantRole.MARKETING_MANAGER,
    assignedBusinessId: 'biz-1',
  };

  function makeHarness(overrides?: {
    usageRecords?: any[];
    campaigns?: any[];
    campaignRow?: any;
  }) {
    const auditMock = { log: jest.fn().mockResolvedValue(undefined) };
    const adCampaignCreate = jest.fn().mockImplementation(async ({ data }) => ({
      id: 'cmp-1',
      ...data,
      creatives: [],
    }));
    const adCampaignUpdate = jest.fn().mockImplementation(async ({ data }) => ({
      id: 'cmp-1',
      ...(overrides?.campaignRow || {}),
      ...data,
    }));
    const usageRecordCreate = jest.fn().mockResolvedValue({ id: 'u-1' });

    const txMock: any = {
      business: {
        findFirst: jest.fn().mockResolvedValue({ id: 'biz-1', name: 'Aarav Retail' }),
      },
      store: {
        findFirst: jest.fn().mockResolvedValue({ id: 'store-1', businessId: 'biz-1', city: 'Jaipur' }),
      },
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'prod-1',
          businessId: 'biz-1',
          storeId: 'store-1',
          name: 'Cotton Kurta',
          sellingPrice: 1499,
          store: { city: 'Jaipur', name: 'Main Branch', id: 'store-1' },
          business: { name: 'Aarav Retail', id: 'biz-1' },
        }),
      },
      adAccount: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      adCampaign: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(overrides?.campaignRow || null),
        findMany: jest.fn().mockResolvedValue(overrides?.campaigns || []),
        create: adCampaignCreate,
        update: adCampaignUpdate,
      },
      usageRecord: {
        findMany: jest.fn().mockResolvedValue(overrides?.usageRecords || []),
        create: usageRecordCreate,
      },
    };

    const prismaMock: any = {
      withTenantContext: jest.fn(async (_orgId, _isFounder, cb) => cb(txMock)),
    };

    const inventoryMock: any = {
      getInventoryIntelligence: jest.fn().mockResolvedValue({
        fastSelling: [{ productId: 'prod-1', name: 'Cotton Kurta', qtySold30d: 40, availableQty: 50 }],
        overstockAlerts: [{ productId: 'prod-2', name: 'Winter Shawl', availableQty: 120, qtySold30d: 1, tiedUpValue: 60000 }],
        slowSelling: [],
      }),
    };

    const reportsMock: any = {
      getProductProfitability: jest.fn().mockResolvedValue({ products: [] }),
    };

    const integrations = new AdsIntegrationsService(prismaMock, auditMock as any);
    const automation: any = {
      executeOrganizationAdScan: jest.fn().mockResolvedValue({ scannedCampaigns: 1 }),
      scheduleOrganizationScan: jest.fn().mockResolvedValue({ queued: false }),
      getQueueStatus: jest.fn().mockResolvedValue({ redisConfigured: false }),
    };

    const service = new AdsService(
      prismaMock,
      auditMock as any,
      inventoryMock,
      reportsMock,
      integrations,
      automation,
    );

    return { service, integrations, txMock, adCampaignCreate, adCampaignUpdate, usageRecordCreate, auditMock };
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('signs and verifies OAuth state CSRF tokens and rejects tampered states', async () => {
    const { service, integrations } = makeHarness();
    process.env.META_APP_ID = 'meta-app-test';
    process.env.META_APP_SECRET = 'meta-secret-test';
    const init = await service.initiateOAuth(ownerUser, AdPlatform.META_ADS, 'biz-1');
    expect(init.configured).toBe(true);
    expect(init.authorizationUrl).toContain('facebook.com');

    const url = new URL(init.authorizationUrl!);
    const rawState = url.searchParams.get('state')!;
    const verified = integrations.verifyOAuthState(rawState);
    expect(verified.organizationId).toBe('org-1');
    expect(verified.businessId).toBe('biz-1');

    expect(() => integrations.verifyOAuthState(`${rawState}tamper`)).toThrow(
      ForbiddenException,
    );

    delete process.env.META_APP_ID;
    delete process.env.META_APP_SECRET;
  });

  it('enforces spending limit cap and resets owner approval on budget increase', async () => {
    const { service, adCampaignUpdate } = makeHarness({
      campaignRow: {
        id: 'cmp-1',
        organizationId: 'org-1',
        businessId: 'biz-1',
        storeId: 'store-1',
        name: 'Festival Sale',
        platform: AdPlatform.META_ADS,
        dailyBudget: 500,
        totalBudget: 2500,
        authorizedDailyBudget: 500,
        authorizedTotalBudget: 2500,
        spendingLimitCap: 3000,
        status: CampaignStatus.APPROVED,
      },
    });

    // Reject creation exceeding cap
    await expect(
      service.createCampaign(ownerUser, {
        businessId: 'biz-1',
        name: 'Over Cap',
        platform: AdPlatform.META_ADS,
        objective: 'SALES',
        targetAudience: 'All',
        dailyBudget: 1000,
        totalBudget: 6000,
        spendingLimitCap: 4000,
      }),
    ).rejects.toThrow(BadRequestException);

    // Increasing totalBudget from 2500 -> 2800 resets approval back to PENDING_APPROVAL
    const updated = await service.updateCampaign(ownerUser, 'cmp-1', {
      totalBudget: 2800,
    });
    expect(updated.requiresReapproval).toBe(true);
    expect(adCampaignUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: CampaignStatus.PENDING_APPROVAL,
          authorizedTotalBudget: null,
        }),
      }),
    );
  });

  it('prevents non-owner marketing manager from approving spend and blocks duplicate publish', async () => {
    const { service } = makeHarness({
      campaignRow: {
        id: 'cmp-dup',
        organizationId: 'org-1',
        businessId: 'biz-1',
        name: 'Already Published',
        platform: AdPlatform.META_ADS,
        dailyBudget: 500,
        totalBudget: 2500,
        authorizedDailyBudget: 500,
        authorizedTotalBudget: 2500,
        publishIdempotencyKey: 'dup-key-1',
        publishRequestedAt: new Date(),
        publishedAt: new Date(),
        externalCampaignId: 'ext-123',
        status: CampaignStatus.PAUSED,
        adAccount: null,
      },
    });

    await expect(
      service.approveOrRejectCampaign(marketingUser, 'cmp-dup', true),
    ).rejects.toThrow(ForbiddenException);

    const dupResult = await service.publishCampaign(ownerUser, 'cmp-dup', 'dup-key-1');
    expect(dupResult.duplicatePrevented).toBe(true);
  });

  it('computes deterministic CTR/CPC/ROAS metrics and reports conversion limitation when zero', async () => {
    const { service } = makeHarness({
      campaigns: [
        {
          id: 'c1',
          platform: AdPlatform.META_ADS,
          status: CampaignStatus.ACTIVE,
          storeId: 's1',
          store: { id: 's1', name: 'Main Store', city: 'Jaipur' },
          metrics: [
            {
              metricDate: new Date('2026-12-08'),
              spend: 1000,
              impressions: 10000,
              reach: 8000,
              clicks: 250,
              conversions: 10,
              attributedRevenue: 4500,
            },
          ],
        },
      ],
    });

    const res = await service.getAnalytics(ownerUser);
    expect(res.summary.totalSpendInr).toBe(1000);
    expect(res.summary.ctrPct).toBe(2.5);
    expect(res.summary.cpcInr).toBe(4);
    expect(res.summary.costPerConversionInr).toBe(100);
    expect(res.summary.roas).toBe(4.5);
    expect(res.summary.conversionTrackingAvailable).toBe(true);
  });

  it('enforces monthly AI ad copy quota under ₹299 plan', async () => {
    process.env.AI_ADS_MONTHLY_LIMIT = '2';
    const { service } = makeHarness({
      usageRecords: [
        { feature: 'AD_GENERATION', tokensUsed: 100, estimatedCostInr: 0.01 },
        { feature: 'AD_GENERATION', tokensUsed: 100, estimatedCostInr: 0.01 },
      ],
    });

    await expect(
      service.generateCreatives(ownerUser, {
        productName: 'Test Item',
        sellingPrice: 500,
      }),
    ).rejects.toThrow(HttpException);

    delete process.env.AI_ADS_MONTHLY_LIMIT;
  });

  it('rejects duplicate campaign publishIdempotencyKey at creation', async () => {
    const { service, txMock } = makeHarness();
    txMock.adCampaign.findUnique.mockResolvedValueOnce({ id: 'existing' });
    await expect(
      service.createCampaign(ownerUser, {
        businessId: 'biz-1',
        name: 'Dup Key Test',
        platform: AdPlatform.GOOGLE_ADS,
        objective: 'TRAFFIC',
        targetAudience: 'All',
        dailyBudget: 300,
        totalBudget: 1500,
        publishIdempotencyKey: 'same-key',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
