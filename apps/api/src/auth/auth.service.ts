import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { GlobalRole, SubscriptionStatus, TenantRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { authenticator } from 'otplib';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { IntegrationDiagnosticsService } from '../integrations/integrations.service';
import {
  decryptSecret,
  encryptSecret,
  generateSecureToken,
  sha256,
} from '../common/crypto.util';
import { notifyFounders } from '../common/founder-notify.util';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
    private readonly integrationDiagnostics: IntegrationDiagnosticsService,
  ) {}

  private async ensureAllAccessPlan() {
    return this.prisma.plan.upsert({
      where: { code: 'ALL_ACCESS' },
      update: { priceInr: 299.0 },
      create: {
        code: 'ALL_ACCESS',
        name: 'ShopGen AI All Access',
        description: 'Everything your business needs, in one simple plan.',
        priceInr: 299.0,
        currency: 'INR',
        trialDays: 10,
        isActive: true,
        featuresJson: [
          'All business management features',
          'Multi-store management',
          'Sales and billing',
          'Inventory management',
          'Smart Profit Tracker',
          'AI Payment Recovery',
          'AI Advertising Manager',
          'AI Business Advisor',
          'Reports and analytics',
          'Customer management',
        ],
      },
    });
  }

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          fullName: dto.fullName.trim(),
          phone: dto.phone?.trim() || null,
          passwordHash,
          globalRole: GlobalRole.USER,
          status: UserStatus.PENDING_VERIFICATION,
          emailVerified: false,
          preferredLang: dto.preferredLang === 'hi' ? 'hi' : 'en',
        },
      });

      await tx.emailVerification.create({
        data: {
          userId: created.id,
          tokenHash,
          businessName: dto.businessName?.trim() || null,
          expiresAt,
        },
      });

      return created;
    });

    await this.auditService.log({
      actorId: user.id,
      actorRole: GlobalRole.USER,
      action: 'USER_REGISTERED',
      entityType: 'User',
      entityId: user.id,
      afterJson: { email: user.email, businessName: dto.businessName || null },
    });

    const isEmailConfigured = Boolean(process.env.EMAIL_PROVIDER_KEY);
    if (isEmailConfigured) {
      const origin = (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',')[0].trim();
      const verifyUrl = `${origin}/verify-email?token=${encodeURIComponent(rawToken)}`;
      await this.integrationDiagnostics.sendTransactionalEmailIfReady({
        to: user.email,
        subject: 'Verify your ShopGen AI account & start your 10-day free trial',
        html: `<p>Welcome to ShopGen AI, ${user.fullName}.</p><p>Click <a href="${verifyUrl}">Verify Email</a> or use token: <code>${rawToken}</code></p>`,
        text: `Welcome to ShopGen AI. Verify your email at ${verifyUrl} or use token: ${rawToken}`,
      });
    }
    return {
      message: isEmailConfigured
        ? 'Registration successful. Please check your email to verify your account and start your 10-day free trial.'
        : 'Registration successful. Email provider is not configured — use the local verification token below to verify your email and activate your 10-day free trial.',
      userId: user.id,
      email: user.email,
      emailProviderConfigured: isEmailConfigured,
      ...(isEmailConfigured ? {} : { verificationToken: rawToken }),
    };
  }

  async verifyEmail(token: string, businessName?: string) {
    const tokenHash = sha256(token.trim());
    const record = await this.prisma.emailVerification.findUnique({
      where: { tokenHash },
      include: { user: { include: { memberships: true } } },
    });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new BadRequestException('Invalid or expired verification token');
    }

    const plan = await this.ensureAllAccessPlan();
    const now = new Date();
    const trialEndsAt = new Date(now.getTime() + plan.trialDays * 24 * 60 * 60 * 1000);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.emailVerification.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      const user = record.user;
      let orgId = user.memberships[0]?.organizationId ?? null;

      // Prevent repeated free trials using the same verified account
      if (!user.trialUsed && !orgId) {
        const resolvedBizName = businessName?.trim() || record.businessName?.trim();
        const orgName = resolvedBizName || `${user.fullName}'s Organization`;
        const org = await tx.organization.create({
          data: {
            name: orgName,
            planId: plan.id,
            status: 'ACTIVE',
            hasUsedTrial: true,
            trialStartsAt: now,
            trialEndsAt,
            subscriptionStatus: SubscriptionStatus.TRIAL_ACTIVE,
          },
        });
        orgId = org.id;

        const biz = await tx.business.create({
          data: {
            organizationId: org.id,
            name: resolvedBizName || `${user.fullName}'s Business`,
            currency: 'INR',
            defaultLang: user.preferredLang || 'en',
          },
        });

        await tx.store.create({
          data: {
            organizationId: org.id,
            businessId: biz.id,
            name: 'Main Store',
            code: 'MAIN-01',
            city: 'India',
          },
        });

        await tx.membership.create({
          data: {
            userId: user.id,
            organizationId: org.id,
            role: TenantRole.BUSINESS_OWNER,
            businessId: biz.id,
          },
        });

        await tx.subscription.create({
          data: {
            organizationId: org.id,
            planId: plan.id,
            status: SubscriptionStatus.TRIAL_ACTIVE,
            trialStartDate: now,
            trialEndDate: trialEndsAt,
          },
        });

        await tx.notification.create({
          data: {
            organizationId: org.id,
            userId: user.id,
            type: 'TRIAL_ACTIVATED',
            title: '10-Day Free Trial Activated',
            message: `Welcome to ShopGen AI! Your 10-day All Access free trial is active until ${trialEndsAt.toDateString()}.`,
            actionUrl: '/dashboard/subscription',
          },
        });
      }

      const updatedUser = await tx.user.update({
        where: { id: user.id },
        data: {
          emailVerified: true,
          emailVerifiedAt: now,
          status: UserStatus.ACTIVE,
          trialUsed: true,
        },
      });

      return { updatedUser, orgId };
    });

    await this.auditService.log({
      organizationId: result.orgId,
      actorId: result.updatedUser.id,
      actorRole: TenantRole.BUSINESS_OWNER,
      action: 'EMAIL_VERIFIED_AND_TRIAL_STARTED',
      entityType: 'User',
      entityId: result.updatedUser.id,
      afterJson: { trialEndsAt },
    });

    await notifyFounders(this.prisma, {
      type: 'FOUNDER_NEW_REGISTRATION',
      title: 'New Verified Customer',
      message: `${result.updatedUser.fullName} (${result.updatedUser.email}) verified email and started a 10-day free trial.`,
      actionUrl: '/founder/users',
    });

    return {
      message: 'Email verified and 10-day free trial activated successfully.',
      email: result.updatedUser.email,
      trialEndsAt,
    };
  }

  private async issueSessionTokens(
    user: { id: string; email: string; globalRole: GlobalRole },
    ipAddress?: string,
    userAgent?: string,
  ) {
    const accessToken = await this.jwtService.signAsync(
      { sub: user.id, email: user.email, globalRole: user.globalRole },
      { secret: process.env.JWT_SECRET, expiresIn: '15m' },
    );

    const rawRefresh = generateSecureToken(40);
    const refreshHash = sha256(rawRefresh);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: refreshHash,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
        expiresAt,
      },
    });

    return { accessToken, refreshToken: rawRefresh };
  }

  async login(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || user.deletedAt) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
      throw new ForbiddenException('Founder accounts must sign in via /founder/login');
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (!user.emailVerified) {
      throw new ForbiddenException('Please verify your email before logging in');
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException('Account suspended. Contact ShopGen AI support.');
    }

    if (user.twoFactorEnabled && user.twoFactorSecret) {
      if (!dto.totpCode) {
        throw new UnauthorizedException('2FA verification code is required');
      }
      const secret = decryptSecret(user.twoFactorSecret);
      const isValidTotp = authenticator.verify({ token: dto.totpCode, secret });
      if (!isValidTotp) {
        throw new UnauthorizedException('Invalid 2FA verification code');
      }
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const tokens = await this.issueSessionTokens(user, ipAddress, userAgent);
    const profile = await this.getMe(user.id);

    return { ...tokens, user: profile };
  }

  async getFounderStatus() {
    const count = await this.prisma.user.count({
      where: { globalRole: GlobalRole.FOUNDER_SUPER_ADMIN, deletedAt: null },
    });
    return { initialized: count > 0 };
  }

  async founderLogin(dto: LoginDto, ipAddress?: string, userAgent?: string) {
    const founderCount = await this.prisma.user.count({
      where: { globalRole: GlobalRole.FOUNDER_SUPER_ADMIN, deletedAt: null },
    });
    if (founderCount === 0) {
      throw new BadRequestException(
        'No Founder Super Admin account has been bootstrapped yet. Run: FOUNDER_EMAIL="your@email.com" FOUNDER_PASSWORD="YourPassword123!" npm run bootstrap:founder',
      );
    }

    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user || user.deletedAt || user.globalRole !== GlobalRole.FOUNDER_SUPER_ADMIN) {
      await this.auditService.log({
        actorRole: 'ANONYMOUS',
        action: 'SECURITY_FAILED_FOUNDER_LOGIN',
        entityType: 'User',
        afterJson: { attemptedEmail: email, reason: 'NON_FOUNDER_OR_NOT_FOUND' },
        ipAddress,
      });
      await notifyFounders(this.prisma, {
        type: 'FOUNDER_SECURITY_ALERT',
        title: 'Unauthorized /founder/login Attempt',
        message: `Blocked founder login attempt for ${email} from IP ${ipAddress || 'unknown'}.`,
        actionUrl: '/founder/settings',
      });
      throw new UnauthorizedException('Invalid Founder credentials');
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      await this.auditService.log({
        actorId: user.id,
        actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
        action: 'SECURITY_FAILED_FOUNDER_LOGIN',
        entityType: 'User',
        entityId: user.id,
        afterJson: { reason: 'BAD_PASSWORD' },
        ipAddress,
      });
      throw new UnauthorizedException('Invalid Founder credentials');
    }

    if (user.twoFactorEnabled && user.twoFactorSecret) {
      if (!dto.totpCode) {
        throw new UnauthorizedException('Founder 2FA code required');
      }
      const secret = decryptSecret(user.twoFactorSecret);
      const isValidTotp = authenticator.verify({ token: dto.totpCode, secret });
      if (!isValidTotp) {
        throw new UnauthorizedException('Invalid Founder 2FA code');
      }
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await this.auditService.log({
      actorId: user.id,
      actorRole: GlobalRole.FOUNDER_SUPER_ADMIN,
      action: 'FOUNDER_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
    });

    const tokens = await this.issueSessionTokens(user, ipAddress, userAgent);
    const profile = await this.getMe(user.id);
    return { ...tokens, user: profile };
  }

  async refresh(rawRefreshToken: string, ipAddress?: string, userAgent?: string) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Missing refresh token');
    }
    const tokenHash = sha256(rawRefreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!existing || existing.revokedAt || existing.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token invalid or expired');
    }

    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    return this.issueSessionTokens(existing.user, ipAddress, userAgent);
  }

  async logout(rawRefreshToken?: string) {
    if (rawRefreshToken) {
      const tokenHash = sha256(rawRefreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { message: 'Logged out successfully' };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      return {
        message: 'If an account exists for that email, password reset instructions have been issued.',
      };
    }

    const rawToken = generateSecureToken(32);
    await this.prisma.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: sha256(rawToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const isEmailConfigured = Boolean(process.env.EMAIL_PROVIDER_KEY);
    if (isEmailConfigured) {
      const origin = (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',')[0].trim();
      const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;
      await this.integrationDiagnostics.sendTransactionalEmailIfReady({
        to: user.email,
        subject: 'Reset your ShopGen AI password',
        html: `<p>Use <a href="${resetUrl}">Reset Password</a> or token: <code>${rawToken}</code> (valid for 1 hour).</p>`,
        text: `Reset your ShopGen AI password at ${resetUrl} or use token: ${rawToken}`,
      });
    }
    return {
      message: 'If an account exists for that email, password reset instructions have been issued.',
      ...(isEmailConfigured ? {} : { resetToken: rawToken }),
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = sha256(dto.token.trim());
    const reset = await this.prisma.passwordReset.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: reset.userId },
        data: { passwordHash },
      });
      await tx.passwordReset.update({
        where: { id: reset.id },
        data: { usedAt: new Date() },
      });
      await tx.refreshToken.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    await this.auditService.log({
      actorId: reset.userId,
      actorRole: reset.user.globalRole,
      action: 'PASSWORD_RESET',
      entityType: 'User',
      entityId: reset.userId,
    });

    return { message: 'Password updated successfully. Please log in with your new password.' };
  }

  async setupTwoFactor(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.keyuri(user.email, 'ShopGen AI', secret);

    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorSecret: encryptSecret(secret) },
    });

    return { secret, otpauthUrl };
  }

  async enableTwoFactor(userId: string, code: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.twoFactorSecret) {
      throw new BadRequestException('2FA setup has not been initiated');
    }
    const secret = decryptSecret(user.twoFactorSecret);
    const valid = authenticator.verify({ token: code, secret });
    if (!valid) {
      throw new BadRequestException('Invalid verification code');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { twoFactorEnabled: true },
    });
    return { message: 'Two-factor authentication enabled successfully' };
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        globalRole: true,
        status: true,
        emailVerified: true,
        preferredLang: true,
        twoFactorEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        memberships: {
          where: { status: 'ACTIVE' },
          include: {
            organization: {
              include: {
                plan: true,
                subscriptions: {
                  orderBy: { createdAt: 'desc' },
                  take: 1,
                },
                businesses: {
                  where: { deletedAt: null },
                  include: {
                    stores: { where: { deletedAt: null } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user) throw new UnauthorizedException();

    const primaryMembership = user.memberships[0] || null;
    const org = primaryMembership?.organization || null;
    const sub = org?.subscriptions[0] || null;

    let trialDaysRemaining: number | null = null;
    if (sub?.status === SubscriptionStatus.TRIAL_ACTIVE && sub.trialEndDate) {
      const ms = sub.trialEndDate.getTime() - Date.now();
      trialDaysRemaining = Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
    }

    return {
      ...user,
      activeOrganization: org
        ? {
            id: org.id,
            name: org.name,
            subscriptionStatus: sub?.status ?? org.subscriptionStatus,
            trialStartDate: sub?.trialStartDate ?? org.trialStartsAt,
            trialEndDate: sub?.trialEndDate ?? org.trialEndsAt,
            trialDaysRemaining,
            currentPeriodStart: sub?.currentPeriodStart ?? null,
            currentPeriodEnd: sub?.currentPeriodEnd ?? null,
            businesses: org.businesses,
          }
        : null,
    };
  }

  async exportPersonalData(userId: string) {
    const profile = await this.getMe(userId);
    await this.auditService.log({
      organizationId: profile.activeOrganization?.id ?? null,
      actorId: userId,
      actorRole: profile.globalRole,
      action: 'DPDP_DATA_EXPORT',
      entityType: 'User',
      entityId: userId,
    });
    return {
      exportedAt: new Date().toISOString(),
      compliance: 'DPDP Act (India) / GDPR Data Portability',
      profile,
    };
  }

  async requestAccountDeletion(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException();
    if (user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
      throw new ForbiddenException('Founder Super Admin account cannot be self-deleted');
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: { status: UserStatus.SUSPENDED, deletedAt: new Date() },
    });
    await this.auditService.log({
      actorId: userId,
      actorRole: GlobalRole.USER,
      action: 'ACCOUNT_SOFT_DELETED',
      entityType: 'User',
      entityId: userId,
    });
    return { message: 'Your account has been scheduled for deletion and deactivated.' };
  }
}
