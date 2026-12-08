import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { ProductsService } from './products.service';

@Controller('products')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  listProducts(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('search') search?: string,
    @Query('barcode') barcode?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.productsService.listProducts(user, {
      businessId,
      storeId,
      categoryId,
      search,
      barcode,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
    });
  }

  @Get('categories')
  listCategories(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
  ) {
    return this.productsService.listCategories(user, businessId);
  }

  @Get('export')
  @Header('Content-Type', 'text/csv')
  @Header('Content-Disposition', 'attachment; filename="shopgen-products.csv"')
  exportCsv(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
  ) {
    return this.productsService.exportCsv(user, businessId);
  }

  @Get('barcode-lookup')
  lookupByBarcode(
    @CurrentUser() user: RequestUser,
    @Query('barcode') barcode?: string,
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
    @Query('excludeProductId') excludeProductId?: string,
  ) {
    return this.productsService.lookupByBarcode(user, {
      barcode: barcode || '',
      businessId,
      storeId,
      excludeProductId,
    });
  }

  @Post('barcode-enrich')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  enrichBarcode(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.productsService.enrichBarcode(user, body);
  }

  @Post()
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  createProduct(@CurrentUser() user: RequestUser, @Body() body: any) {
    return this.productsService.createProduct(user, body);
  }

  @Post('import')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
  )
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  importCsv(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: { csvContent?: string; businessId?: string; storeId?: string },
  ) {
    const rawCsv = file ? file.buffer.toString('utf8') : body?.csvContent || '';
    const csvText = rawCsv.replace(/^\uFEFF/, '');
    return this.productsService.importCsv(
      user,
      csvText,
      body?.businessId?.trim() || undefined,
      body?.storeId?.trim() || undefined,
    );
  }

  @Patch(':id')
  @Roles(
    TenantRole.BUSINESS_OWNER,
    TenantRole.BUSINESS_ADMIN,
    TenantRole.STORE_MANAGER,
    TenantRole.ACCOUNTANT,
  )
  updateProduct(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: any,
  ) {
    return this.productsService.updateProduct(user, id, body);
  }

  @Post(':id/store-price')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN, TenantRole.STORE_MANAGER)
  setStorePrice(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { storeId: string; sellingPrice: number },
  ) {
    return this.productsService.setStorePrice(user, id, body.storeId, Number(body.sellingPrice));
  }

  @Delete(':id')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  deleteProduct(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.productsService.deleteProduct(user, id);
  }
}
