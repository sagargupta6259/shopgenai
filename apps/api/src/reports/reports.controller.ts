import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard')
  getDashboard(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getDashboardOverview(user, { businessId, storeId, from, to });
  }

  @Get('profit/daily')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  getDailyProfit(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
    @Query('businessId') businessId?: string,
    @Query('date') date?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getDailyProfit(user, { storeId, businessId, date, from, to });
  }

  @Get('profit/monthly')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  getMonthlyProfit(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
    @Query('businessId') businessId?: string,
    @Query('year') year?: string,
  ) {
    return this.reportsService.getMonthlyProfit(user, {
      storeId,
      businessId,
      year: year ? Number(year) : undefined,
    });
  }

  @Get('products/top')
  getTopProducts(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
    @Query('businessId') businessId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reportsService.getProductProfitability(user, {
      storeId,
      businessId,
      from,
      to,
    });
  }

  @Get('profit/export')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.ACCOUNTANT,
  )
  @Header('Content-Type', 'text/csv')
  @Header('Content-Disposition', 'attachment; filename="shopgen-profit-report.csv"')
  exportCsv(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
    @Query('year') year?: string,
  ) {
    return this.reportsService.exportProfitCsv(user, {
      storeId,
      year: year ? Number(year) : undefined,
    });
  }
}
