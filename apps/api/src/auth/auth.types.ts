import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import { GlobalRole, TenantRole, SubscriptionStatus } from '@prisma/client';

export interface RequestUser {
  id: string;
  email: string;
  fullName: string;
  globalRole: GlobalRole;
  organizationId: string | null;
  tenantRole: TenantRole | null;
  assignedBusinessId: string | null;
  assignedStoreId: string | null;
  subscriptionStatus: SubscriptionStatus | null;
  trialDaysRemaining: number | null;
}

export const ROLES_KEY = 'tenant_roles';
export const Roles = (...roles: TenantRole[]) => SetMetadata(ROLES_KEY, roles);

export const REQUIRE_SUBSCRIPTION_KEY = 'require_active_subscription';
export const RequireActiveSubscription = () => SetMetadata(REQUIRE_SUBSCRIPTION_KEY, true);

export const FOUNDER_ONLY_KEY = 'founder_only';
export const FounderOnly = () => SetMetadata(FOUNDER_ONLY_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestUser => {
    const request = ctx.switchToHttp().getRequest();
    return request.user;
  },
);
