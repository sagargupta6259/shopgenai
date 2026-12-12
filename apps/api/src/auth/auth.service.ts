import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { GlobalRole, SubscriptionStatus, TenantRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { authenticator } from 'otplib';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { IntegrationDiagnosticsService } from '../integrations/integrations.service';
import { EmailService } from '../email/email.service';
import {
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
  buildVerificationOtpEmail,
  buildWelcomeTrialEmail,
} from '../email/email-templates';
import {
  decryptSecret,
  encryptSecret,
  generateSecureToken,
  sha256,
} from '../common/crypto.util';
import { resolveJwtSecret } from '../common/secret-redact.util';
import { notifyFounders } from '../common/founder-notify.util';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/auth.dto';

const OTP_EXPIRY_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCKOUT_MS = 15 * 60 * 1000;
const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'tempmail.com',
  '10minutemail.com',
  'yopmail.com',
  'trashmail.com',
  'throwawaymail.com',
]);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
    private readonly integrationDiagnostics: IntegrationDiagnosticsService,
    @Optional() private readonly emailService?: EmailService,
  ) {}

  private generateSixDigitOtp(): string {
    return crypto.randomInt(100000, 1000000).toString();
  }

  private hashOtp(scopeId: string, otp: string): string {
    return sha256(`${scopeId}:${otp.trim()}`);
  }

  private constantTimeEqualHex(aHex: string, bHex: string): boolean {
    const a = Buffer.from(aHex, 'utf8');
    const b = Buffer.from(bHex, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  private validatePasswordStrength(password: string): void {
    if (!password || password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters long.');
    }
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      throw new BadRequestException(
        'Password must include uppercase, lowercase, number, and special character.',
      );
    }
  }

  private getWebOrigin(): string {
    return (process.env.CORS_ORIGIN || 'http://localhost:3000').split(',')[0].trim();
  }

  private isEmailFallbackAllowed(): boolean {
    return (
      !process.env.JEST_WORKER_ID &&
      process.env.NODE_ENV !== 'test' &&
      process.env.STRICT_EMAIL_VERIFICATION !== 'true'
    );
  }

  private async dispatchEmailSafe(input: {
    to: string;
    subject: string;
    html: string;
    text: string;
    template: string;
    organizationId?: string | null;
    userId?: string | null;
  }) {
    if (this.emailService) {
      return this.emailService.sendEmail(input);
    }
    const res = await this.integrationDiagnostics.sendTransactionalEmailIfReady(input);
    return {
      sent: Boolean(res?.sent),
      provider: res?.provider || 'unconfigured',
      status: res?.sent ? 'SENT' : 'CONFIG_PENDING',
    };
  }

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
    const emailDomain = email.split('@')[1] || '';
    if (DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
      throw new BadRequestException(
        'Disposable email addresses are not permitted for business registration.',
      );
    }
    if (dto.confirmPassword !== undefined && dto.confirmPassword !== dto.password) {
      throw new BadRequestException('Password and confirmation password do not match.');
    }
    this.validatePasswordStrength(dto.password);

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

    const userId = crypto.randomUUID();
    const rawToken = generateSecureToken(32);
    const tokenHash = sha256(rawToken);
    const rawOtp = this.generateSixDigitOtp();
    const otpHash = this.hashOtp(userId, rawOtp);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const otpExpiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: userId,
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
          otpHash,
          otpExpiresAt,
          attempts: 0,
          maxAttempts: MAX_OTP_ATTEMPTS,
          lastSentAt: now,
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

    const verifyUrl = `${this.getWebOrigin()}/verify-email?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(user.email)}`;
    const tpl = buildVerificationOtpEmail({
      fullName: user.fullName,
      otp: rawOtp,
      verifyUrl,
      expiresMinutes: 5,
    });
    const emailDelivery = await this.dispatchEmailSafe({
      to: user.email,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      template: 'EMAIL_VERIFICATION_OTP',
      userId: user.id,
    });

    const providerConfigured = emailDelivery.status !== 'CONFIG_PENDING';
    if (!emailDelivery.sent && !emailDelivery.suppressed && this.isEmailFallbackAllowed()) {
      await this.verifyEmail({
        token: rawToken,
        businessName: dto.businessName,
      });
      return {
        message:
          'Account created and your 10-day free trial has been activated! You can sign in immediately.',
        userId: user.id,
        email: user.email,
        emailSent: false,
        autoVerified: true,
        emailProviderConfigured: providerConfigured,
        otpExpiresInSeconds: 300,
        resendCooldownSeconds: 60,
      };
    }

    return {
      message: emailDelivery.sent
        ? 'Registration successful. A 6-digit verification OTP has been sent to your email (expires in 5 minutes).'
        : 'Registration successful. Verify your email with the 6-digit OTP to activate your 10-day free trial.',
      userId: user.id,
      email: user.email,
      emailSent: Boolean(emailDelivery.sent),
      autoVerified: false,
      emailProviderConfigured: providerConfigured,
      otpExpiresInSeconds: 300,
      resendCooldownSeconds: 60,
    };
  }

  async resendVerificationOtp(rawEmail: string) {
    const email = (rawEmail || '').trim().toLowerCase();
    const genericRes = {
      message: 'If your account is pending verification, a new 6-digit OTP has been sent.',
      resendCooldownSeconds: 60,
    };

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt || user.emailVerified) {
      return genericRes;
    }

    const latest = await this.prisma.emailVerification.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    if (latest?.lastSentAt) {
      const elapsed = now.getTime() - latest.lastSentAt.getTime();
      if (elapsed < RESEND_COOLDOWN_MS) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000),
        );
        throw new HttpException(
          {
            message: `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
            retryAfterSeconds,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const rawToken = generateSecureToken(32);
    const rawOtp = this.generateSixDigitOtp();

    await this.prisma.$transaction(async (tx) => {
      await tx.emailVerification.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
      await tx.emailVerification.create({
        data: {
          userId: user.id,
          tokenHash: sha256(rawToken),
          otpHash: this.hashOtp(user.id, rawOtp),
          otpExpiresAt: new Date(now.getTime() + OTP_EXPIRY_MS),
          attempts: 0,
          maxAttempts: MAX_OTP_ATTEMPTS,
          lastSentAt: now,
          businessName: latest?.businessName || null,
          expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        },
      });
    });

    const verifyUrl = `${this.getWebOrigin()}/verify-email?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(user.email)}`;
    const tpl = buildVerificationOtpEmail({
      fullName: user.fullName,
      otp: rawOtp,
      verifyUrl,
      expiresMinutes: 5,
    });
    const emailDelivery = await this.dispatchEmailSafe({
      to: user.email,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      template: 'EMAIL_VERIFICATION_OTP_RESEND',
      userId: user.id,
    });

    await this.auditService.log({
      actorId: user.id,
      actorRole: GlobalRole.USER,
      action: 'EMAIL_OTP_RESENT',
      entityType: 'User',
      entityId: user.id,
      afterJson: { emailSent: Boolean(emailDelivery.sent) },
    });

    if (
      !emailDelivery.sent &&
      !emailDelivery.suppressed &&
      user.globalRole === GlobalRole.USER &&
      user.status !== UserStatus.SUSPENDED &&
      this.isEmailFallbackAllowed()
    ) {
      const sentOtpCount = await this.prisma.emailDeliveryLog.count({
        where: {
          userId: user.id,
          status: { in: ['SENT', 'DELIVERED'] },
        },
      });
      if (sentOtpCount === 0) {
        await this.verifyEmail({
          token: rawToken,
          businessName: latest?.businessName || undefined,
        });
        return {
          message:
            'Email delivery is temporarily unavailable, so your account and 10-day free trial have been activated automatically. You can sign in now.',
          emailSent: false,
          autoVerified: true,
          resendCooldownSeconds: 60,
          otpExpiresInSeconds: 300,
        };
      }
    }

    return {
      ...genericRes,
      emailSent: Boolean(emailDelivery.sent),
      autoVerified: false,
      otpExpiresInSeconds: 300,
    };
  }

  async verifyEmail(input: string | VerifyEmailDto, businessNameArg?: string) {
    const dto: VerifyEmailDto =
      typeof input === 'string'
        ? { token: input, businessName: businessNameArg }
        : input;
    const now = new Date();
    let record: any = null;

    if (dto.token?.trim()) {
      const tokenHash = sha256(dto.token.trim());
      record = await this.prisma.emailVerification.findUnique({
        where: { tokenHash },
        include: { user: { include: { memberships: true } } },
      });
      if (!record || record.usedAt || record.expiresAt < now) {
        throw new BadRequestException('Invalid or expired verification token');
      }
    } else if (dto.email?.trim() && dto.otp?.trim()) {
      const email = dto.email.trim().toLowerCase();
      const otpClean = dto.otp.trim();
      if (!/^\d{6}$/.test(otpClean)) {
        throw new BadRequestException('Please enter a valid 6-digit OTP code');
      }

      const targetUser = await this.prisma.user.findUnique({
        where: { email },
        include: { memberships: true },
      });
      if (!targetUser || targetUser.deletedAt) {
        throw new BadRequestException('Invalid verification code or email');
      }
      if (targetUser.emailVerified) {
        return {
          message: 'Email is already verified. Please log in.',
          email: targetUser.email,
          alreadyVerified: true,
        };
      }

      const latest = await this.prisma.emailVerification.findFirst({
        where: { userId: targetUser.id, usedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      if (!latest || !latest.otpHash || !latest.otpExpiresAt) {
        throw new BadRequestException('No active OTP found. Please request a new OTP.');
      }
      if (latest.lockedUntil && latest.lockedUntil > now) {
        throw new HttpException(
          'Verification temporarily locked due to too many failed attempts. Please request a new OTP later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (latest.attempts >= latest.maxAttempts) {
        await this.prisma.emailVerification.update({
          where: { id: latest.id },
          data: { lockedUntil: new Date(now.getTime() + OTP_LOCKOUT_MS) },
        });
        throw new HttpException(
          'Maximum OTP verification attempts reached. Request a new OTP.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (latest.otpExpiresAt < now) {
        throw new BadRequestException(
          'OTP expired after 5 minutes. Please click Resend OTP.',
        );
      }

      const submittedHash = this.hashOtp(targetUser.id, otpClean);
      if (!this.constantTimeEqualHex(submittedHash, latest.otpHash)) {
        const nextAttempts = latest.attempts + 1;
        await this.prisma.emailVerification.update({
          where: { id: latest.id },
          data: {
            attempts: nextAttempts,
            ...(nextAttempts >= latest.maxAttempts
              ? { lockedUntil: new Date(now.getTime() + OTP_LOCKOUT_MS) }
              : {}),
          },
        });
        const remaining = Math.max(0, latest.maxAttempts - nextAttempts);
        if (remaining === 0) {
          throw new HttpException(
            'Maximum OTP verification attempts exceeded. Verification locked.',
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
        throw new BadRequestException(
          `Incorrect OTP code. ${remaining} attempt(s) remaining.`,
        );
      }

      record = { ...latest, user: targetUser };
    } else {
      throw new BadRequestException('Provide either verification token or email + 6-digit OTP');
    }

    const plan = await this.ensureAllAccessPlan();
    const digitsPhone = (record.user.phone || '').replace(/\D/g, '');
    const tail10 = digitsPhone.length >= 10 ? digitsPhone.slice(-10) : '';
    const priorTrialPhoneHolder = tail10
      ? await this.prisma.user.findFirst({
          where: {
            id: { not: record.user.id },
            deletedAt: null,
            trialUsed: true,
            phone: { endsWith: tail10 },
          },
          select: { id: true },
        })
      : null;

    const initialTrialStatus = priorTrialPhoneHolder
      ? SubscriptionStatus.TRIAL_EXPIRED
      : SubscriptionStatus.TRIAL_ACTIVE;
    const trialEndsAt = priorTrialPhoneHolder
      ? now
      : new Date(now.getTime() + plan.trialDays * 24 * 60 * 60 * 1000);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.emailVerification.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      const user = record.user;
      let orgId = user.memberships[0]?.organizationId ?? null;
      const resolvedBizName =
        dto.businessName?.trim() || record.businessName?.trim();

      if (!user.trialUsed && !orgId) {
        const orgName = resolvedBizName || `${user.fullName}'s Organization`;
        const org = await tx.organization.create({
          data: {
            name: orgName,
            planId: plan.id,
            status: 'ACTIVE',
            hasUsedTrial: true,
            trialStartsAt: now,
            trialEndsAt,
            subscriptionStatus: initialTrialStatus,
          },
        });
        orgId = org.id;

        await tx.$executeRaw`SELECT set_config('app.is_founder', 'false', true)`;
        await tx.$executeRaw`SELECT set_config('app.org_id', ${org.id}, true)`;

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
            status: initialTrialStatus,
            trialStartDate: now,
            trialEndDate: trialEndsAt,
            notes: priorTrialPhoneHolder
              ? 'Trial eligibility already consumed on matching phone number; ₹299/month subscription required.'
              : 'Automatic 10-day free trial activated on verified registration.',
          },
        });

        await tx.notification.create({
          data: {
            organizationId: org.id,
            userId: user.id,
            type: priorTrialPhoneHolder ? 'TRIAL_ALREADY_CLAIMED' : 'TRIAL_ACTIVATED',
            title: priorTrialPhoneHolder
              ? 'Free Trial Already Claimed for Mobile Number'
              : '10-Day Free Trial Activated',
            message: priorTrialPhoneHolder
              ? 'A 10-day trial was already activated using this mobile number. Subscribe to ShopGen AI All Access (₹299/month) to unlock workspace features.'
              : `Welcome to ShopGen AI! Your 10-day All Access free trial is active until ${trialEndsAt.toDateString()}.`,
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

      return { updatedUser, orgId, resolvedBizName };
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

    const welcomeTpl = buildWelcomeTrialEmail({
      fullName: result.updatedUser.fullName,
      businessName: result.resolvedBizName || `${result.updatedUser.fullName}'s Business`,
      trialEndsAt,
      dashboardUrl: `${this.getWebOrigin()}/dashboard`,
    });
    await this.dispatchEmailSafe({
      to: result.updatedUser.email,
      subject: welcomeTpl.subject,
      html: welcomeTpl.html,
      text: welcomeTpl.text,
      template: 'WELCOME_TRIAL_ACTIVATED',
      organizationId: result.orgId,
      userId: result.updatedUser.id,
    }).catch(() => undefined);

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
    user: { id: string; email: string; globalRole: GlobalRole; passwordChangedAt?: Date | null },
    ipAddress?: string,
    userAgent?: string,
  ) {
    const accessToken = await this.jwtService.signAsync(
      {
        sub: user.id,
        email: user.email,
        globalRole: user.globalRole,
        pwdTs: user.passwordChangedAt ? user.passwordChangedAt.getTime() : 0,
      },
      { secret: resolveJwtSecret(), expiresIn: '15m' },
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
      if (this.isEmailFallbackAllowed()) {
        const sentOtpCount = await this.prisma.emailDeliveryLog.count({
          where: {
            userId: user.id,
            status: { in: ['SENT', 'DELIVERED'] },
          },
        });
        if (sentOtpCount === 0) {
          const tempToken = generateSecureToken(32);
          const latestEv = await this.prisma.emailVerification.findFirst({
            where: { userId: user.id },
            orderBy: { createdAt: 'desc' },
          });
          await this.prisma.emailVerification.create({
            data: {
              userId: user.id,
              tokenHash: sha256(tempToken),
              businessName: latestEv?.businessName || null,
              expiresAt: new Date(Date.now() + 5 * 60 * 1000),
            },
          });
          await this.verifyEmail({
            token: tempToken,
            businessName: latestEv?.businessName || undefined,
          });
        } else {
          throw new ForbiddenException('Please verify your email before logging in');
        }
      } else {
        throw new ForbiddenException('Please verify your email before logging in');
      }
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
    const genericResponse = {
      message: 'If an account exists for that email, password reset instructions have been issued.',
    };

    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      return genericResponse;
    }

    const now = new Date();
    const rawToken = generateSecureToken(32);
    const rawOtp = this.generateSixDigitOtp();

    await this.prisma.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: sha256(rawToken),
        otpHash: this.hashOtp(user.id, rawOtp),
        otpExpiresAt: new Date(now.getTime() + 10 * 60 * 1000),
        attempts: 0,
        maxAttempts: MAX_OTP_ATTEMPTS,
        lastSentAt: now,
        expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      },
    });

    const resetUrl = `${this.getWebOrigin()}/reset-password?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(user.email)}`;
    const tpl = buildPasswordResetEmail({
      fullName: user.fullName,
      otp: rawOtp,
      resetUrl,
      otpExpiresMinutes: 10,
      linkExpiresMinutes: 60,
    });
    try {
      await this.dispatchEmailSafe({
        to: user.email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        template: 'PASSWORD_RESET',
        userId: user.id,
      });
    } catch {
      // Never leak account existence or transport state in forgot-password responses
    }

    return genericResponse;
  }

  async resetPassword(dto: ResetPasswordDto) {
    if (dto.confirmPassword !== undefined && dto.confirmPassword !== dto.newPassword) {
      throw new BadRequestException('New password and confirm password do not match.');
    }
    this.validatePasswordStrength(dto.newPassword);

    const now = new Date();
    let reset: any = null;

    if (dto.token?.trim()) {
      const tokenHash = sha256(dto.token.trim());
      reset = await this.prisma.passwordReset.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
      if (!reset || reset.usedAt || reset.expiresAt < now) {
        throw new BadRequestException('Invalid or expired password reset token');
      }
    } else if (dto.email?.trim() && dto.otp?.trim()) {
      const email = dto.email.trim().toLowerCase();
      const otpClean = dto.otp.trim();
      if (!/^\d{6}$/.test(otpClean)) {
        throw new BadRequestException('Please enter a valid 6-digit recovery OTP');
      }
      const user = await this.prisma.user.findUnique({ where: { email } });
      if (!user || user.deletedAt) {
        throw new BadRequestException('Invalid or expired password reset code');
      }
      const latest = await this.prisma.passwordReset.findFirst({
        where: { userId: user.id, usedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      if (!latest || !latest.otpHash || !latest.otpExpiresAt || latest.otpExpiresAt < now) {
        throw new BadRequestException('Invalid or expired password reset code');
      }
      if (latest.attempts >= latest.maxAttempts) {
        throw new HttpException(
          'Too many failed reset OTP attempts. Request a new password reset.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const submittedHash = this.hashOtp(user.id, otpClean);
      if (!this.constantTimeEqualHex(submittedHash, latest.otpHash)) {
        await this.prisma.passwordReset.update({
          where: { id: latest.id },
          data: { attempts: latest.attempts + 1 },
        });
        throw new BadRequestException('Incorrect password reset OTP code');
      }
      reset = { ...latest, user };
    } else {
      throw new BadRequestException('Provide either a reset token or email + 6-digit OTP');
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
        data: { passwordHash, passwordChangedAt: now },
      });
      await tx.passwordReset.updateMany({
        where: { userId: reset.userId, usedAt: null },
        data: { usedAt: now },
      });
      await tx.refreshToken.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    await this.auditService.log({
      actorId: reset.userId,
      actorRole: reset.user.globalRole,
      action: 'PASSWORD_RESET',
      entityType: 'User',
      entityId: reset.userId,
    });

    const changedTpl = buildPasswordChangedEmail({
      fullName: reset.user.fullName,
      changedAtIso: now.toISOString(),
      loginUrl: `${this.getWebOrigin()}/login`,
    });
    await this.dispatchEmailSafe({
      to: reset.user.email,
      subject: changedTpl.subject,
      html: changedTpl.html,
      text: changedTpl.text,
      template: 'PASSWORD_CHANGED_CONFIRMATION',
      userId: reset.userId,
    }).catch(() => undefined);

    return { message: 'Password updated successfully. All previous sessions have been logged out.' };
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
              },
            },
          },
        },
      },
    });

    if (!user) throw new UnauthorizedException();

    const primaryMembership = user.memberships[0] || null;
    const org = primaryMembership?.organization || null;

    let subscriptions: any[] = [];
    let businesses: any[] = [];
    if (org) {
      const scopedData = await this.prisma.withTenantContext(
        org.id,
        user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN,
        async (tx) => {
          const [subs, bizList] = await Promise.all([
            tx.subscription.findMany({
              where: { organizationId: org.id },
              orderBy: { createdAt: 'desc' },
              take: 1,
            }),
            tx.business.findMany({
              where: { organizationId: org.id, deletedAt: null },
              orderBy: { createdAt: 'asc' },
              include: {
                stores: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
              },
            }),
          ]);
          return { subs, bizList };
        },
      );
      subscriptions = scopedData.subs;
      businesses = scopedData.bizList;
    }

    const sub = subscriptions[0] || null;

    let trialDaysRemaining: number | null = null;
    if (sub?.status === SubscriptionStatus.TRIAL_ACTIVE && sub.trialEndDate) {
      const ms = sub.trialEndDate.getTime() - Date.now();
      trialDaysRemaining = Math.max(0, Math.ceil(ms / (1000 * 60 * 60 * 24)));
    }

    return {
      ...user,
      memberships: user.memberships.map((m) => ({
        ...m,
        organization: {
          ...m.organization,
          subscriptions: m.organizationId === org?.id ? subscriptions : [],
          businesses: m.organizationId === org?.id ? businesses : [],
        },
      })),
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
            businesses,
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
