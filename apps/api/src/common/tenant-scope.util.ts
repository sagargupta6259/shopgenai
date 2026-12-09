import { ForbiddenException } from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import { RequestUser } from '../auth/auth.types';

export function requireOrganizationId(user: RequestUser): string {
  if (!user.organizationId) {
    throw new ForbiddenException('Organization context required');
  }
  return user.organizationId;
}

export function assertAssignedBusinessAccess(
  user: RequestUser,
  businessId?: string | null,
): void {
  if (
    user.tenantRole !== TenantRole.BUSINESS_OWNER &&
    user.assignedBusinessId &&
    businessId &&
    businessId !== user.assignedBusinessId
  ) {
    throw new ForbiddenException('Access restricted to your assigned business');
  }
}

export function resolveScopedBusinessId(
  user: RequestUser,
  requestedBusinessId?: string | null,
): string | undefined {
  if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
    if (requestedBusinessId && requestedBusinessId !== user.assignedBusinessId) {
      throw new ForbiddenException('Access restricted to your assigned business');
    }
    return user.assignedBusinessId;
  }
  return requestedBusinessId || undefined;
}
