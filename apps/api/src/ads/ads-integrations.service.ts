import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { AdPlatform } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import {
  decryptSecret,
  encryptSecret,
  generateSecureToken,
} from '../common/crypto.util';
import { assertAssignedBusinessAccess } from '../common/tenant-scope.util';
import { resolveOAuthStateSecret } from '../common/secret-redact.util';

const META_GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || 'v21.0';
const GOOGLE_ADS_VERSION = process.env.GOOGLE_ADS_API_VERSION?.trim() || 'v18';

export interface SignedOAuthStatePayload {
  organizationId: string;
  businessId: string;
  userId: string;
  platform: AdPlatform;
  nonce: string;
  exp: number;
}

@Injectable()
export class AdsIntegrationsService {
  private readonly logger = new Logger(AdsIntegrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return user.organizationId;
  }

  private getStateSigningSecret(): string {
    return resolveOAuthStateSecret();
  }

  private signOAuthState(payload: SignedOAuthStatePayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getStateSigningSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifyOAuthState(rawState: string): SignedOAuthStatePayload {
    const [encoded, sig] = String(rawState || '').split('.');
    if (!encoded || !sig) {
      throw new BadRequestException('Invalid OAuth state parameter');
    }
    const expected = crypto
      .createHmac('sha256', this.getStateSigningSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new ForbiddenException('OAuth state signature mismatch');
    }
    let parsed: SignedOAuthStatePayload;
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Malformed OAuth state payload');
    }
    if (!parsed.exp || Date.now() > parsed.exp) {
      throw new BadRequestException('OAuth state expired — please restart connection flow');
    }
    return parsed;
  }

  getIntegrationReadiness() {
    const metaAppId = Boolean(process.env.META_APP_ID?.trim());
    const metaAppSecret = Boolean(process.env.META_APP_SECRET?.trim());
    const googleClientId = Boolean(process.env.GOOGLE_CLIENT_ID?.trim());
    const googleClientSecret = Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim());
    const googleDevToken = Boolean(process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim());
    const aiImageProvider = process.env.AI_IMAGE_PROVIDER?.trim() || '';
    const aiImageKey =
      Boolean(process.env.AI_IMAGE_API_KEY?.trim()) ||
      (process.env.AI_PROVIDER?.trim().toLowerCase() === 'openai' &&
        Boolean(process.env.AI_API_KEY?.trim()));

    const apiBaseUrl =
      process.env.API_PUBLIC_URL?.trim() ||
      process.env.NEXT_PUBLIC_API_URL?.trim() ||
      'http://localhost:4000';

