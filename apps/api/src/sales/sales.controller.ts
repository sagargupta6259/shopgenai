import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { PaymentMode, TenantRole } from '@prisma/client';
import { Response } from 'express';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { SalesService } from './sales.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Get('sales')
  listSales(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.salesService.listSales(user, { storeId, from, to });
  }

  @Post('sales')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
    TenantRole.STAFF,
  )
  createSale(
    @CurrentUser() user: RequestUser,
    @Body() body: any,
    @Headers('x-idempotency-key') headerKey?: string,
  ) {
    return this.salesService.createSale(user, {
      ...body,
      idempotencyKey: body?.idempotencyKey || headerKey,
    });
  }

  @Post('sales/:id/return')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  returnSaleItem(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { saleItemId: string; qty: number; restockFlag?: boolean; reason?: string },
  ) {
    return this.salesService.returnSaleItem(user, id, body);
  }

  @Get('sales/:id/receipt.pdf')
  async downloadReceipt(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Query('inline') inline: string | undefined,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.salesService.ensureSaleInvoicePdf(user, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${inline === '1' || inline === 'true' ? 'inline' : 'attachment'}; filename="${filename}"`,
    );
    res.send(buffer);
  }

  @Post('sales/:id/share-whatsapp')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
    TenantRole.STAFF,
  )
  shareOnWhatsapp(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { phone?: string; customerName?: string; forceResend?: boolean },
  ) {
    return this.salesService.shareSaleOnWhatsapp(user, id, body || {});
  }

  @Get('expenses')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  listExpenses(
    @CurrentUser() user: RequestUser,
    @Query('storeId') storeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.salesService.listExpenses(user, { storeId, from, to });
  }

  @Post('expenses')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  createExpense(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      storeId: string;
      category: string;
      description?: string;
      amount: number;
      expenseDate?: string;
      paymentMode?: PaymentMode;
    },
  ) {
    return this.salesService.createExpense(user, body);
  }

  @Get('customers')
  listCustomers(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
  ) {
    return this.salesService.listCustomers(user, businessId);
  }

  @Post('customers')
  createCustomer(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.salesService.createCustomer(user, body);
  }
}
