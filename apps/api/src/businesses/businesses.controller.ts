import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { TenantRole } from '@prisma/client';
import {
  CurrentUser,
  RequestUser,
  RequireActiveSubscription,
  Roles,
} from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { BusinessesService } from './businesses.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class BusinessesController {
  constructor(private readonly businessesService: BusinessesService) {}

  @Get('businesses')
  listBusinesses(@CurrentUser() user: RequestUser) {
    return this.businessesService.listBusinesses(user);
  }

  @Post('businesses')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  createBusiness(
    @CurrentUser() user: RequestUser,
    @Body() body: { name: string; category?: string; gstin?: string; phone?: string; address?: string },
  ) {
    return this.businessesService.createBusiness(user, body);
  }

  @Patch('businesses/:id')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  updateBusiness(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { name?: string; category?: string; gstin?: string; phone?: string; address?: string },
  ) {
    return this.businessesService.updateBusiness(user, id, body);
  }

  @Get('businesses/:id/stores')
  listStores(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.businessesService.listStores(user, id);
  }

  @Post('businesses/:id/stores')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  createStore(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { name: string; city: string; code?: string; address?: string; phone?: string },
  ) {
    return this.businessesService.createStore(user, id, body);
  }

  @Patch('stores/:id')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN, TenantRole.STORE_MANAGER)
  updateStore(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { name?: string; city?: string; address?: string; phone?: string; status?: string },
  ) {
    return this.businessesService.updateStore(user, id, body);
  }

  @Delete('stores/:id')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  archiveStore(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.businessesService.archiveStore(user, id);
  }

  @Get('stores/compare')
  compareStores(
    @CurrentUser() user: RequestUser,
    @Query('businessId') businessId?: string,
  ) {
    return this.businessesService.compareStores(user, businessId);
  }

  @Get('team')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  listTeam(@CurrentUser() user: RequestUser) {
    return this.businessesService.listTeam(user);
  }

  @Post('team')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  addTeamMember(
    @CurrentUser() user: RequestUser,
    @Body()
    body: {
      fullName: string;
      email: string;
      password: string;
      role: TenantRole;
      businessId?: string;
      storeId?: string;
    },
  ) {
    return this.businessesService.addTeamMember(user, body);
  }

  @Patch('team/:id')
  @Roles(TenantRole.BUSINESS_OWNER, TenantRole.BUSINESS_ADMIN)
  updateMemberRole(
    @CurrentUser() user: RequestUser,
    @Param('id') id: string,
    @Body() body: { role: TenantRole; businessId?: string | null; storeId?: string | null; status?: string },
  ) {
    return this.businessesService.updateMemberRole(user, id, body);
  }
}
