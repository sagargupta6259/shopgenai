import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GlobalRole, TenantRole } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestUser } from '../auth/auth.types';
import { fromPaise, toPaise } from '../common/money.util';

@Injectable()
export class BusinessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private ensureOrg(user: RequestUser): string {
    if (!user.organizationId) {
      throw new ForbiddenException('Organization context required');
    }
    return user.organizationId;
  }

  private ensureAssignedBusinessAccess(user: RequestUser, businessId: string) {
    if (
      user.tenantRole !== TenantRole.BUSINESS_OWNER &&
      user.assignedBusinessId &&
      businessId !== user.assignedBusinessId
    ) {
      throw new ForbiddenException('Access restricted to your assigned business');
    }
  }

  async listBusinesses(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.prisma.withTenantContext(orgId, false, async (tx) => {
      const where: any = { organizationId: orgId, deletedAt: null };
      if (user.assignedBusinessId && user.tenantRole !== TenantRole.BUSINESS_OWNER) {
        where.id = user.assignedBusinessId;
      }
      return tx.business.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        include: {
          stores: { where: { deletedAt: null }, orderBy: { createdAt: 'asc' } },
        },
      });
    });
  }

  async createBusiness(
    user: RequestUser,
    dto: { name: string; category?: string; gstin?: string; phone?: string; address?: string },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto?.name?.trim()) {
      throw new BadRequestException('Business name is required');
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const biz = await tx.business.create({
        data: {
          organizationId: orgId,
          name: dto.name.trim(),
          category: dto.category?.trim() || null,
          gstin: dto.gstin?.trim() || null,
          phone: dto.phone?.trim() || null,
          address: dto.address?.trim() || null,
          currency: 'INR',
        },
      });
      await tx.store.create({
        data: {
          organizationId: orgId,
          businessId: biz.id,
          name: 'Main Store',
          code: 'MAIN-01',
          city: 'India',
        },
      });
      return tx.business.findUnique({
        where: { id: biz.id },
        include: { stores: true },
      });
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'BUSINESS_CREATED',
      entityType: 'Business',
      entityId: created?.id,
      afterJson: dto,
    });

    return created;
  }

  async updateBusiness(
    user: RequestUser,
    id: string,
    dto: { name?: string; category?: string; gstin?: string; phone?: string; address?: string },
  ) {
    const orgId = this.ensureOrg(user);
    this.ensureAssignedBusinessAccess(user, id);
    const existing = await this.prisma.business.findFirst({
      where: { id, organizationId: orgId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Business not found');

    const updated = await this.prisma.business.update({
      where: { id },
      data: {
        name: dto.name?.trim() ?? existing.name,
        category: dto.category !== undefined ? dto.category : existing.category,
        gstin: dto.gstin !== undefined ? dto.gstin : existing.gstin,
        phone: dto.phone !== undefined ? dto.phone : existing.phone,
        address: dto.address !== undefined ? dto.address : existing.address,
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'BUSINESS_UPDATED',
      entityType: 'Business',
      entityId: id,
      beforeJson: existing,
      afterJson: updated,
    });

    return updated;
  }

  async listStores(user: RequestUser, businessId: string) {
    const orgId = this.ensureOrg(user);
    this.ensureAssignedBusinessAccess(user, businessId);
    const biz = await this.prisma.business.findFirst({
      where: { id: businessId, organizationId: orgId, deletedAt: null },
    });
    if (!biz) throw new NotFoundException('Business not found');

    const where: any = { organizationId: orgId, businessId, deletedAt: null };
    if (user.tenantRole === TenantRole.STORE_MANAGER && user.assignedStoreId) {
      where.id = user.assignedStoreId;
    }

    return this.prisma.store.findMany({
      where,
      orderBy: { createdAt: 'asc' },
    });
  }

  async createStore(
    user: RequestUser,
    businessId: string,
    dto: { name: string; city: string; code?: string; address?: string; phone?: string },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto?.name?.trim() || !dto?.city?.trim()) {
      throw new BadRequestException('Store name and city are required');
    }
    this.ensureAssignedBusinessAccess(user, businessId);
    const biz = await this.prisma.business.findFirst({
      where: { id: businessId, organizationId: orgId, deletedAt: null },
    });
    if (!biz) throw new NotFoundException('Business not found');

    const store = await this.prisma.store.create({
      data: {
        organizationId: orgId,
        businessId,
        name: dto.name.trim(),
        city: dto.city.trim(),
        code: dto.code?.trim() || null,
        address: dto.address?.trim() || null,
        phone: dto.phone?.trim() || null,
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'STORE_CREATED',
      entityType: 'Store',
      entityId: store.id,
      afterJson: dto,
    });

    return store;
  }

  async updateStore(
    user: RequestUser,
    storeId: string,
    dto: { name?: string; city?: string; address?: string; phone?: string; status?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const existing = await this.prisma.store.findFirst({
      where: { id: storeId, organizationId: orgId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Store not found');
    this.ensureAssignedBusinessAccess(user, existing.businessId);

    if (
      user.tenantRole === TenantRole.STORE_MANAGER &&
      user.assignedStoreId !== storeId
    ) {
      throw new ForbiddenException('Store Managers can only manage their assigned store');
    }

    return this.prisma.store.update({
      where: { id: storeId },
      data: {
        name: dto.name?.trim() ?? existing.name,
        city: dto.city?.trim() ?? existing.city,
        address: dto.address !== undefined ? dto.address : existing.address,
        phone: dto.phone !== undefined ? dto.phone : existing.phone,
        status: dto.status ?? existing.status,
      },
    });
  }

  async archiveStore(user: RequestUser, storeId: string) {
    const orgId = this.ensureOrg(user);
    const existing = await this.prisma.store.findFirst({
      where: { id: storeId, organizationId: orgId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Store not found');
    this.ensureAssignedBusinessAccess(user, existing.businessId);

    const archived = await this.prisma.store.update({
      where: { id: storeId },
      data: { status: 'ARCHIVED', deletedAt: new Date() },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'STORE_ARCHIVED',
      entityType: 'Store',
      entityId: storeId,
    });

    return archived;
  }

  async compareStores(user: RequestUser, businessId?: string) {
    const orgId = this.ensureOrg(user);
    const storeWhere: any = { organizationId: orgId, deletedAt: null };
    if (user.tenantRole !== TenantRole.BUSINESS_OWNER && user.assignedBusinessId) {
      if (businessId) this.ensureAssignedBusinessAccess(user, businessId);
      storeWhere.businessId = user.assignedBusinessId;
    } else if (businessId) {
      storeWhere.businessId = businessId;
    }
    if (
      (user.tenantRole === TenantRole.STORE_MANAGER || user.tenantRole === TenantRole.STAFF) &&
      user.assignedStoreId
    ) {
      storeWhere.id = user.assignedStoreId;
    }

    const stores = await this.prisma.store.findMany({ where: storeWhere });
    const hideProfit = user.tenantRole === TenantRole.STAFF;

    const results = await Promise.all(
      stores.map(async (store) => {
        const [salesAgg, returnsAgg, expensesAgg] = await Promise.all([
          this.prisma.sale.aggregate({
            where: { organizationId: orgId, storeId: store.id },
            _sum: {
              totalAmount: true,
              discountAmount: true,
              totalCogs: true,
              grossProfit: true,
            },
            _count: { _all: true },
          }),
          this.prisma.return.aggregate({
            where: { organizationId: orgId, storeId: store.id },
            _sum: { refundAmount: true, cogsReversed: true },
          }),
          this.prisma.expense.aggregate({
            where: { organizationId: orgId, storeId: store.id },
            _sum: { amount: true },
          }),
        ]);

        const revenuePaise =
          toPaise(salesAgg._sum.totalAmount || 0) -
          toPaise(returnsAgg._sum.refundAmount || 0);
        const cogsPaise =
          toPaise(salesAgg._sum.totalCogs || 0) -
          toPaise(returnsAgg._sum.cogsReversed || 0);
        const grossProfitPaise = revenuePaise - cogsPaise;
        const expensesPaise = toPaise(expensesAgg._sum.amount || 0);
        const netProfitPaise = grossProfitPaise - expensesPaise;

        return {
          storeId: store.id,
          storeName: store.name,
          city: store.city,
          orders: salesAgg._count._all,
          revenue: fromPaise(revenuePaise),
          ...(hideProfit
            ? {}
            : {
                cogs: fromPaise(cogsPaise),
                grossProfit: fromPaise(grossProfitPaise),
                expenses: fromPaise(expensesPaise),
                netProfit: fromPaise(netProfitPaise),
              }),
        };
      }),
    );

    return results;
  }

  async listTeam(user: RequestUser) {
    const orgId = this.ensureOrg(user);
    return this.prisma.membership.findMany({
      where: { organizationId: orgId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            status: true,
            lastLoginAt: true,
          },
        },
        business: { select: { id: true, name: true } },
        store: { select: { id: true, name: true, city: true } },
      },
    });
  }

  async addTeamMember(
    user: RequestUser,
    dto: {
      fullName: string;
      email: string;
      password: string;
      role: TenantRole;
      businessId?: string;
      storeId?: string;
    },
  ) {
    const orgId = this.ensureOrg(user);
    if (!dto?.fullName?.trim() || !dto?.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dto.email.trim())) {
      throw new BadRequestException('Valid team member full name and email are required');
    }
    if (!Object.values(TenantRole).includes(dto.role)) {
      throw new BadRequestException('Invalid team role');
    }
    if (
      dto.role === TenantRole.BUSINESS_OWNER &&
      user.tenantRole !== TenantRole.BUSINESS_OWNER
    ) {
      throw new ForbiddenException('Only Business Owners can assign the BUSINESS_OWNER role');
    }

    if (dto.businessId) {
      const biz = await this.prisma.business.findFirst({
        where: { id: dto.businessId, organizationId: orgId, deletedAt: null },
      });
      if (!biz) throw new NotFoundException('Business not found');
    }
    if (dto.storeId) {
      const st = await this.prisma.store.findFirst({
        where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
      });
      if (!st) throw new NotFoundException('Store not found');
      if (dto.businessId && st.businessId !== dto.businessId) {
        throw new BadRequestException('Selected store does not belong to selected business');
      }
    }

    const email = dto.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findUnique({ where: { email } });

    if (existingUser) {
      if (existingUser.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN) {
        throw new ForbiddenException('Founder accounts cannot be added as tenant team members');
      }
      const existingMembership = await this.prisma.membership.findUnique({
        where: { userId_organizationId: { userId: existingUser.id, organizationId: orgId } },
      });
      if (existingMembership) {
        throw new ConflictException('User is already a member of this organization');
      }
    }

    if (!existingUser && (!dto.password || String(dto.password).length < 8)) {
      throw new BadRequestException('Temporary password must be at least 8 characters');
    }

    const passwordHash = !existingUser
      ? await argon2.hash(dto.password, { type: argon2.argon2id })
      : null;

    const membership = await this.prisma.$transaction(async (tx) => {
      let targetUser = existingUser;
      if (!targetUser) {
        targetUser = await tx.user.create({
          data: {
            email,
            fullName: dto.fullName.trim(),
            passwordHash: passwordHash!,
            globalRole: 'USER',
            status: 'ACTIVE',
            emailVerified: true,
            emailVerifiedAt: new Date(),
            trialUsed: true,
          },
        });
      }

      return tx.membership.create({
        data: {
          userId: targetUser.id,
          organizationId: orgId,
          role: dto.role,
          businessId: dto.businessId || null,
          storeId: dto.storeId || null,
        },
        include: {
          user: { select: { id: true, fullName: true, email: true, status: true } },
          business: { select: { id: true, name: true } },
          store: { select: { id: true, name: true } },
        },
      });
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'TEAM_MEMBER_ADDED',
      entityType: 'Membership',
      entityId: membership.id,
      afterJson: { email, role: dto.role, storeId: dto.storeId || null },
    });

    return membership;
  }

  async updateMemberRole(
    user: RequestUser,
    membershipId: string,
    dto: { role: TenantRole; businessId?: string | null; storeId?: string | null; status?: string },
  ) {
    const orgId = this.ensureOrg(user);
    const existing = await this.prisma.membership.findFirst({
      where: { id: membershipId, organizationId: orgId },
    });
    if (!existing) throw new NotFoundException('Team member not found');

    if (
      (dto.role === TenantRole.BUSINESS_OWNER || existing.role === TenantRole.BUSINESS_OWNER) &&
      user.tenantRole !== TenantRole.BUSINESS_OWNER
    ) {
      throw new ForbiddenException('Only Business Owners can assign or modify BUSINESS_OWNER memberships');
    }

    if (dto.businessId) {
      const biz = await this.prisma.business.findFirst({
        where: { id: dto.businessId, organizationId: orgId, deletedAt: null },
      });
      if (!biz) throw new NotFoundException('Business not found');
    }
    if (dto.storeId) {
      const st = await this.prisma.store.findFirst({
        where: { id: dto.storeId, organizationId: orgId, deletedAt: null },
      });
      if (!st) throw new NotFoundException('Store not found');
      const targetBizId = dto.businessId !== undefined ? dto.businessId : existing.businessId;
      if (targetBizId && st.businessId !== targetBizId) {
        throw new BadRequestException('Selected store does not belong to selected business');
      }
    }

    const updated = await this.prisma.membership.update({
      where: { id: membershipId },
      data: {
        role: dto.role,
        businessId: dto.businessId !== undefined ? dto.businessId : existing.businessId,
        storeId: dto.storeId !== undefined ? dto.storeId : existing.storeId,
        status: dto.status ?? existing.status,
      },
    });

    await this.auditService.log({
      organizationId: orgId,
      actorId: user.id,
      actorRole: user.tenantRole || user.globalRole,
      action: 'TEAM_ROLE_UPDATED',
      entityType: 'Membership',
      entityId: membershipId,
      beforeJson: { role: existing.role, storeId: existing.storeId },
      afterJson: { role: updated.role, storeId: updated.storeId },
    });

    return updated;
  }
}
