import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import type { UniversalSearchResponse } from '../common/types.js';
import { UniversalSearchQueryDto } from './dto/search.dto.js';
import { SearchService } from './search.service.js';

@Controller('search')
@RequireAuth()
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: UniversalSearchQueryDto,
  ): Promise<UniversalSearchResponse> {
    return this.searchService.search(orgId, user, query.q, query.limit ?? 5);
  }
}
