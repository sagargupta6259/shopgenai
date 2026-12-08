import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser, RequestUser, RequireActiveSubscription } from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, SubscriptionGuard } from '../auth/guards';
import { SearchService } from './search.service';

@Controller('search')
@UseGuards(JwtAuthGuard, RolesGuard, SubscriptionGuard)
@RequireActiveSubscription()
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(
    @CurrentUser() user: RequestUser,
    @Query('q') q = '',
    @Query('businessId') businessId?: string,
    @Query('storeId') storeId?: string,
  ) {
    return this.searchService.searchAll(user, q, { businessId, storeId });
  }
}
