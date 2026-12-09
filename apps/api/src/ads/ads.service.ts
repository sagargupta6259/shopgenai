import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AdPlatform, CampaignStatus, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import {
  encryptSecret,
  generateSecureToken,
} from '../common/crypto.util';
import { calcPercentage, fromPaise, toPaise } from '../common/money.util';
import {
  assertAssignedBusinessAccess,
  resolveScopedBusinessId,
} from '../common/tenant-scope.util';
import { InventoryService } from '../inventory/inventory.service';
import { ReportsService } from '../reports/reports.service';
import { AdsIntegrationsService } from './ads-integrations.service';
import { AdsAutomationService } from './ads-automation.service';

const SUPPORTED_DIMENSIONS = ['1080x1080', '1080x1920', '1200x628'] as const;

@Injectable()
export class AdsService {
  private readonly logger = new Logger(AdsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly inventoryService: InventoryService,
    private readonly reportsService: ReportsService,
    private readonly adsIntegrations: AdsIntegrationsService,
    private readonly adsAutomation: AdsAutomationService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return user.organizationId;
  }

  private assertAssignedStoreAccess(
    user: RequestUser,
    storeId?: string | null,
  ): void {
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER ||
        user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId &&
      storeId &&
      storeId !== user.assignedStoreId
    ) {
      throw new ForbiddenException('Access restricted to your assigned store');
    }
  }

  private resolveScopedStoreId(
    user: RequestUser,
    requestedStoreId?: string | null,
  ): string | undefined {
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER ||
        user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      if (requestedStoreId && requestedStoreId !== user.assignedStoreId) {
        throw new ForbiddenException('Access restricted to your assigned store');
      }
      return user.assignedStoreId;
    }
    return requestedStoreId || undefined;
  }

  private getAiServiceUrl(): string {
    return (
      process.env.AI_SERVICE_URL?.trim().replace(/\/$/, '') ||
      'http://localhost:8000'
    );
  }

  private sanitizeImageUrl(url?: string | null): string | null {
    if (!url) return null;
    const trimmed = String(url).trim();
    if (
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('/uploads/') ||
      trimmed.startsWith('data:image/')
    ) {
      if (
        trimmed.toLowerCase().includes('javascript:') ||
        trimmed.toLowerCase().includes('<script')
      ) {
        return null;
      }
      return trimmed.slice(0, 60000);
    }
    return null;
  }

  private getMonthlyLimits() {
    const adCopyLimit = Math.max(
      1,
      Number(process.env.AI_ADS_MONTHLY_LIMIT || 120) || 120,
    );
    const adImageLimit = Math.max(
      1,
      Number(process.env.AI_AD_IMAGE_MONTHLY_LIMIT || 60) || 60,
    );
    const tokenLimit = Math.max(
      1000,
      Number(process.env.AI_MONTHLY_TOKEN_LIMIT || 250000) || 250000,
    );
    return { adCopyLimit, adImageLimit, tokenLimit };
  }

  async getAdUsageStatus(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const limits = this.getMonthlyLimits();

    return this.prisma.withTenantContext(orgId, false, async (tx) => {
      const records = await tx.usageRecord.findMany({
        where: {
          organizationId: orgId,
          createdAt: { gte: monthStart },
        },
        select: {
          feature: true,
          tokensUsed: true,
          estimatedCostInr: true,
        },
      });

      let adCopyCount = 0;
      let adImageCount = 0;
      let totalTokens = 0;
      let totalCostPaise = 0;

      for (const r of records) {
        totalTokens += r.tokensUsed || 0;
        totalCostPaise += Math.round(Number(r.estimatedCostInr || 0) * 100);
        if (r.feature === 'AD_GENERATION') adCopyCount += 1;
        if (r.feature === 'AD_IMAGE_GENERATION') adImageCount += 1;
      }

      return {
        monthStart: monthStart.toISOString(),
        limits,
        used: {
          adCopyGenerations: adCopyCount,
          adImageGenerations: adImageCount,
          totalTokens,
          estimatedCostInr: Number((totalCostPaise / 100).toFixed(4)),
        },
        remaining: {
          adCopyGenerations: Math.max(0, limits.adCopyLimit - adCopyCount),
          adImageGenerations: Math.max(0, limits.adImageLimit - adImageCount),
          tokens: Math.max(0, limits.tokenLimit - totalTokens),
        },
      };
    });
  }

  private async enforceAndRecordUsage(
    user: RequestUser,
    feature: 'AD_GENERATION' | 'AD_IMAGE_GENERATION',
    tokensUsed: number,
    estimatedCostInr: number,
    metadata?: Record<string, any>,
  ) {
    const orgId = this.ensureOrg(user);
    const status = await this.getAdUsageStatus(user);

    if (
      feature === 'AD_GENERATION' &&
      status.used.adCopyGenerations >= status.limits.adCopyLimit
    ) {
      throw new HttpException(
        `Monthly AI Ad copy generation quota (${status.limits.adCopyLimit}) reached under the ₹299 plan. Existing drafts and Manual Export Pack remain available.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (
      feature === 'AD_IMAGE_GENERATION' &&
      status.used.adImageGenerations >= status.limits.adImageLimit
    ) {
      throw new HttpException(
        `Monthly AI Creative Poster quota (${status.limits.adImageLimit}) reached under the ₹299 plan.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.usageRecord.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          feature,
          tokensUsed: Math.max(0, Math.round(tokensUsed)),
          estimatedCostInr: Math.max(0, Number(estimatedCostInr || 0)),
          metadata: (metadata || {}) as any,
        },
      }),
    );
  }

  getIntegrationReadiness() {
    return this.adsIntegrations.getIntegrationReadiness();
  }

  async initiateOAuth(
    user: RequestUser,
    platform: AdPlatform,
    businessId?: string,
    redirectUri?: string,
  ) {
    const orgId = this.ensureOrg(user);
    let resolvedBizId = resolveScopedBusinessId(user, businessId);
    if (!resolvedBizId) {
      const biz = await this.prisma.withTenantContext(orgId, false, (tx) =>
        tx.business.findFirst({
          where: { organizationId: orgId, deletedAt: null },
          select: { id: true },
        }),
      );
      if (!biz) throw new BadRequestException('No business found');
      resolvedBizId = biz.id;
    }
    return this.adsIntegrations.initiateOAuth(
      user,
      platform,
      resolvedBizId,
      redirectUri,
    );
  }

  completeOAuthCallback(
    provider: 'meta' | 'google',
    code: string,
    state: string,
    redirectUri?: string,
    user?: RequestUser,
  ) {
    return this.adsIntegrations.completeOAuthCallback(
      provider,
      code,
      state,
      redirectUri,
      user,
    );
  }

  async listAdAccounts(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    const scopedBusinessId = resolveScopedBusinessId(user);
    const rows = await this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.adAccount.findMany({
        where: {
          organizationId: orgId,
          ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
        },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return rows.map((r) => this.adsIntegrations.sanitizeAccountView(r));
  }

  async connectAdAccount(
    user: RequestUser,
    dto: {
      businessId?: string;
      platform: AdPlatform;
      accountName: string;
      externalAccountId?: string;
      accessToken?: string;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.accountName?.trim()) {
      throw new BadRequestException('accountName is required');
    }
    let businessId = resolveScopedBusinessId(user, dto.businessId);
    if (businessId) {
      const bizCheck = await this.prisma.withTenantContext(orgId, false, (tx) =>
        tx.business.findFirst({
          where: { id: businessId, organizationId: orgId, deletedAt: null },
        }),
      );
      if (!bizCheck) throw new NotFoundException('Business not found');
    } else {
      const biz = await this.prisma.withTenantContext(orgId, false, (tx) =>
        tx.business.findFirst({
          where: { organizationId: orgId, deletedAt: null },
        }),
      );
      if (!biz) throw new BadRequestException('No business found');
      businessId = biz.id;
    }

    const account = await this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.adAccount.create({
        data: {
          organizationId: orgId,
          businessId,
          platform: dto.platform,
          accountName: dto.accountName.trim(),
          externalAccountId: dto.externalAccountId?.trim() || null,
          encryptedToken: dto.accessToken ? encryptSecret(dto.accessToken) : null,
          providerOAuthMode: 'MANUAL',
          permissionStatus: 'PENDING_REVIEW',
          status: 'PENDING_API_APPROVAL',
        },
      }),
    );

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'AD_ACCOUNT_CONNECTED',
      entityType: 'AdAccount',
      entityId: account.id,
      afterJson: {
        platform: dto.platform,
        accountName: account.accountName,
        mode: 'MANUAL',
      },
    });

    return this.adsIntegrations.sanitizeAccountView(account);
  }

  syncAdAccount(user: RequestUser, accountId: string) {
    return this.adsIntegrations.syncAccountData(user, accountId);
  }

  disconnectAdAccount(user: RequestUser, accountId: string) {
    return this.adsIntegrations.disconnectAccount(user, accountId);
  }

  async generateCreatives(
    user: RequestUser,
    dto: {
      businessId?: string;
      storeId?: string;
      productId?: string;
      productName?: string;
      sellingPrice?: number;
      productDescription?: string;
      discountText?: string;
      storeCity?: string;
      platform?: AdPlatform;
      objective?: string;
      targetAudience?: string;
      language?: string;
      offerText?: string;
      brandColor?: string;
      festivalTheme?: string;
      formatType?: string;
      dimensions?: string;
    },
  ) {
    const orgId = this.ensureOrg(user);
    const scopedBusinessId = resolveScopedBusinessId(user, dto.businessId);
    const scopedStoreId = this.resolveScopedStoreId(user, dto.storeId);

    const quotaSnapshot = await this.getAdUsageStatus(user);
    if (
      quotaSnapshot.used.adCopyGenerations >= quotaSnapshot.limits.adCopyLimit
    ) {
      throw new HttpException(
        `Monthly AI Ad copy generation quota (${quotaSnapshot.limits.adCopyLimit}) reached under the ₹299 plan.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    let productName = dto.productName?.trim() || '';
    let sellingPrice = Number(dto.sellingPrice ?? 0);
    const productDescription = dto.productDescription?.trim() || '';
    let storeCity = dto.storeCity?.trim() || '';
    let businessName = '';

    await this.prisma.withTenantContext(orgId, false, async (tx) => {
      if (dto.productId) {
        const product = await tx.product.findFirst({
          where: { id: dto.productId, organizationId: orgId, deletedAt: null },
          include: {
            store: { select: { city: true, name: true, id: true } },
            business: { select: { name: true, id: true } },
          },
        });
        if (!product) throw new NotFoundException('Product not found');
        assertAssignedBusinessAccess(user, product.businessId);
        if (product.storeId) this.assertAssignedStoreAccess(user, product.storeId);
        productName = product.name;
        sellingPrice = Number(product.sellingPrice);
        businessName = product.business?.name || businessName;
        if (!storeCity) storeCity = product.store?.city || '';
      }

      if (scopedStoreId && !storeCity) {
        const st = await tx.store.findFirst({
          where: { id: scopedStoreId, organizationId: orgId, deletedAt: null },
          include: { business: { select: { name: true, id: true } } },
        });
        if (st) {
          assertAssignedBusinessAccess(user, st.businessId);
          storeCity = st.city;
          businessName = st.business?.name || businessName;
        }
      }

      if (!businessName && scopedBusinessId) {
        const b = await tx.business.findFirst({
          where: { id: scopedBusinessId, organizationId: orgId, deletedAt: null },
          select: { name: true },
        });
        businessName = b?.name || '';
      }
      if (!businessName) {
        const firstBiz = await tx.business.findFirst({
          where: { organizationId: orgId, deletedAt: null },
          select: { name: true },
        });
        businessName = firstBiz?.name || 'Our Store';
      }
    });

    if (!productName) {
      throw new BadRequestException(
        'Either productId or productName is required to generate ad creatives',
      );
    }

    const dimensions = SUPPORTED_DIMENSIONS.includes(dto.dimensions as any)
      ? dto.dimensions!
      : '1080x1080';

    const payload = {
      productName,
      sellingPrice: Number.isFinite(sellingPrice) ? sellingPrice : 0,
      productDescription: productDescription || undefined,
      discountText: dto.discountText?.trim() || undefined,
      businessName,
      storeCity: storeCity || 'India',
      platform: dto.platform || AdPlatform.META_ADS,
      objective: dto.objective || 'SALES',
      targetAudience: dto.targetAudience || 'Local shoppers',
      language: dto.language || 'en',
      offerText: dto.offerText?.trim() || undefined,
      brandColor: dto.brandColor || '#4F46E5',
      festivalTheme: dto.festivalTheme?.trim() || undefined,
      formatType: dto.formatType || 'INSTAGRAM_POST',
      dimensions,
    };

    try {
      const response = await fetch(`${this.getAiServiceUrl()}/ai/generate-ads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        throw new Error(`AI service returned HTTP ${response.status}`);
      }
      const data: any = await response.json();
      await this.enforceAndRecordUsage(
        user,
        'AD_GENERATION',
        Number(data?.totalTokens || 0),
        Number(data?.estimatedCostInr || 0),
        {
          platform: payload.platform,
          language: payload.language,
          usedLlm: Boolean(data?.usedLlm),
        },
      );
      return {
        ...data,
        businessName,
        storeCity: payload.storeCity,
        productName,
        sellingPrice: payload.sellingPrice,
      };
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.warn(
        `AI generate-ads fallback activated: ${
          err instanceof Error ? err.message : 'unknown'
        }`,
      );
      await this.enforceAndRecordUsage(user, 'AD_GENERATION', 0, 0, {
        platform: payload.platform,
        fallback: true,
      });
      const priceLabel = `₹${payload.sellingPrice.toLocaleString('en-IN')}`;
      const offer = payload.discountText || payload.offerText || `Available at ${priceLabel}`;
      const isHi = payload.language.toLowerCase() === 'hi';
      const isHinglish = payload.language.toLowerCase() === 'hinglish';
      return {
        platform: payload.platform,
        language: payload.language,
        formatType: payload.formatType,
        dimensions,
        businessName,
        storeCity: payload.storeCity,
        productName,
        sellingPrice: payload.sellingPrice,
        variations: [
          {
            variationIndex: 1,
            headline: isHi
              ? `${productName} – ${payload.storeCity} में उपलब्ध`
              : isHinglish
                ? `${productName} ab sirf ${priceLabel} mein!`
                : `${productName} – Available in ${payload.storeCity}`,
            caption: isHi
              ? `${businessName} (${payload.storeCity}) पर ${productName} कीमत ${priceLabel}। ${offer}।`
              : isHinglish
                ? `${businessName}, ${payload.storeCity} par ${productName} sirf ${priceLabel} mein. ${offer}.`
                : `Shop ${productName} at ${businessName}, ${payload.storeCity} for ${priceLabel}. ${offer}.`,
            description: `${businessName} — ${payload.storeCity}`,
            cta: isHi ? 'अभी खरीदें' : isHinglish ? 'Abhi Dekhein' : 'Shop Now',
            hashtags: ['#ShopLocal', `#${payload.storeCity.replace(/\s+/g, '') || 'India'}`],
            posterConcept: `Clean ${dimensions} poster for ${productName} at ${priceLabel}`,
            socialPost: `${productName} @ ${priceLabel} — ${businessName}`,
            imagePrompt: `Retail product showcase for ${productName} at ${businessName}`,
          },
        ],
        googleSearchAd: {
          headlines: [`${productName.slice(0, 18)} @ ${priceLabel}`.slice(0, 30)],
          descriptions: [`${productName} at ${businessName}, ${payload.storeCity}.`.slice(0, 90)],
          keywords: [`${productName} ${payload.storeCity}`.toLowerCase()],
        },
        usedLlm: false,
        provider: 'api-deterministic-fallback',
        publishingEnabled: false,
        notice:
          'Generated locally via safe deterministic fallback (AI service temporarily unreachable). Zero fake claims or automatic spend.',
      };
    }
  }

  async generatePosterImage(
    user: RequestUser,
    dto: {
      businessId?: string;
      productName: string;
      headline: string;
      subheadline?: string;
      sellingPrice: number;
      offerText?: string;
      cta?: string;
      businessName?: string;
      storeCity?: string;
      brandColor?: string;
      accentColor?: string;
      dimensions?: string;
      formatType?: string;
      festivalTheme?: string;
      productImageUrl?: string;
      logoUrl?: string;
      preferAiImage?: boolean;
      imagePrompt?: string;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.productName?.trim() || !dto.headline?.trim()) {
      throw new BadRequestException('productName and headline are required');
    }

    const quotaSnapshot = await this.getAdUsageStatus(user);
    if (
      quotaSnapshot.used.adImageGenerations >= quotaSnapshot.limits.adImageLimit
    ) {
      throw new HttpException(
        `Monthly AI Creative Poster quota (${quotaSnapshot.limits.adImageLimit}) reached under the ₹299 plan.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const scopedBizId = resolveScopedBusinessId(user, dto.businessId);
    let resolvedBusinessName = dto.businessName?.trim() || '';
    if (!resolvedBusinessName) {
      const biz = await this.prisma.withTenantContext(orgId, false, (tx) =>
        tx.business.findFirst({
          where: {
            organizationId: orgId,
            deletedAt: null,
            ...(scopedBizId ? { id: scopedBizId } : {}),
          },
          select: { name: true },
        }),
      );
      resolvedBusinessName = biz?.name || 'ShopGen Store';
    }

    const dimensions = SUPPORTED_DIMENSIONS.includes(dto.dimensions as any)
      ? dto.dimensions!
      : '1080x1080';

    const payload = {
      productName: dto.productName.trim(),
      headline: dto.headline.trim(),
      subheadline: dto.subheadline?.trim() || undefined,
      sellingPrice: Number(dto.sellingPrice || 0),
      offerText: dto.offerText?.trim() || undefined,
      cta: dto.cta?.trim() || 'Shop Now',
      businessName: resolvedBusinessName,
      storeCity: dto.storeCity?.trim() || undefined,
      brandColor: dto.brandColor || '#4F46E5',
      accentColor: dto.accentColor || '#06B6D4',
      dimensions,
      formatType: dto.formatType || 'INSTAGRAM_POST',
      festivalTheme: dto.festivalTheme?.trim() || undefined,
      productImageUrl: this.sanitizeImageUrl(dto.productImageUrl) || undefined,
      logoUrl: this.sanitizeImageUrl(dto.logoUrl) || undefined,
      preferAiImage: Boolean(dto.preferAiImage),
      imagePrompt: dto.imagePrompt?.trim() || undefined,
    };

    try {
      const response = await fetch(
        `${this.getAiServiceUrl()}/ai/generate-creative-image`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(22000),
        },
      );
      if (!response.ok) {
        throw new Error(`AI poster generator HTTP ${response.status}`);
      }
      const result: any = await response.json();
      await this.enforceAndRecordUsage(
        user,
        'AD_IMAGE_GENERATION',
        0,
        result?.usedAiProvider ? 3.5 : 0,
        {
          dimensions,
          imageSource: result?.imageSource,
          usedAiProvider: Boolean(result?.usedAiProvider),
        },
      );
      return result;
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const [w, h] = dimensions.split('x').map(Number);
      const esc = (s: string) =>
        s
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#1E1B4B"/><text x="64" y="120" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="36" font-weight="800">${esc(resolvedBusinessName)}</text><text x="64" y="280" fill="#FFFFFF" font-family="Inter, sans-serif" font-size="48" font-weight="800">${esc(payload.headline.slice(0, 48))}</text><text x="64" y="${h - 100}" fill="#06B6D4" font-family="Inter, sans-serif" font-size="34" font-weight="800">${esc(payload.productName)} • ₹${payload.sellingPrice.toLocaleString('en-IN')}</text></svg>`;
      const svgDataUri = `data:image/svg+xml;base64,${Buffer.from(svgMarkup, 'utf8').toString('base64')}`;

      await this.enforceAndRecordUsage(user, 'AD_IMAGE_GENERATION', 0, 0, {
        dimensions,
        imageSource: 'TEMPLATE_RENDERER',
        fallback: true,
      });

      return {
        imageSource: 'TEMPLATE_RENDERER',
        usedAiProvider: false,
        provider: 'api-svg-fallback',
        providerStatus: 'not_configured',
        dimensions,
        width: w,
        height: h,
        formatType: payload.formatType,
        aiImageUrl: null,
        svgMarkup,
        svgDataUri,
        productPhotoPreserved: Boolean(payload.productImageUrl),
        notice:
          'Rendered with fallback SVG poster template; AI image provider is not configured.',
      };
    }
  }

  async listCampaigns(
    user: RequestUser,
    filters?: { businessId?: string; storeId?: string; status?: CampaignStatus; platform?: AdPlatform },
  ) {
    const orgId = this.ensureOrg(user);
    const scopedBusinessId = resolveScopedBusinessId(user, filters?.businessId);
    const scopedStoreId = this.resolveScopedStoreId(user, filters?.storeId);

    return this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.adCampaign.findMany({
        where: {
          organizationId: orgId,
          ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
          ...(scopedStoreId ? { storeId: scopedStoreId } : {}),
          ...(filters?.status ? { status: filters.status } : {}),
          ...(filters?.platform ? { platform: filters.platform } : {}),
        },
        include: {
          creatives: { orderBy: { variationIndex: 'asc' } },
          store: { select: { id: true, name: true, city: true } },
          product: { select: { id: true, name: true, sellingPrice: true } },
          adAccount: {
            select: {
              id: true,
              platform: true,
              accountName: true,
              externalAccountId: true,
              status: true,
              permissionStatus: true,
            },
          },
          metrics: { orderBy: { metricDate: 'desc' }, take: 30 },
        },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  async getCampaignPreview(user: RequestUser, campaignId: string) {
    const orgId = this.ensureOrg(user);
    const campaign = await this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.adCampaign.findFirst({
        where: { id: campaignId, organizationId: orgId },
        include: {
          business: { select: { id: true, name: true } },
          store: { select: { id: true, name: true, city: true } },
          product: { select: { id: true, name: true, sellingPrice: true } },
          adAccount: {
            select: {
              id: true,
              platform: true,
              accountName: true,
              externalAccountId: true,
              providerOAuthMode: true,
              permissionStatus: true,
              status: true,
            },
          },
          creatives: { orderBy: { variationIndex: 'asc' } },
          metrics: true,
        },
      }),
    );
    if (!campaign) throw new NotFoundException('Campaign not found');
    assertAssignedBusinessAccess(user, campaign.businessId);
    if (campaign.storeId) this.assertAssignedStoreAccess(user, campaign.storeId);

    const start = campaign.startDate;
    const end = campaign.endDate;
    const durationDays =
      start && end
        ? Math.max(
            1,
            Math.ceil((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)),
          )
        : null;

    const spentPaise = campaign.metrics.reduce((s, m) => s + toPaise(m.spend), 0);
    const budgetModifiedSinceApproval = Boolean(
      campaign.authorizedTotalBudget &&
        campaign.authorizedDailyBudget &&
        (toPaise(campaign.totalBudget) !== toPaise(campaign.authorizedTotalBudget) ||
          toPaise(campaign.dailyBudget) !== toPaise(campaign.authorizedDailyBudget)),
    );

    return {
      campaign,
      approvalSummary: {
        status: campaign.status,
        dailyBudgetInr: Number(campaign.dailyBudget),
        totalBudgetInr: Number(campaign.totalBudget),
        authorizedDailyBudgetInr: campaign.authorizedDailyBudget
          ? Number(campaign.authorizedDailyBudget)
          : null,
        authorizedTotalBudgetInr: campaign.authorizedTotalBudget
          ? Number(campaign.authorizedTotalBudget)
          : null,
        spendingLimitCapInr: campaign.spendingLimitCap
          ? Number(campaign.spendingLimitCap)
          : null,
        spendToDateInr: fromPaise(spentPaise),
        durationDays,
        budgetModifiedSinceApproval,
        requiresOwnerApproval:
          campaign.status !== CampaignStatus.APPROVED ||
          budgetModifiedSinceApproval,
        billingAccountNotice:
          'Advertising expenditure is billed strictly through the business owner’s own connected advertising account — never to ShopGen AI’s ₹299 SaaS subscription or founder account.',
      },
    };
  }

  async createCampaign(
    user: RequestUser,
    dto: {
      businessId?: string;
      storeId?: string;
      adAccountId?: string;
      productId?: string;
      name: string;
      platform: AdPlatform;
      objective: string;
      targetAudience: string;
      targetLocation?: string;
      language?: string;
      dailyBudget: number;
      totalBudget: number;
      spendingLimitCap?: number;
      startDate?: string;
      endDate?: string;
      landingUrl?: string;
      keywords?: string[];
      publishIdempotencyKey?: string;
      submitForApproval?: boolean;
      creatives?: Array<{
        headline: string;
        caption: string;
        cta: string;
        imagePrompt?: string;
        imageUrl?: string;
        uploadedPhotoUrl?: string;
        logoUrl?: string;
        brandColor?: string;
        aspectRatio?: string;
        dimensions?: string;
        formatType?: string;
        imageSource?: string;
        hashtags?: string[];
        posterConcept?: string;
        variationIndex?: number;
      }>;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto.name?.trim()) throw new BadRequestException('Campaign name is required');

    const dailyPaise = toPaise(dto.dailyBudget);
    const totalPaise = toPaise(dto.totalBudget);
    if (dailyPaise <= 0 || totalPaise <= 0) {
      throw new BadRequestException('Daily and total budgets must be greater than ₹0');
    }
    if (totalPaise < dailyPaise) {
      throw new BadRequestException('Total budget cannot be less than daily budget');
    }
    if (dto.spendingLimitCap !== undefined && dto.spendingLimitCap !== null) {
      const capPaise = toPaise(dto.spendingLimitCap);
      if (capPaise <= 0) {
        throw new BadRequestException('Spending limit cap must be greater than ₹0');
      }
      if (totalPaise > capPaise) {
        throw new BadRequestException(
          `Total budget ₹${fromPaise(totalPaise)} exceeds configured spending limit cap ₹${fromPaise(capPaise)}`,
        );
      }
    }

    const startDate = dto.startDate ? new Date(dto.startDate) : null;
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (startDate && Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('Invalid startDate');
    }
    if (endDate && Number.isNaN(endDate.getTime())) {
      throw new BadRequestException('Invalid endDate');
    }
    if (startDate && endDate && endDate < startDate) {
      throw new BadRequestException('endDate cannot be before startDate');
    }

    let businessId = resolveScopedBusinessId(user, dto.businessId);
    const storeId = this.resolveScopedStoreId(user, dto.storeId);

    return this.prisma.withTenantContext(orgId, false, async (tx) => {
      if (businessId) {
        const bizCheck = await tx.business.findFirst({
          where: { id: businessId, organizationId: orgId, deletedAt: null },
        });
        if (!bizCheck) throw new NotFoundException('Business not found');
      } else {
        const biz = await tx.business.findFirst({
          where: { organizationId: orgId, deletedAt: null },
        });
        if (!biz) throw new BadRequestException('No business found');
        businessId = biz.id;
      }

      if (storeId) {
        const storeCheck = await tx.store.findFirst({
          where: { id: storeId, organizationId: orgId, deletedAt: null },
        });
        if (!storeCheck) throw new NotFoundException('Store not found');
        assertAssignedBusinessAccess(user, storeCheck.businessId);
      }

      if (dto.productId) {
        const prodCheck = await tx.product.findFirst({
          where: { id: dto.productId, organizationId: orgId, deletedAt: null },
        });
        if (!prodCheck) throw new NotFoundException('Product not found');
        assertAssignedBusinessAccess(user, prodCheck.businessId);
      }

      if (dto.adAccountId) {
        const acc = await tx.adAccount.findFirst({
          where: { id: dto.adAccountId, organizationId: orgId },
        });
        if (!acc) throw new NotFoundException('Ad account not found');
        assertAssignedBusinessAccess(user, acc.businessId);
      }

      const idempotencyKey =
        dto.publishIdempotencyKey?.trim() || `cmp-${generateSecureToken(12)}`;
      const dup = await tx.adCampaign.findUnique({
        where: { publishIdempotencyKey: idempotencyKey },
      });
      if (dup) {
        throw new ConflictException(
          'A campaign with this publishIdempotencyKey already exists.',
        );
      }

      const langNormalized = ['hi', 'hinglish', 'en'].includes(
        (dto.language || 'en').toLowerCase(),
      )
        ? (dto.language || 'en').toLowerCase()
        : 'en';

      const initialStatus = dto.submitForApproval
        ? CampaignStatus.PENDING_APPROVAL
        : CampaignStatus.DRAFT;

      const campaign = await tx.adCampaign.create({
        data: {
          organizationId: orgId,
          businessId,
          storeId: storeId || null,
          adAccountId: dto.adAccountId || null,
          productId: dto.productId || null,
          name: dto.name.trim(),
          platform: dto.platform,
          objective: dto.objective,
          targetAudience: dto.targetAudience,
          targetLocation: dto.targetLocation?.trim() || null,
          language: langNormalized,
          dailyBudget: fromPaise(dailyPaise),
          totalBudget: fromPaise(totalPaise),
          spendingLimitCap:
            dto.spendingLimitCap !== undefined && dto.spendingLimitCap !== null
              ? fromPaise(toPaise(dto.spendingLimitCap))
              : null,
          startDate,
          endDate,
          landingUrl: dto.landingUrl?.trim() || null,
          keywordsJson: dto.keywords?.length ? (dto.keywords as any) : undefined,
          publishIdempotencyKey: idempotencyKey,
          status: initialStatus,
          creatives: dto.creatives?.length
            ? {
                create: dto.creatives.map((c, idx) => {
                  const dims = SUPPORTED_DIMENSIONS.includes(c.dimensions as any)
                    ? c.dimensions!
                    : '1080x1080';
                  return {
                    organizationId: orgId,
                    headline: c.headline,
                    caption: c.caption,
                    cta: c.cta,
                    imagePrompt: c.imagePrompt || null,
                    imageUrl: this.sanitizeImageUrl(c.imageUrl),
                    uploadedPhotoUrl: this.sanitizeImageUrl(c.uploadedPhotoUrl),
                    logoUrl: this.sanitizeImageUrl(c.logoUrl),
                    brandColor: c.brandColor || null,
                    aspectRatio:
                      dims === '1080x1920'
                        ? '9:16'
                        : dims === '1200x628'
                          ? '1.91:1'
                          : '1:1',
                    dimensions: dims,
                    formatType: c.formatType || 'SOCIAL_POST',
                    imageSource: c.imageSource || 'TEMPLATE',
                    hashtagsJson: c.hashtags?.length
                      ? (c.hashtags as any)
                      : undefined,
                    posterConcept: c.posterConcept || null,
                    variationIndex: c.variationIndex ?? idx + 1,
                    language: langNormalized,
                    status: 'DRAFT',
                  };
                }),
              }
            : undefined,
        },
        include: { creatives: true, store: true, product: true, adAccount: true },
      });

      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action: 'AD_CAMPAIGN_DRAFT_CREATED',
        entityType: 'AdCampaign',
        entityId: campaign.id,
        afterJson: {
          name: campaign.name,
          dailyBudget: campaign.dailyBudget,
          totalBudget: campaign.totalBudget,
          status: initialStatus,
        },
      });

      return campaign;
    });
  }

  async updateCampaign(
    user: RequestUser,
    campaignId: string,
    dto: {
      name?: string;
      adAccountId?: string | null;
      storeId?: string | null;
      targetLocation?: string;
      targetAudience?: string;
      dailyBudget?: number;
      totalBudget?: number;
      spendingLimitCap?: number | null;
      startDate?: string | null;
      endDate?: string | null;
      landingUrl?: string | null;
      keywords?: string[];
      submitForApproval?: boolean;
    },
  ) {
    const orgId = this.ensureOrg(user);
    return this.prisma.withTenantContext(orgId, false, async (tx) => {
      const existing = await tx.adCampaign.findFirst({
        where: { id: campaignId, organizationId: orgId },
      });
      if (!existing) throw new NotFoundException('Campaign not found');
      assertAssignedBusinessAccess(user, existing.businessId);
      if (existing.storeId) this.assertAssignedStoreAccess(user, existing.storeId);

      const nextDailyPaise =
        dto.dailyBudget !== undefined
          ? toPaise(dto.dailyBudget)
          : toPaise(existing.dailyBudget);
      const nextTotalPaise =
        dto.totalBudget !== undefined
          ? toPaise(dto.totalBudget)
          : toPaise(existing.totalBudget);
      if (nextDailyPaise <= 0 || nextTotalPaise <= 0) {
        throw new BadRequestException('Budgets must be greater than ₹0');
      }
      if (nextTotalPaise < nextDailyPaise) {
        throw new BadRequestException('Total budget cannot be less than daily budget');
      }

      const nextCapPaise =
        dto.spendingLimitCap !== undefined
          ? dto.spendingLimitCap === null
            ? null
            : toPaise(dto.spendingLimitCap)
          : existing.spendingLimitCap
            ? toPaise(existing.spendingLimitCap)
            : null;
      if (nextCapPaise !== null && nextTotalPaise > nextCapPaise) {
        throw new BadRequestException(
          `Total budget ₹${fromPaise(nextTotalPaise)} exceeds spending limit cap ₹${fromPaise(nextCapPaise)}`,
        );
      }

      const budgetIncreased =
        nextDailyPaise > toPaise(existing.dailyBudget) ||
        nextTotalPaise > toPaise(existing.totalBudget);
      const majorConfigChanged =
        (dto.name !== undefined && dto.name.trim() !== existing.name) ||
        (dto.adAccountId !== undefined && dto.adAccountId !== existing.adAccountId) ||
        (dto.targetLocation !== undefined &&
          dto.targetLocation !== existing.targetLocation) ||
        (dto.landingUrl !== undefined && dto.landingUrl !== existing.landingUrl);

      const wasAuthorized = (
        [
          CampaignStatus.APPROVED,
          CampaignStatus.SCHEDULED,
          CampaignStatus.ACTIVE,
          CampaignStatus.PAUSED,
        ] as CampaignStatus[]
      ).includes(existing.status);

      const requiresReapproval = wasAuthorized && (budgetIncreased || majorConfigChanged);
      const nextStatus = requiresReapproval
        ? CampaignStatus.PENDING_APPROVAL
        : dto.submitForApproval && existing.status === CampaignStatus.DRAFT
          ? CampaignStatus.PENDING_APPROVAL
          : existing.status;

      const updated = await tx.adCampaign.update({
        where: { id: campaignId },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.adAccountId !== undefined ? { adAccountId: dto.adAccountId } : {}),
          ...(dto.storeId !== undefined ? { storeId: dto.storeId } : {}),
          ...(dto.targetLocation !== undefined
            ? { targetLocation: dto.targetLocation }
            : {}),
          ...(dto.targetAudience !== undefined
            ? { targetAudience: dto.targetAudience }
            : {}),
          ...(dto.dailyBudget !== undefined
            ? { dailyBudget: fromPaise(nextDailyPaise) }
            : {}),
          ...(dto.totalBudget !== undefined
            ? { totalBudget: fromPaise(nextTotalPaise) }
            : {}),
          ...(dto.spendingLimitCap !== undefined
            ? {
                spendingLimitCap:
                  nextCapPaise !== null ? fromPaise(nextCapPaise) : null,
              }
            : {}),
          ...(dto.startDate !== undefined
            ? { startDate: dto.startDate ? new Date(dto.startDate) : null }
            : {}),
          ...(dto.endDate !== undefined
            ? { endDate: dto.endDate ? new Date(dto.endDate) : null }
            : {}),
          ...(dto.landingUrl !== undefined ? { landingUrl: dto.landingUrl } : {}),
          ...(dto.keywords !== undefined ? { keywordsJson: dto.keywords as any } : {}),
          status: nextStatus,
          ...(requiresReapproval
            ? {
                approvedById: null,
                approvedAt: null,
                authorizedDailyBudget: null,
                authorizedTotalBudget: null,
                budgetAuthorizedAt: null,
              }
            : {}),
        },
        include: { creatives: true, store: true, product: true, adAccount: true },
      });

      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action: requiresReapproval
          ? 'AD_CAMPAIGN_REAPPROVAL_REQUIRED'
          : 'AD_CAMPAIGN_UPDATED',
        entityType: 'AdCampaign',
        entityId: campaignId,
        beforeJson: {
          status: existing.status,
          dailyBudget: existing.dailyBudget,
          totalBudget: existing.totalBudget,
        },
        afterJson: {
          status: nextStatus,
          dailyBudget: updated.dailyBudget,
          totalBudget: updated.totalBudget,
          requiresReapproval,
        },
      });

      return {
        campaign: updated,
        requiresReapproval,
        notice: requiresReapproval
          ? 'Budget increase or significant campaign edit reset owner approval. Re-authorization is required before publishing.'
          : 'Campaign updated.',
      };
    });
  }

  async approveOrRejectCampaign(
    user: RequestUser,
    campaignId: string,
    approve: boolean,
    notes?: string,
  ) {
    const orgId = this.ensureOrg(user);
    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.tenantRole !== TenantRole.BUSINESS_ADMIN
    ) {
      throw new ForbiddenException(
        'Explicit approval from Business Owner or Business Admin is required before ad spend authorization',
      );
    }

    return this.prisma.withTenantContext(orgId, false, async (tx) => {
      const campaign = await tx.adCampaign.findFirst({
        where: { id: campaignId, organizationId: orgId },
        include: { adAccount: true },
      });
      if (!campaign) throw new NotFoundException('Campaign not found');
      assertAssignedBusinessAccess(user, campaign.businessId);

      if (
        approve &&
        campaign.spendingLimitCap &&
        toPaise(campaign.totalBudget) > toPaise(campaign.spendingLimitCap)
      ) {
        throw new BadRequestException(
          'Total budget exceeds campaign spending limit cap. Adjust budget or cap before approving.',
        );
      }

      const now = new Date();
      const nextStatus = approve ? CampaignStatus.APPROVED : CampaignStatus.REJECTED;
      const updated = await tx.adCampaign.update({
        where: { id: campaignId },
        data: {
          status: nextStatus,
          approvedById: approve ? user.id : null,
          approvedAt: approve ? now : null,
          authorizedDailyBudget: approve ? campaign.dailyBudget : null,
          authorizedTotalBudget: approve ? campaign.totalBudget : null,
          budgetAuthorizedAt: approve ? now : null,
          notes: notes || campaign.notes,
        },
        include: { creatives: true, store: true, product: true, adAccount: true },
      });

      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action: approve ? 'AD_CAMPAIGN_APPROVED' : 'AD_CAMPAIGN_REJECTED',
        entityType: 'AdCampaign',
        entityId: campaignId,
        beforeJson: { status: campaign.status },
        afterJson: {
          status: nextStatus,
          authorizedDailyBudget: updated.authorizedDailyBudget,
          authorizedTotalBudget: updated.authorizedTotalBudget,
          notes: notes || null,
        },
      });

      return {
        campaign: updated,
        publishedToExternalPlatform: false,
        notice: approve
          ? 'Campaign and budget explicitly authorized by Business Owner/Admin. Click "Publish / Sync" to push if OAuth permissions are approved, or download the Manual Export Pack.'
          : 'Campaign draft rejected.',
      };
    });
  }

  async publishCampaign(
    user: RequestUser,
    campaignId: string,
    idempotencyKey?: string,
  ) {
    const orgId = this.ensureOrg(user);
    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.tenantRole !== TenantRole.BUSINESS_ADMIN
    ) {
      throw new ForbiddenException(
        'Only Business Owner or Business Admin may initiate campaign publishing',
      );
    }

    const campaign = await this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.adCampaign.findFirst({
        where: { id: campaignId, organizationId: orgId },
        include: { adAccount: true },
      }),
    );
    if (!campaign) throw new NotFoundException('Campaign not found');
    assertAssignedBusinessAccess(user, campaign.businessId);

    // Duplicate publishing protection
    if (
      campaign.publishedAt ||
      (idempotencyKey &&
        campaign.publishRequestedAt &&
        campaign.publishIdempotencyKey === idempotencyKey)
    ) {
      return {
        duplicatePrevented: true,
        publishedToExternalPlatform: Boolean(campaign.externalCampaignId),
        campaign,
        notice:
          'Duplicate publish prevented: this campaign already processed a publish request.',
      };
    }

    if (
      campaign.status !== CampaignStatus.APPROVED &&
      campaign.status !== CampaignStatus.SCHEDULED
    ) {
      throw new BadRequestException(
        `Campaign must be owner-APPROVED before publishing (current status: ${campaign.status}).`,
      );
    }

    // Budget guard: ensure active budgets match authorized snapshot
    if (
      !campaign.authorizedTotalBudget ||
      toPaise(campaign.totalBudget) > toPaise(campaign.authorizedTotalBudget) ||
      !campaign.authorizedDailyBudget ||
      toPaise(campaign.dailyBudget) > toPaise(campaign.authorizedDailyBudget)
    ) {
      throw new BadRequestException(
        'Campaign budget is unapproved or exceeds owner-authorized budget. Re-approval required.',
      );
    }

    const remote = await this.adsIntegrations.attemptRemotePublishDraft(
      campaign,
      campaign.adAccount,
    );

    const updated = await this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.adCampaign.update({
        where: { id: campaignId },
        data: {
          publishRequestedAt: new Date(),
          ...(idempotencyKey && !campaign.publishIdempotencyKey
            ? { publishIdempotencyKey: idempotencyKey }
            : {}),
          externalCampaignId: remote.externalCampaignId,
          externalStatus: remote.externalStatus,
          lastSyncError: remote.error,
          ...(remote.externalPublished
            ? {
                publishedAt: new Date(),
                status: CampaignStatus.PAUSED,
              }
            : {}),
        },
        include: { creatives: true, store: true, product: true, adAccount: true },
      }),
    );

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: remote.externalPublished
        ? 'AD_CAMPAIGN_PUBLISHED_REMOTE_PAUSED'
        : 'AD_CAMPAIGN_PUBLISH_LOCAL_ONLY',
      entityType: 'AdCampaign',
      entityId: campaignId,
      afterJson: {
        externalPublished: remote.externalPublished,
        externalStatus: remote.externalStatus,
        externalCampaignId: remote.externalCampaignId,
      },
    });

    return {
      duplicatePrevented: false,
      publishedToExternalPlatform: remote.externalPublished,
      externalStatus: remote.externalStatus,
      manualExportAvailable: !remote.externalPublished,
      campaign: updated,
      notice: remote.externalPublished
        ? `Draft campaign created in paused state on ${campaign.platform} (${remote.externalCampaignId}). Review and resume when ready.`
        : remote.error,
    };
  }

  async pauseOrResumeCampaign(
    user: RequestUser,
    campaignId: string,
    action: 'PAUSE' | 'RESUME',
  ) {
    const orgId = this.ensureOrg(user);
    return this.prisma.withTenantContext(orgId, false, async (tx) => {
      const campaign = await tx.adCampaign.findFirst({
        where: { id: campaignId, organizationId: orgId },
      });
      if (!campaign) throw new NotFoundException('Campaign not found');
      assertAssignedBusinessAccess(user, campaign.businessId);

      if (action === 'RESUME') {
        if (
          !campaign.authorizedTotalBudget ||
          toPaise(campaign.totalBudget) > toPaise(campaign.authorizedTotalBudget)
        ) {
          throw new BadRequestException(
            'Cannot resume campaign without valid owner budget authorization.',
          );
        }
      }

      const nextStatus =
        action === 'PAUSE'
          ? CampaignStatus.PAUSED
          : campaign.externalCampaignId
            ? CampaignStatus.ACTIVE
            : CampaignStatus.SCHEDULED;

      const updated = await tx.adCampaign.update({
        where: { id: campaignId },
        data: { status: nextStatus },
        include: { creatives: true, store: true, product: true },
      });

      await this.auditService.log({
        organizationId: orgId,
        actorId: user.id,
        actorRole: user.tenantRole || user.globalRole,
        action: action === 'PAUSE' ? 'AD_CAMPAIGN_PAUSED' : 'AD_CAMPAIGN_RESUMED',
        entityType: 'AdCampaign',
        entityId: campaignId,
        afterJson: { status: nextStatus },
      });

      return updated;
    });
  }

  async getManualExportPack(user: RequestUser, campaignId: string) {
    const preview = await this.getCampaignPreview(user, campaignId);
    const c = preview.campaign;
    const isGoogle = c.platform === AdPlatform.GOOGLE_ADS;
    return {
      exportedAt: new Date().toISOString(),
      publishingStatus: c.externalCampaignId
        ? 'PUBLISHED_TO_EXTERNAL_ACCOUNT'
        : 'LOCAL_DRAFT_MANUAL_EXPORT',
      platform: c.platform,
      officialAdsManagerUrl: isGoogle
        ? 'https://ads.google.com/aw/campaigns'
        : 'https://adsmanager.facebook.com/adsmanager/manage/campaigns',
      campaignSettings: {
        name: c.name,
        businessName: c.business?.name,
        storeName: c.store?.name || 'All Stores',
        storeCity: c.store?.city || null,
        objective: c.objective,
        targetAudience: c.targetAudience,
        targetLocation: c.targetLocation || c.store?.city || 'India',
        dailyBudgetInr: Number(c.dailyBudget),
        totalBudgetInr: Number(c.totalBudget),
        startDate: c.startDate,
        endDate: c.endDate,
        landingUrl: c.landingUrl,
        keywords: c.keywordsJson || [],
      },
      creatives: c.creatives.map((cr) => ({
        variationIndex: cr.variationIndex,
        headline: cr.headline,
        caption: cr.caption,
        cta: cr.cta,
        dimensions: cr.dimensions,
        formatType: cr.formatType,
        hashtags: cr.hashtagsJson || [],
        posterConcept: cr.posterConcept,
        imageSource: cr.imageSource,
      })),
      disclaimer:
        'Manual Export Pack for uploading into Meta Ads Manager or Google Ads Manager. Spend is billed directly to your connected business ad account.',
    };
  }

  async getAnalytics(
    user: RequestUser,
    query?: { businessId?: string; storeId?: string; platform?: AdPlatform; from?: string; to?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const scopedBusinessId = resolveScopedBusinessId(user, query?.businessId);
    const scopedStoreId = this.resolveScopedStoreId(user, query?.storeId);

    const dateWhere: any = {};
    if (query?.from) dateWhere.gte = new Date(query.from);
    if (query?.to) dateWhere.lte = new Date(query.to);

    return this.prisma.withTenantContext(orgId, false, async (tx) => {
      const campaigns = await tx.adCampaign.findMany({
        where: {
          organizationId: orgId,
          ...(scopedBusinessId ? { businessId: scopedBusinessId } : {}),
          ...(scopedStoreId ? { storeId: scopedStoreId } : {}),
          ...(query?.platform ? { platform: query.platform } : {}),
        },
        include: {
          store: { select: { id: true, name: true, city: true } },
          metrics: {
            where:
              query?.from || query?.to ? { metricDate: dateWhere } : undefined,
            orderBy: { metricDate: 'asc' },
          },
        },
      });

      let spendPaise = 0;
      let revenuePaise = 0;
      let impressions = 0;
      let reach = 0;
      let clicks = 0;
      let conversions = 0;
      let activeCampaigns = 0;

      const byPlatform = new Map<
        string,
        {
          platform: string;
          campaigns: number;
          spendPaise: number;
          impressions: number;
          reach: number;
          clicks: number;
          conversions: number;
          revenuePaise: number;
        }
      >();

      const byStore = new Map<
        string,
        {
          storeId: string;
          storeName: string;
          city: string;
          campaigns: number;
          spendPaise: number;
          impressions: number;
          clicks: number;
          conversions: number;
          revenuePaise: number;
        }
      >();

      const byDate = new Map<
        string,
        { date: string; spendPaise: number; impressions: number; clicks: number; revenuePaise: number }
      >();

      for (const c of campaigns) {
        if (
          c.status === CampaignStatus.ACTIVE ||
          c.status === CampaignStatus.SCHEDULED
        ) {
          activeCampaigns += 1;
        }

        const pKey = c.platform;
        if (!byPlatform.has(pKey)) {
          byPlatform.set(pKey, {
            platform: pKey,
            campaigns: 0,
            spendPaise: 0,
            impressions: 0,
            reach: 0,
            clicks: 0,
            conversions: 0,
            revenuePaise: 0,
          });
        }
        const pBucket = byPlatform.get(pKey)!;
        pBucket.campaigns += 1;

        const sKey = c.storeId || 'ORG_WIDE';
        if (!byStore.has(sKey)) {
          byStore.set(sKey, {
            storeId: sKey,
            storeName: c.store?.name || 'All Stores',
            city: c.store?.city || 'Multi-City',
            campaigns: 0,
            spendPaise: 0,
            impressions: 0,
            clicks: 0,
            conversions: 0,
            revenuePaise: 0,
          });
        }
        const sBucket = byStore.get(sKey)!;
        sBucket.campaigns += 1;

        for (const m of c.metrics) {
          const sp = toPaise(m.spend);
          const rv = toPaise(m.attributedRevenue);
          spendPaise += sp;
          revenuePaise += rv;
          impressions += m.impressions;
          reach += m.reach || 0;
          clicks += m.clicks;
          conversions += m.conversions;

          pBucket.spendPaise += sp;
          pBucket.revenuePaise += rv;
          pBucket.impressions += m.impressions;
          pBucket.reach += m.reach || 0;
          pBucket.clicks += m.clicks;
          pBucket.conversions += m.conversions;

          sBucket.spendPaise += sp;
          sBucket.revenuePaise += rv;
          sBucket.impressions += m.impressions;
          sBucket.clicks += m.clicks;
          sBucket.conversions += m.conversions;

          const dKey = m.metricDate.toISOString().slice(0, 10);
          if (!byDate.has(dKey)) {
            byDate.set(dKey, {
              date: dKey,
              spendPaise: 0,
              impressions: 0,
              clicks: 0,
              revenuePaise: 0,
            });
          }
          const dBucket = byDate.get(dKey)!;
          dBucket.spendPaise += sp;
          dBucket.impressions += m.impressions;
          dBucket.clicks += m.clicks;
          dBucket.revenuePaise += rv;
        }
      }

      const spendInr = fromPaise(spendPaise);
      const revenueInr = fromPaise(revenuePaise);
      const ctrPct =
        impressions > 0 ? calcPercentage(clicks, impressions) : 0;
      const cpcInr =
        clicks > 0 ? Number((spendInr / clicks).toFixed(2)) : null;
      const costPerConversionInr =
        conversions > 0 ? Number((spendInr / conversions).toFixed(2)) : null;
      const roas =
        spendInr > 0 && revenueInr > 0
          ? Number((revenueInr / spendInr).toFixed(2))
          : null;
      const conversionTrackingAvailable = conversions > 0 || revenuePaise > 0;

      return {
        summary: {
          totalCampaigns: campaigns.length,
          activeCampaigns,
          totalSpendInr: spendInr,
          impressions,
          reach,
          clicks,
          ctrPct,
          cpcInr,
          conversions,
          costPerConversionInr,
          attributedRevenueInr: revenueInr,
          roas,
          conversionTrackingAvailable,
          trackingLimitationNote: conversionTrackingAvailable
            ? null
            : 'No verified external Meta Pixel or Google Ads conversion data synced yet. Zero conversions are fabricated.',
        },
        platformBreakdown: Array.from(byPlatform.values()).map((p) => {
          const sp = fromPaise(p.spendPaise);
          const rv = fromPaise(p.revenuePaise);
          return {
            platform: p.platform,
            campaigns: p.campaigns,
            spendInr: sp,
            impressions: p.impressions,
            reach: p.reach,
            clicks: p.clicks,
            ctrPct: p.impressions > 0 ? calcPercentage(p.clicks, p.impressions) : 0,
            cpcInr: p.clicks > 0 ? Number((sp / p.clicks).toFixed(2)) : null,
            conversions: p.conversions,
            attributedRevenueInr: rv,
            roas: sp > 0 && rv > 0 ? Number((rv / sp).toFixed(2)) : null,
          };
        }),
        storeBreakdown: Array.from(byStore.values()).map((s) => {
          const sp = fromPaise(s.spendPaise);
          const rv = fromPaise(s.revenuePaise);
          return {
            storeId: s.storeId,
            storeName: s.storeName,
            city: s.city,
            campaigns: s.campaigns,
            spendInr: sp,
            impressions: s.impressions,
            clicks: s.clicks,
            ctrPct: s.impressions > 0 ? calcPercentage(s.clicks, s.impressions) : 0,
            conversions: s.conversions,
            attributedRevenueInr: rv,
            roas: sp > 0 && rv > 0 ? Number((rv / sp).toFixed(2)) : null,
          };
        }),
        timeSeries: Array.from(byDate.values())
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((d) => ({
            date: d.date,
            spendInr: fromPaise(d.spendPaise),
            impressions: d.impressions,
            clicks: d.clicks,
            attributedRevenueInr: fromPaise(d.revenuePaise),
          })),
      };
    });
  }

  async getMarketingRecommendations(user: RequestUser, storeId?: string) {
    const orgId = this.ensureOrg(user);
    const scopedStoreId = this.resolveScopedStoreId(user, storeId);

    const [inventory, analytics, profitability] = await Promise.all([
      this.inventoryService.getInventoryIntelligence(user, scopedStoreId),
      this.getAnalytics(user, { storeId: scopedStoreId }),
      this.reportsService.getProductProfitability(user, { storeId: scopedStoreId }),
    ]);

    const recommendations: Array<{
      id: string;
      type:
        | 'PROMOTE_FAST_SELLER'
        | 'CLEAR_OVERSTOCK'
        | 'BOOST_SLOW_SELLER'
        | 'FIX_UNDERPERFORMING_AD'
        | 'SEASONAL_CAMPAIGN'
        | 'MULTI_STORE_GAP';
      title: string;
      rationale: string;
      suggestedAction: string;
      requiresOwnerApproval: true;
      autoExecuteDisabled: true;
      supportingData: Record<string, any>;
    }> = [];

    for (const fast of (inventory.fastSelling || []).slice(0, 2)) {
      recommendations.push({
        id: `fast-${fast.productId}`,
        type: 'PROMOTE_FAST_SELLER',
        title: `Scale promotion for fast seller: ${fast.name}`,
        rationale: `Sold ${fast.qtySold30d} units in the last 30 days with ${fast.availableQty} units currently in stock.`,
        suggestedAction:
          'Create an Instagram Post / Meta Sales campaign draft featuring verified pricing (requires your budget approval).',
        requiresOwnerApproval: true,
        autoExecuteDisabled: true,
        supportingData: {
          productId: fast.productId,
          productName: fast.name,
          qtySold30d: fast.qtySold30d,
          availableQty: fast.availableQty,
        },
      });
    }

    for (const over of (inventory.overstockAlerts || []).slice(0, 2)) {
      recommendations.push({
        id: `over-${over.productId}`,
        type: 'CLEAR_OVERSTOCK',
        title: `Run clearance offer on excess stock: ${over.name}`,
        rationale: `${over.availableQty} units tied up (${over.qtySold30d} sold in 30 days).`,
        suggestedAction:
          'Draft a discount poster (1080×1080 or 1080×1920) with a verified offer and owner-approved cap.',
        requiresOwnerApproval: true,
        autoExecuteDisabled: true,
        supportingData: {
          productId: over.productId,
          productName: over.name,
          availableQty: over.availableQty,
          qtySold30d: over.qtySold30d,
          tiedUpValueInr: over.tiedUpValue,
        },
      });
    }

    for (const slow of (inventory.slowSelling || []).slice(0, 1)) {
      recommendations.push({
        id: `slow-${slow.productId}`,
        type: 'BOOST_SLOW_SELLER',
        title: `Re-engage local buyers for slow mover: ${slow.name}`,
        rationale: `Only ${slow.qtySold30d} unit(s) sold in 30 days across ${slow.availableQty} available units.`,
        suggestedAction:
          'Test a Hinglish / local-city search & social campaign variation highlighting genuine product value.',
        requiresOwnerApproval: true,
        autoExecuteDisabled: true,
        supportingData: {
          productId: slow.productId,
          productName: slow.name,
          qtySold30d: slow.qtySold30d,
          availableQty: slow.availableQty,
        },
      });
    }

    // Underperforming campaign check
    const campaigns = await this.prisma.withTenantContext(orgId, false, (tx) =>
      tx.adCampaign.findMany({
        where: {
          organizationId: orgId,
          status: { in: [CampaignStatus.ACTIVE, CampaignStatus.PAUSED, CampaignStatus.SCHEDULED] },
        },
        include: { metrics: true },
      }),
    );

    for (const c of campaigns) {
      const imp = c.metrics.reduce((s, m) => s + m.impressions, 0);
      const clk = c.metrics.reduce((s, m) => s + m.clicks, 0);
      const sp = fromPaise(c.metrics.reduce((s, m) => s + toPaise(m.spend), 0));
      const ctr = imp > 0 ? calcPercentage(clk, imp) : 0;
      if (sp > 0 && imp >= 500 && ctr < 1.0) {
        recommendations.push({
          id: `under-${c.id}`,
          type: 'FIX_UNDERPERFORMING_AD',
          title: `Refresh headline/creative for "${c.name}" (CTR ${ctr}%)`,
          rationale: `Campaign spent ₹${sp.toLocaleString('en-IN')} across ${imp.toLocaleString('en-IN')} impressions with ${clk} clicks (${ctr}% CTR).`,
          suggestedAction:
            'Generate 3 fresh A/B creative variations or pause the campaign before increasing budget.',
          requiresOwnerApproval: true,
          autoExecuteDisabled: true,
          supportingData: {
            campaignId: c.id,
            spendInr: sp,
            impressions: imp,
            clicks: clk,
            ctrPct: ctr,
          },
        });
      }
    }

    const istMonth = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        month: 'numeric',
      }).format(new Date()),
    );
    const seasonalLabel =
      istMonth >= 10 && istMonth <= 11
        ? 'Festive & Diwali Shopping Season'
        : istMonth >= 3 && istMonth <= 6
          ? 'Summer Retail Demand'
          : istMonth >= 7 && istMonth <= 9
            ? 'Monsoon & Independence Day Promotions'
            : 'Winter & Year-End Clearance';

    recommendations.push({
      id: `seasonal-${istMonth}`,
      type: 'SEASONAL_CAMPAIGN',
      title: `Plan ${seasonalLabel} campaign draft`,
      rationale: `Aligned with current Indian retail calendar month (${seasonalLabel}) using your top catalog items.`,
      suggestedAction:
        'Use the Festival Poster generator in the Creative Studio and review preview before spending.',
      requiresOwnerApproval: true,
      autoExecuteDisabled: true,
      supportingData: {
        season: seasonalLabel,
        topProfitProductsCount: Array.isArray((profitability as any)?.products)
          ? (profitability as any).products.length
          : 0,
      },
    });

    const storesWithZeroAds = (analytics.storeBreakdown || []).filter(
      (s) => s.campaigns === 0,
    );
    if (storesWithZeroAds.length > 0) {
      recommendations.push({
        id: 'store-gap',
        type: 'MULTI_STORE_GAP',
        title: `Store ad coverage gap in ${storesWithZeroAds[0].storeName}`,
        rationale: `${storesWithZeroAds[0].storeName} (${storesWithZeroAds[0].city}) has no localized campaigns configured.`,
        suggestedAction:
          'Create a store-specific location ad to compare ROAS across your branches.',
        requiresOwnerApproval: true,
        autoExecuteDisabled: true,
        supportingData: storesWithZeroAds[0],
      });
    }

    return {
      generatedAt: new Date().toISOString(),
      recommendations,
      disclaimer:
        'All recommendations are grounded in your verified inventory, sales, and ad records. Advertising outcomes, clicks, or revenue growth are never guaranteed. No budget is ever spent automatically without explicit Business Owner approval.',
    };
  }

  runAutomationScan(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.adsAutomation.executeOrganizationAdScan(orgId);
  }

  enqueueAutomationScan(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.adsAutomation.scheduleOrganizationScan(orgId);
  }

  getAutomationQueueStatus(user: RequestUser) {
    return this.adsAutomation.getQueueStatus(user);
  }
}