    return {
      meta: {
        configured: metaAppId && metaAppSecret,
        graphVersion: META_GRAPH_VERSION,
        missingEnvVars: [
          ...(!metaAppId ? ['META_APP_ID'] : []),
          ...(!metaAppSecret ? ['META_APP_SECRET'] : []),
        ],
        requiredPermissions: [
          'ads_management',
          'ads_read',
          'pages_show_list',
          'pages_read_engagement',
          'instagram_basic',
          'business_management',
        ],
        redirectUri: `${apiBaseUrl.replace(/\/$/, '')}/api/ads/oauth/meta/callback`,
        manualFallbackAvailable: true,
      },
      googleAds: {
        oauthConfigured: googleClientId && googleClientSecret,
        developerTokenConfigured: googleDevToken,
        livePublishingReady: googleClientId && googleClientSecret && googleDevToken,
        apiVersion: GOOGLE_ADS_VERSION,
        missingEnvVars: [
          ...(!googleClientId ? ['GOOGLE_CLIENT_ID'] : []),
          ...(!googleClientSecret ? ['GOOGLE_CLIENT_SECRET'] : []),
          ...(!googleDevToken ? ['GOOGLE_ADS_DEVELOPER_TOKEN'] : []),
        ],
        requiredScopes: ['https://www.googleapis.com/auth/adwords'],
        redirectUri: `${apiBaseUrl.replace(/\/$/, '')}/api/ads/oauth/google/callback`,
        manualFallbackAvailable: true,
      },
      aiImage: {
        configured: aiImageProvider === 'openai' && aiImageKey,
        provider: aiImageProvider || 'template-svg-renderer',
        missingEnvVars:
          aiImageProvider === 'openai' && aiImageKey
            ? []
            : ['AI_IMAGE_PROVIDER', 'AI_IMAGE_API_KEY'],
        templateRendererAvailable: true,
      },
    };
  }

  async initiateOAuth(
    user: RequestUser,
    platform: AdPlatform,
    businessId: string,
    redirectUri?: string,
  ) {
    const orgId = this.ensureOrg(user);
    assertAssignedBusinessAccess(user, businessId);
    const biz = await this.prisma.withTenantContext(
      orgId,
      false,
      (tx) =>
        tx.business.findFirst({
          where: { id: businessId, organizationId: orgId },
          select: { id: true, name: true },
        }),
    );
    if (!biz) {
      throw new NotFoundException('Business not found in organization');
    }

    const readiness = this.getIntegrationReadiness();
    const state = this.signOAuthState({
      organizationId: orgId,
      businessId,
      userId: user.id,
      platform,
      nonce: generateSecureToken(12),
      exp: Date.now() + 15 * 60 * 1000,
    });

    if (
      platform === AdPlatform.META_ADS ||
      platform === AdPlatform.FACEBOOK_ADS ||
      platform === AdPlatform.INSTAGRAM_ADS
    ) {
      if (!readiness.meta.configured) {
        return {
          configured: false,
          platform,
          businessId,
          status: 'MANUAL_CONFIGURATION_REQUIRED',
          missingEnvVars: readiness.meta.missingEnvVars,
          requiredPermissions: readiness.meta.requiredPermissions,
          redirectUri: redirectUri || readiness.meta.redirectUri,
          authorizationUrl: null,
          message:
            'Meta Marketing API OAuth credentials (META_APP_ID / META_APP_SECRET) are not configured on this server. Connect an offline account reference for local campaign planning & manual Ads Manager export, or configure Meta App credentials first.',
        };
      }

      const callback = redirectUri || readiness.meta.redirectUri;
      const params = new URLSearchParams({
        client_id: process.env.META_APP_ID!.trim(),
        redirect_uri: callback,
        state,
        scope: readiness.meta.requiredPermissions.join(','),
        response_type: 'code',
      });
      return {
        configured: true,
        platform,
        businessId,
        status: 'OAUTH_READY',
        redirectUri: callback,
        authorizationUrl: `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth?${params.toString()}`,
      };
    }

    if (platform === AdPlatform.GOOGLE_ADS) {
      if (!readiness.googleAds.oauthConfigured) {
        return {
          configured: false,
          platform,
          businessId,
          status: 'MANUAL_CONFIGURATION_REQUIRED',
          missingEnvVars: readiness.googleAds.missingEnvVars,
          requiredScopes: readiness.googleAds.requiredScopes,
          redirectUri: redirectUri || readiness.googleAds.redirectUri,
          authorizationUrl: null,
          message:
            'Google Ads OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_ADS_DEVELOPER_TOKEN) are not configured. Use local campaign planning & Search Ads export fallback until configured.',
        };
      }

      const callback = redirectUri || readiness.googleAds.redirectUri;
      const params = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!.trim(),
        redirect_uri: callback,
        response_type: 'code',
        scope: readiness.googleAds.requiredScopes.join(' '),
        access_type: 'offline',
        prompt: 'consent',
        state,
      });
      return {
        configured: true,
        platform,
        businessId,
        status: 'OAUTH_READY',
        redirectUri: callback,
        authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      };
    }

    throw new BadRequestException(`OAuth not supported for platform ${platform}`);
  }

  async completeOAuthCallback(
    provider: 'meta' | 'google',
    code: string,
    rawState: string,
    redirectUri?: string,
    authenticatedUser?: RequestUser,
  ) {
    if (!code?.trim()) {
      throw new BadRequestException('Authorization code is required');
    }
    const state = this.verifyOAuthState(rawState);
    if (
      authenticatedUser &&
      authenticatedUser.organizationId !== state.organizationId
    ) {
      throw new ForbiddenException('OAuth state belongs to a different organization');
    }

    if (provider === 'meta') {
      const appId = process.env.META_APP_ID?.trim();
      const appSecret = process.env.META_APP_SECRET?.trim();
      if (!appId || !appSecret) {
        throw new BadRequestException(
          'META_APP_ID and META_APP_SECRET must be configured before completing Meta OAuth callback',
        );
      }
      const callback = redirectUri || this.getIntegrationReadiness().meta.redirectUri;
      const tokenParams = new URLSearchParams({
        client_id: appId,
        redirect_uri: callback,
        client_secret: appSecret,
        code: code.trim(),
      });
      const resp = await fetch(
        `https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token?${tokenParams.toString()}`,
        { signal: AbortSignal.timeout(10000) },
      );
      const tokenData: any = await resp.json().catch(() => ({}));
      if (!resp.ok || !tokenData?.access_token) {
        throw new BadRequestException(
          tokenData?.error?.message || 'Meta OAuth token exchange failed',
        );
      }

      const accessToken = String(tokenData.access_token);
      const expiresIn = Number(tokenData.expires_in || 5184000);
      const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000);

      const assets = await this.fetchMetaAssets(accessToken);
      const primaryAdAcc = assets.adAccounts[0];

      const saved = await this.prisma.withTenantContext(
        state.organizationId,
        false,
        async (tx) => {
          const account = await tx.adAccount.create({
            data: {
              organizationId: state.organizationId,
              businessId: state.businessId,
              platform: state.platform,
              accountName:
                primaryAdAcc?.name ||
                assets.pages[0]?.name ||
                'Connected Meta Ad Account',
              externalAccountId: primaryAdAcc?.id || null,
              encryptedToken: encryptSecret(accessToken),
              providerOAuthMode: 'OAUTH',
              tokenExpiresAt,
              scopes: assets.grantedScopes.join(','),
              permissionStatus: assets.hasAdsManagement
                ? 'APPROVED'
                : 'PENDING_APP_REVIEW',
              pagesJson: assets.pages as any,
              instagramAccountsJson: assets.instagramAccounts as any,
              adAccountsJson: assets.adAccounts as any,
              lastSyncedAt: new Date(),
              status: assets.hasAdsManagement
                ? 'CONNECTED'
                : 'CONNECTED_LIMITED_PERMISSIONS',
            },
          });
          return account;
        },
      );

      await this.audit.log({
        organizationId: state.organizationId,
        actorId: state.userId,
        actorRole: 'OWNER',
        action: 'AD_ACCOUNT_OAUTH_CONNECTED',
        entityType: 'AdAccount',
        entityId: saved.id,
        afterJson: { platform: saved.platform, permissionStatus: saved.permissionStatus },
      });

      return this.sanitizeAccountView(saved);
    }

    // Google OAuth callback
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      throw new BadRequestException(
        'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured before completing Google OAuth callback',
      );
    }
    const callback = redirectUri || this.getIntegrationReadiness().googleAds.redirectUri;
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: code.trim(),
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callback,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10000),
    });
    const tokenData: any = await tokenResp.json().catch(() => ({}));
    if (!tokenResp.ok || !tokenData?.access_token) {
      throw new BadRequestException(
        tokenData?.error_description || tokenData?.error || 'Google OAuth exchange failed',
      );
    }

    const accessToken = String(tokenData.access_token);
    const refreshToken = tokenData.refresh_token ? String(tokenData.refresh_token) : null;
    const expiresIn = Number(tokenData.expires_in || 3600);
    const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000);
    const googleAssets = await this.fetchGoogleAdsCustomers(accessToken);

    const saved = await this.prisma.withTenantContext(
      state.organizationId,
      false,
      (tx) =>
        tx.adAccount.create({
          data: {
            organizationId: state.organizationId,
            businessId: state.businessId,
            platform: AdPlatform.GOOGLE_ADS,
            accountName:
              googleAssets.customers[0]?.descriptiveName ||
              googleAssets.customers[0]?.resourceName ||
              'Connected Google Ads Account',
            externalAccountId: googleAssets.customers[0]?.customerId || null,
            encryptedToken: encryptSecret(accessToken),
            encryptedRefreshToken: refreshToken ? encryptSecret(refreshToken) : null,
            providerOAuthMode: 'OAUTH',
            tokenExpiresAt,
            scopes: String(tokenData.scope || 'adwords'),
            permissionStatus: googleAssets.developerTokenConfigured
              ? 'APPROVED'
              : 'PENDING_DEVELOPER_TOKEN',
            adAccountsJson: googleAssets.customers as any,
            lastSyncedAt: new Date(),
            lastError: googleAssets.error || null,
            status: googleAssets.developerTokenConfigured
              ? 'CONNECTED'
              : 'CONNECTED_LIMITED_PERMISSIONS',
          },
        }),
    );

    await this.audit.log({
      organizationId: state.organizationId,
      actorId: state.userId,
      actorRole: 'OWNER',
      action: 'AD_ACCOUNT_OAUTH_CONNECTED',
      entityType: 'AdAccount',
      entityId: saved.id,
      afterJson: { platform: saved.platform, permissionStatus: saved.permissionStatus },
    });

    return this.sanitizeAccountView(saved);
  }

  private async fetchMetaAssets(accessToken: string): Promise<{
    pages: any[];
    instagramAccounts: any[];
    adAccounts: any[];
    grantedScopes: string[];
    hasAdsManagement: boolean;
  }> {
    try {
      const [permRes, pagesRes, adAccRes] = await Promise.all([
        fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/me/permissions?access_token=${encodeURIComponent(accessToken)}`,
          { signal: AbortSignal.timeout(8000) },
        ),
        fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/me/accounts?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(accessToken)}`,
          { signal: AbortSignal.timeout(8000) },
        ),
        fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/me/adaccounts?fields=id,name,account_status,currency&access_token=${encodeURIComponent(accessToken)}`,
          { signal: AbortSignal.timeout(8000) },
        ),
      ]);
      const permsJson: any = await permRes.json().catch(() => ({}));
      const pagesJson: any = await pagesRes.json().catch(() => ({}));
      const adAccJson: any = await adAccRes.json().catch(() => ({}));

      const grantedScopes = (permsJson?.data || [])
        .filter((p: any) => p.status === 'granted')
        .map((p: any) => String(p.permission));
      const pages = (pagesJson?.data || []).map((p: any) => ({
        id: p.id,
        name: p.name,
        hasInstagram: Boolean(p.instagram_business_account),
      }));
      const instagramAccounts = (pagesJson?.data || [])
        .filter((p: any) => p.instagram_business_account)
        .map((p: any) => ({
          id: p.instagram_business_account.id,
          username: p.instagram_business_account.username || p.name,
          pageId: p.id,
        }));
      const adAccounts = (adAccJson?.data || []).map((a: any) => ({
        id: a.id,
        name: a.name,
        currency: a.currency || 'INR',
        accountStatus: a.account_status,
      }));

      return {
        pages,
        instagramAccounts,
        adAccounts,
        grantedScopes,
        hasAdsManagement: grantedScopes.includes('ads_management'),
      };
    } catch {
      return {
        pages: [],
        instagramAccounts: [],
        adAccounts: [],
        grantedScopes: [],
        hasAdsManagement: false,
      };
    }
  }

  private async fetchGoogleAdsCustomers(accessToken: string): Promise<{
    developerTokenConfigured: boolean;
    customers: Array<{ customerId: string; resourceName: string; descriptiveName?: string }>;
    error?: string;
  }> {
    const devToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
    if (!devToken) {
      return {
        developerTokenConfigured: false,
        customers: [],
        error: 'GOOGLE_ADS_DEVELOPER_TOKEN is not configured; customer discovery deferred.',
      };
    }
    try {
      const resp = await fetch(
        `https://googleads.googleapis.com/${GOOGLE_ADS_VERSION}/customers:listAccessibleCustomers`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'developer-token': devToken,
          },
          signal: AbortSignal.timeout(8000),
        },
      );
      const data: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        return {
          developerTokenConfigured: true,
          customers: [],
          error: data?.error?.message || `Google Ads API HTTP ${resp.status}`,
        };
      }
      const customers = (data?.resourceNames || []).map((rn: string) => ({
        resourceName: rn,
        customerId: rn.replace('customers/', ''),
      }));
      return { developerTokenConfigured: true, customers };
    } catch (err) {
      return {
        developerTokenConfigured: true,
        customers: [],
        error: err instanceof Error ? err.message : 'Google Ads discovery failed',
      };
    }
  }

  async syncAccountData(user: RequestUser, accountId: string) {
    const orgId = this.ensureOrg(user);
    const account = await this.prisma.withTenantContext(
      orgId,
      false,
      (tx) =>
        tx.adAccount.findFirst({
          where: { id: accountId, organizationId: orgId },
        }),
    );
    if (!account) throw new NotFoundException('Ad account not found');
    assertAssignedBusinessAccess(user, account.businessId);

    if (account.status === 'DISCONNECTED' || !account.encryptedToken) {
      const updated = await this.prisma.withTenantContext(
        orgId,
        false,
        (tx) =>
          tx.adAccount.update({
            where: { id: account.id },
            data: {
              lastError:
                account.providerOAuthMode === 'MANUAL'
                  ? 'Manual reference account has no OAuth access token. Use OAuth or manual Ads Manager export.'
                  : 'Account disconnected or missing access token.',
            },
          }),
      );
      return {
        synced: false,
        mode: account.providerOAuthMode,
        reason: updated.lastError,
        account: this.sanitizeAccountView(updated),
      };
    }

    if (account.tokenExpiresAt && account.tokenExpiresAt.getTime() < Date.now()) {
      const updated = await this.prisma.withTenantContext(
        orgId,
        false,
        (tx) =>
          tx.adAccount.update({
            where: { id: account.id },
            data: {
              status: 'TOKEN_EXPIRED',
              lastError: 'OAuth token expired. Please reconnect your account.',
            },
          }),
      );
      return {
        synced: false,
        reason: 'TOKEN_EXPIRED',
        account: this.sanitizeAccountView(updated),
      };
    }

    let accessToken: string;
    try {
      accessToken = decryptSecret(account.encryptedToken);
    } catch {
      throw new BadRequestException('Failed to decrypt stored credential');
    }

    if (
      account.platform === AdPlatform.META_ADS ||
      account.platform === AdPlatform.FACEBOOK_ADS ||
      account.platform === AdPlatform.INSTAGRAM_ADS
    ) {
      if (account.providerOAuthMode !== 'OAUTH') {
        const updated = await this.prisma.withTenantContext(
          orgId,
          false,
          (tx) =>
            tx.adAccount.update({
              where: { id: account.id },
              data: {
                lastError:
                  'Manual token reference recorded. Live Meta sync requires OAuth + ads_read permission.',
              },
            }),
        );
        return {
          synced: false,
          reason: 'MANUAL_MODE_NO_LIVE_SYNC',
          account: this.sanitizeAccountView(updated),
        };
      }

      const assets = await this.fetchMetaAssets(accessToken);
      const updated = await this.prisma.withTenantContext(
        orgId,
        false,
        (tx) =>
          tx.adAccount.update({
            where: { id: account.id },
            data: {
              pagesJson: assets.pages as any,
              instagramAccountsJson: assets.instagramAccounts as any,
              adAccountsJson: assets.adAccounts as any,
              scopes: assets.grantedScopes.join(','),
              permissionStatus: assets.hasAdsManagement
                ? 'APPROVED'
                : 'PENDING_APP_REVIEW',
              lastSyncedAt: new Date(),
              lastError: null,
            },
          }),
      );
      return {
        synced: true,
        pagesCount: assets.pages.length,
        instagramAccountsCount: assets.instagramAccounts.length,
        adAccountsCount: assets.adAccounts.length,
        account: this.sanitizeAccountView(updated),
      };
    }

    if (account.platform === AdPlatform.GOOGLE_ADS) {
      if (account.providerOAuthMode !== 'OAUTH') {
        return {
          synced: false,
          reason: 'MANUAL_MODE_NO_LIVE_SYNC',
          account: this.sanitizeAccountView(account),
        };
      }
      const gAssets = await this.fetchGoogleAdsCustomers(accessToken);
      const updated = await this.prisma.withTenantContext(
        orgId,
        false,
        (tx) =>
          tx.adAccount.update({
            where: { id: account.id },
            data: {
              adAccountsJson: gAssets.customers as any,
              lastSyncedAt: new Date(),
              lastError: gAssets.error || null,
              permissionStatus: gAssets.developerTokenConfigured
                ? 'APPROVED'
                : 'PENDING_DEVELOPER_TOKEN',
            },
          }),
      );
      return {
        synced: !gAssets.error,
        customersCount: gAssets.customers.length,
        reason: gAssets.error || null,
        account: this.sanitizeAccountView(updated),
      };
    }

    return { synced: false, reason: 'UNSUPPORTED_PLATFORM', account: this.sanitizeAccountView(account) };
  }

  async attemptRemotePublishDraft(
    campaign: {
      id: string;
      name: string;
      platform: AdPlatform;
      objective: string;
      dailyBudget: any;
      totalBudget: any;
    },
    account: {
      id: string;
      platform: AdPlatform;
      externalAccountId: string | null;
      encryptedToken: string | null;
      providerOAuthMode: string;
      tokenExpiresAt: Date | null;
      permissionStatus: string;
    } | null,
  ): Promise<{
    externalPublished: boolean;
    externalCampaignId: string | null;
    externalStatus: string;
    error: string | null;
  }> {
    if (!account || !account.encryptedToken) {
      return {
        externalPublished: false,
        externalCampaignId: null,
        externalStatus: 'LOCAL_EXPORT_REQUIRED',
        error:
          'No authorized ad account connected. Campaign is owner-approved locally and ready for manual export to Ads Manager.',
      };
    }

    if (account.providerOAuthMode !== 'OAUTH') {
      return {
        externalPublished: false,
        externalCampaignId: null,
        externalStatus: 'MANUAL_CREDENTIALS_CANNOT_AUTO_PUBLISH',
        error:
          'Connected account uses manual reference mode. Complete official Meta/Google OAuth & app review before remote publishing, or download the Manual Export Pack.',
      };
    }

    if (account.tokenExpiresAt && account.tokenExpiresAt.getTime() < Date.now()) {
      return {
        externalPublished: false,
        externalCampaignId: null,
        externalStatus: 'TOKEN_EXPIRED',
        error: 'Ad account OAuth token has expired. Reconnect before publishing.',
      };
    }

    let accessToken = '';
    try {
      accessToken = decryptSecret(account.encryptedToken);
    } catch {
      return {
        externalPublished: false,
        externalCampaignId: null,
        externalStatus: 'TOKEN_DECRYPT_FAILED',
        error: 'Unable to decrypt ad account credential.',
      };
    }

    if (
      (campaign.platform === AdPlatform.META_ADS ||
        campaign.platform === AdPlatform.FACEBOOK_ADS ||
        campaign.platform === AdPlatform.INSTAGRAM_ADS) &&
      account.externalAccountId
    ) {
      if (account.permissionStatus !== 'APPROVED') {
        return {
          externalPublished: false,
          externalCampaignId: null,
          externalStatus: 'PENDING_META_APP_REVIEW',
          error:
            'Meta Marketing API permission ads_management is awaiting App Review / Business Verification.',
        };
      }
      try {
        const actId = account.externalAccountId.startsWith('act_')
          ? account.externalAccountId
          : `act_${account.externalAccountId}`;
        const body = new URLSearchParams({
          name: campaign.name,
          objective: campaign.objective === 'TRAFFIC' ? 'OUTCOME_TRAFFIC' : 'OUTCOME_SALES',
          status: 'PAUSED', // Always create paused on remote first for spend safety
          special_ad_categories: '[]',
          access_token: accessToken,
        });
        const resp = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${actId}/campaigns`,
          {
            method: 'POST',
            body,
            signal: AbortSignal.timeout(10000),
          },
        );
        const data: any = await resp.json().catch(() => ({}));
        if (resp.ok && data?.id) {
          return {
            externalPublished: true,
            externalCampaignId: String(data.id),
            externalStatus: 'PAUSED_ON_META',
            error: null,
          };
        }
        return {
          externalPublished: false,
          externalCampaignId: null,
          externalStatus: 'META_API_REJECTED',
          error: data?.error?.message || `Meta API HTTP ${resp.status}`,
        };
      } catch (err) {
        return {
          externalPublished: false,
          externalCampaignId: null,
          externalStatus: 'META_API_UNREACHABLE',
          error: err instanceof Error ? err.message : 'Meta API request failed',
        };
      }
    }

    if (campaign.platform === AdPlatform.GOOGLE_ADS) {
      const devToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim();
      if (!devToken || !account.externalAccountId) {
        return {
          externalPublished: false,
          externalCampaignId: null,
          externalStatus: 'PENDING_GOOGLE_DEVELOPER_TOKEN',
          error:
            'Google Ads Developer Token or Customer ID missing. Use Search Ads Manual Export Pack until approved.',
        };
      }
      return {
        externalPublished: false,
        externalCampaignId: null,
        externalStatus: 'GOOGLE_MUTATE_REQUIRES_BUDGET_RESOURCE',
        error:
          'Google Ads customer account verified; create campaign budget & bidding strategy in Google Ads Manager via exported pack.',
      };
    }

    return {
      externalPublished: false,
      externalCampaignId: null,
      externalStatus: 'LOCAL_EXPORT_REQUIRED',
      error: 'Manual export required for selected platform/account.',
    };
  }

  async disconnectAccount(user: RequestUser, accountId: string) {
    const orgId = this.ensureOrg(user);
    const account = await this.prisma.withTenantContext(
      orgId,
      false,
      (tx) =>
        tx.adAccount.findFirst({
          where: { id: accountId, organizationId: orgId },
        }),
    );
    if (!account) throw new NotFoundException('Ad account not found');
    assertAssignedBusinessAccess(user, account.businessId);

    const updated = await this.prisma.withTenantContext(
      orgId,
      false,
      (tx) =>
        tx.adAccount.update({
          where: { id: account.id },
          data: {
            encryptedToken: null,
            encryptedRefreshToken: null,
            status: 'DISCONNECTED',
            permissionStatus: 'REVOKED',
            lastError: null,
          },
        }),
    );

    await this.audit.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'AD_ACCOUNT_DISCONNECTED',
      entityType: 'AdAccount',
      entityId: account.id,
      afterJson: { status: 'DISCONNECTED' },
    });

    this.logger.log(
      JSON.stringify({
        event: 'ad_account_disconnected',
        organizationId: orgId,
        accountId: account.id,
      }),
    );
    return this.sanitizeAccountView(updated);
  }

  sanitizeAccountView(account: any) {
    const {
      encryptedToken: _t,
      encryptedRefreshToken: _rt,
      ...safe
    } = account;
    return {
      ...safe,
      hasToken: Boolean(account.encryptedToken),
      hasRefreshToken: Boolean(account.encryptedRefreshToken),
    };
  }
}
