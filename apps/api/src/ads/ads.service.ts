import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdPlatform, CampaignStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import { encryptSecret } from '../common/crypto.util';
import { fromPaise, toPaise } from '../common/money.util';

@Injectable()
export class AdsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) throw new ForbiddenException('Organization context required');
    return user.organizationId;
  }

  async listAdAccounts(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.prisma.adAccount.findMany({
      where: { organizationId: orgId },
      select: {
        id: true,
        businessId: true,
        platform: true,
        accountName: true,
        externalAccountId: true,
        status: true,
        createdAt: true,
      },
    });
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
    let businessId = dto.businessId;
    if (businessId) {
      const bizCheck = await this.prisma.business.findFirst({
        where: { id: businessId, organizationId: orgId, deletedAt: null },
      });
      if (!bizCheck) throw new NotFoundException('Business not found');
    } else {
      const biz = await this.prisma.business.findFirst({
        where: { organizationId: orgId, deletedAt: null },
      });
      if (!biz) throw new BadRequestException('No business found');
      businessId = biz.id;
    }

    const account = await this.prisma.adAccount.create({
      data: {
        organizationId: orgId,
        businessId,
        platform: dto.platform,
        accountName: dto.accountName.trim(),
        externalAccountId: dto.externalAccountId?.trim() || null,
        encryptedToken: dto.accessToken ? encryptSecret(dto.accessToken) : null,
        status: 'PENDING_API_APPROVAL',
      },
      select: {
        id: true,
        businessId: true,
        platform: true,
        accountName: true,
        status: true,
        createdAt: true,
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'AD_ACCOUNT_CONNECTED',
      entityType: 'AdAccount',
      entityId: account.id,
      afterJson: { platform: dto.platform, accountName: dto.accountName },
    });

    return {
      account,
      publishingEnabled: false,
      message:
        'Ad account registered in integration-ready mode. Direct publishing remains disabled until platform OAuth app review and live API permissions are approved.',
    };
  }

  async generateCreatives(
    user: RequestUser,
    dto: {
      productId?: string;
      productName?: string;
      sellingPrice?: number;
      storeId?: string;
      platform: AdPlatform;
      objective: string;
      targetAudience: string;
      language: 'en' | 'hi';
      offerText?: string;
    },
  ) {
    const orgId = this.ensureOrg(user);
    let productName = dto.productName || 'Featured Product';
    let sellingPrice = Number(dto.sellingPrice) || 999;
    let storeCity = 'India';

    if (dto.productId) {
      const product = await this.prisma.product.findFirst({
        where: { id: dto.productId, organizationId: orgId, deletedAt: null },
      });
      if (product) {
        productName = product.name;
        sellingPrice = Number(product.sellingPrice);
      }
    }

    if (dto.storeId) {
      const store = await this.prisma.store.findFirst({
        where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
      });
      if (store) storeCity = store.city;
    }

    let generated: any = null;
    const aiUrl = process.env.AI_SERVICE_URL;
    if (aiUrl) {
      try {
        const resp = await fetch(`${aiUrl}/ai/generate-ads`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productName,
            sellingPrice,
            storeCity,
            platform: dto.platform,
            objective: dto.objective,
            targetAudience: dto.targetAudience,
            language: dto.language,
            offerText: dto.offerText,
          }),
          signal: AbortSignal.timeout(3000),
        });
        if (resp.ok) generated = await resp.json();
      } catch {
        generated = null;
      }
    }

    if (!generated) {
      const isHi = dto.language === 'hi';
      const offer = dto.offerText || `₹${sellingPrice.toLocaleString('en-IN')}`;
      generated = {
        platform: dto.platform,
        language: dto.language,
        publishingEnabled: false,
        notice:
          'Generated as draft creatives only. Owner approval and connected authorized ad account credentials are required before publishing.',
        variations: isHi
          ? [
              {
                variationIndex: 1,
                headline: `${productName} – ${storeCity} में खास ऑफर!`,
                caption: `${storeCity} के ग्राहकों के लिए बेहतरीन डील: ${productName} अब ${offer} में। आज ही ऑर्डर करें या हमारे स्टोर पर आएं।`,
                cta: 'अभी खरीदें',
                imagePrompt: `Clean studio product promo banner for ${productName} in ${storeCity}`,
              },
              {
                variationIndex: 2,
                headline: `भरोसेमंद क्वालिटी: ${productName}`,
                caption: `${dto.targetAudience} के लिए बेस्ट चॉइस। सीमित स्टॉक उपलब्ध!`,
                cta: 'ऑफर देखें',
                imagePrompt: `Modern retail showcase card for ${productName} in Hindi`,
              },
              {
                variationIndex: 3,
                headline: `सीमित समय डील – ${productName}`,
                caption: `${offer} में शानदार बचत। अपने नजदीकी ${storeCity} स्टोर से खरीदें।`,
                cta: 'स्टोर विजिट करें',
                imagePrompt: `Festive retail graphic for ${productName}`,
              },
            ]
          : [
              {
                variationIndex: 1,
                headline: `${productName} – Exclusive Offer in ${storeCity}`,
                caption: `Discover ${productName} at ${offer}. Tailored for ${dto.targetAudience} across ${storeCity}.`,
                cta: 'Shop Now',
                imagePrompt: `Clean commercial studio banner for ${productName} in ${storeCity}`,
              },
              {
                variationIndex: 2,
                headline: `Upgrade Today with ${productName}`,
                caption: `Trusted quality at ₹${sellingPrice.toLocaleString('en-IN')}. Visit our ${storeCity} branch or message us to reserve yours.`,
                cta: 'Grab Deal',
                imagePrompt: `Modern minimalist promo card for ${productName}`,
              },
              {
                variationIndex: 3,
                headline: `Limited Stock: ${productName} (${storeCity})`,
                caption: `Don't miss out on ${offer}. Fast billing and guaranteed quality at our ${storeCity} store.`,
                cta: 'Visit Store',
                imagePrompt: `High-contrast retail spotlight photo of ${productName}`,
              },
            ],
      };
    }

    await this.prisma.usageRecord.create({
      data: {
        organizationId: orgId,
        userId: user.id,
        feature: 'AI_AD_CREATIVES',
        tokensUsed: 420,
        estimatedCostInr: 0.4,
        metadata: { platform: dto.platform, language: dto.language },
      },
    });

    return generated;
  }

  async listCampaigns(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.prisma.adCampaign.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      include: {
        business: { select: { id: true, name: true } },
        store: { select: { id: true, name: true, city: true } },
        product: { select: { id: true, name: true, sellingPrice: true } },
        creatives: { orderBy: { variationIndex: 'asc' } },
      },
    });
  }

  async createCampaign(
    user: RequestUser,
    dto: {
      businessId?: string;
      storeId?: string;
      productId?: string;
      name: string;
      platform: AdPlatform;
      objective: string;
      targetAudience: string;
      language: string;
      dailyBudget: number;
      totalBudget: number;
      creatives?: Array<{
        headline: string;
        caption: string;
        cta: string;
        imagePrompt?: string;
        variationIndex?: number;
      }>;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!Number.isFinite(Number(dto.dailyBudget)) || Number(dto.dailyBudget) <= 0) {
      throw new BadRequestException('Daily budget must be greater than zero');
    }
    if (!Number.isFinite(Number(dto.totalBudget)) || Number(dto.totalBudget) < Number(dto.dailyBudget)) {
      throw new BadRequestException('Total budget must be at least equal to daily budget');
    }

    let businessId = dto.businessId;
    if (businessId) {
      const bizCheck = await this.prisma.business.findFirst({
        where: { id: businessId, organizationId: orgId, deletedAt: null },
      });
      if (!bizCheck) throw new NotFoundException('Business not found');
    } else {
      const biz = await this.prisma.business.findFirst({
        where: { organizationId: orgId, deletedAt: null },
      });
      if (!biz) throw new BadRequestException('No business found');
      businessId = biz.id;
    }

    if (dto.storeId) {
      const storeCheck = await this.prisma.store.findFirst({
        where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
      });
      if (!storeCheck) throw new NotFoundException('Store not found');
    }
    if (dto.productId) {
      const prodCheck = await this.prisma.product.findFirst({
        where: { id: dto.productId, organizationId: orgId, deletedAt: null },
      });
      if (!prodCheck) throw new NotFoundException('Product not found');
    }

    const campaign = await this.prisma.adCampaign.create({
      data: {
        organizationId: orgId,
        businessId,
        storeId: dto.storeId || null,
        productId: dto.productId || null,
        name: dto.name.trim(),
        platform: dto.platform,
        objective: dto.objective,
        targetAudience: dto.targetAudience,
        language: dto.language === 'hi' ? 'hi' : 'en',
        dailyBudget: fromPaise(toPaise(dto.dailyBudget)),
        totalBudget: fromPaise(toPaise(dto.totalBudget)),
        status: CampaignStatus.DRAFT,
        creatives: dto.creatives?.length
          ? {
              create: dto.creatives.map((c, idx) => ({
                organizationId: orgId,
                headline: c.headline,
                caption: c.caption,
                cta: c.cta,
                imagePrompt: c.imagePrompt || null,
                variationIndex: c.variationIndex ?? idx + 1,
                language: dto.language === 'hi' ? 'hi' : 'en',
                status: 'DRAFT',
              })),
            }
          : undefined,
      },
      include: { creatives: true, store: true, product: true },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'AD_CAMPAIGN_DRAFT_CREATED',
      entityType: 'AdCampaign',
      entityId: campaign.id,
      afterJson: { name: campaign.name, dailyBudget: campaign.dailyBudget, status: 'DRAFT' },
    });

    return campaign;
  }

  async approveOrRejectCampaign(
    user: RequestUser,
    campaignId: string,
    approve: boolean,
    notes?: string,
  ) {
    const orgId = this.ensureOrg(user);
    const campaign = await this.prisma.adCampaign.findFirst({
      where: { id: campaignId, organizationId: orgId },
    });
    if (!campaign) throw new NotFoundException('Campaign not found');

    const nextStatus = approve ? CampaignStatus.APPROVED : CampaignStatus.REJECTED;
    const updated = await this.prisma.adCampaign.update({
      where: { id: campaignId },
      data: {
        status: nextStatus,
        approvedById: approve ? user.id : null,
        approvedAt: approve ? new Date() : null,
        notes: notes || campaign.notes,
      },
      include: { creatives: true },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: approve ? 'AD_CAMPAIGN_APPROVED' : 'AD_CAMPAIGN_REJECTED',
      entityType: 'AdCampaign',
      entityId: campaignId,
      beforeJson: { status: campaign.status },
      afterJson: { status: nextStatus, notes: notes || null },
    });

    return {
      campaign: updated,
      publishedToExternalPlatform: false,
      notice: approve
        ? 'Campaign approved internally. External publishing remains disabled until Meta/Google Ad Account OAuth credentials and app review are completed.'
        : 'Campaign draft rejected.',
    };
  }
}
