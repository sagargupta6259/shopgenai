import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { InventoryService } from './inventory.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('suppliers')
  listSuppliers(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
  ) {
    return this.inventoryService.listSuppliers(user, businessId);
  }

  @Post('suppliers')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  createSupplier(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.inventoryService.createSupplier(user, body);
  }

  @Get('purchases')
  listPurchases(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.inventoryService.listPurchases(user, { storeId, from, to });
  }

  @Post('purchases')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
    TenantRole.STAFF,
  )
  createPurchase(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.inventoryService.createPurchase(user, body);
  }

  @Get('inventory/intelligence')
  getIntelligence(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
  ) {
    return this.inventoryService.getInventoryIntelligence(user, storeId);
  }

  @Post('inventory/adjust')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN, TenantRole.STORE_MANAGER)
  adjustStock(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.inventoryService.adjustStock(user, body);
  }

  @Post('inventory/transfer')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN, TenantRole.STORE_MANAGER)
  transferStock(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.inventoryService.transferStock(user, body);
  }
}
