import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { GlobalRole, SubscriptionStatus, TenantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { notifyFounders } from '../common/founder-notify.util';
import { resolveJwtSecret } from '../common/secret-redact.util';
import {
  FOUNDER_ONLY_KEY,
  REQUIRE_SUBSCRIPTION_KEY,
  RequestUser,
  ROLES_KEY,
} from './auth.types';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const cookieToken = req.cookies?.shopgen_access_token;
    const authHeader: string | undefined = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const token = bearerToken || cookieToken;

    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    let payload: { sub: string; email: string; globalRole: GlobalRole; iat?: number; pwdTs?: number };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: resolveJwtSecret(),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired session token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        memberships: {
          where: { status: 'ACTIVE' },
          include: {
            organization: true,
          },
        },
      },
    });

    if (!user || user.deletedAt) {
      throw new UnauthorizedException('Account not found');
    }

    if (user.passwordChangedAt) {
      const changedMs = user.passwordChangedAt.getTime();
      if (typeof payload.pwdTs === 'number') {
        if (payload.pwdTs < changedMs) {
          throw new UnauthorizedException('Session invalidated due to password change. Please log in again.');
        }
      } else if (payload.iat && payload.iat * 1000 + 1000 < changedMs) {
        throw new UnauthorizedException('Session invalidated due to password change. Please log in again.');
      }
    }

    if (user.status === 'SUSPENDED') {
      throw new ForbiddenException('Account suspended. Contact support.');
    }

    const requestedOrgId = req.headers['x-organization-id'] as string | undefined;
    const membership =
      (requestedOrgId
        ? user.memberships.find((m) => m.organizationId === requestedOrgId)
        : user.memberships[0]) || null;

    let subscriptionStatus: SubscriptionStatus | null = null;
    let trialDaysRemaining: number | null = null;

    if (user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
      subscriptionStatus = SubscriptionStatus.ACTIVE;
    } else if (membership?.organization) {
      const org = membership.organization;
      let trialJustExpired = false;

      const resolved = await this.prisma.withTenantContext(org.id, false, async (tx) => {
        const latestSub = await tx.subscription.findFirst({
          where: { organizationId: org.id },
          orderBy: { createdAt: 'desc' },
        });
        let status = latestSub?.status ?? org.subscriptionStatus;
        let daysLeft: number | null = null;

        const trialEnd = latestSub?.trialEndDate ?? org.trialEndsAt;
        if (status === SubscriptionStatus.TRIAL_ACTIVE && trialEnd) {
          const msLeft = trialEnd.getTime() - Date.now();
          if (msLeft <= 0) {
            status = SubscriptionStatus.TRIAL_EXPIRED;
            daysLeft = 0;
            await tx.organization.update({
              where: { id: org.id },
              data: { subscriptionStatus: SubscriptionStatus.TRIAL_EXPIRED },
            });
            if (latestSub) {
              await tx.subscription.update({
                where: { id: latestSub.id },
                data: { status: SubscriptionStatus.TRIAL_EXPIRED },
              });
            }
            const existingExpiryNotif = await tx.notification.findFirst({
              where: { organizationId: org.id, type: 'TRIAL_EXPIRED' },
            });
            if (!existingExpiryNotif) {
              await tx.notification.create({
                data: {
                  organizationId: org.id,
                  userId: user.id,
                  type: 'TRIAL_EXPIRED',
                  title: '10-Day Free Trial Expired',
                  message:
                    'Your 10-day ShopGen AI All Access trial has expired. Subscribe for ₹299/month to restore access.',
                  actionUrl: '/dashboard/subscription',
                },
              });
              trialJustExpired = true;
            }
          } else {
            daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
          }
        } else if (
          status === SubscriptionStatus.ACTIVE &&
          latestSub?.complimentaryExpiresAt &&
          latestSub.complimentaryExpiresAt.getTime() <= Date.now()
        ) {
          status = SubscriptionStatus.EXPIRED;
          await tx.organization.update({
            where: { id: org.id },
            data: { subscriptionStatus: SubscriptionStatus.EXPIRED },
          });
          await tx.subscription.update({
            where: { id: latestSub.id },
            data: { status: SubscriptionStatus.EXPIRED },
          });
        }
        return { status, daysLeft };
      });

      subscriptionStatus = resolved.status;
      trialDaysRemaining = resolved.daysLeft;

      if (trialJustExpired) {
        await notifyFounders(this.prisma, {
          type: 'FOUNDER_TRIAL_EXPIRED',
          title: 'Customer Free Trial Expired',
          message: `${org.name} (${user.email}) reached the end of their 10-day free trial.`,
          actionUrl: '/founder/users',
        });
      }
    }

    const reqUser: RequestUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      globalRole: user.globalRole,
      organizationId: membership?.organizationId ?? null,
      tenantRole: membership?.role ?? null,
      assignedBusinessId: membership?.businessId ?? null,
      assignedStoreId: membership?.storeId ?? null,
      subscriptionStatus,
      trialDaysRemaining,
    };

    req.user = reqUser;
    return true;
  }
}

@Injectable()
export class FounderGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isFounderOnly = this.reflector.getAllAndOverride<boolean>(FOUNDER_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!isFounderOnly) return true;

    const req = context.switchToHttp().getRequest();
    const user: RequestUser | undefined = req.user;
    if (!user || user.globalRole !== GlobalRole.FOUNDER_SUPER_ADMIN) {
      throw new ForbiddenException('Founder Super Admin privileges required');
    }
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<TenantRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) return true;

    const req = context.switchToHttp().getRequest();
    const user: RequestUser | undefined = req.user;
    if (!user) throw new UnauthorizedException();

    if (user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
      return true;
    }

    if (!user.tenantRole || !requiredRoles.includes(user.tenantRole)) {
      throw new ForbiddenException('Insufficient role permissions for this operation');
    }
    return true;
  }
}

@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requireSub = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_SUBSCRIPTION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requireSub) return true;

    const req = context.switchToHttp().getRequest();
    const user: RequestUser | undefined = req.user;
    if (!user) throw new UnauthorizedException();

    // Founder never faces trial/subscription limits
    if (user.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
      return true;
    }

    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }

    const allowedStatuses: SubscriptionStatus[] = [
      SubscriptionStatus.TRIAL_ACTIVE,
      SubscriptionStatus.ACTIVE,
    ];

    if (!user.subscriptionStatus || !allowedStatuses.includes(user.subscriptionStatus)) {
      throw new HttpException(
        {
          code: 'SUBSCRIPTION_REQUIRED',
          status: user.subscriptionStatus,
          message:
            'Your 10-day free trial or subscription has expired. Subscribe to ShopGen AI All Access (₹299/month) to restore access.',
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    return true;
  }
}
