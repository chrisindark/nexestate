import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { SearchController } from './search.controller.js';
import type { SearchService } from './search.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
};

describe('SearchController', () => {
  it('delegates query text with default and explicit limits', async () => {
    const search = vi.fn(async () => ({
      query: 'lake',
      groups: [],
    }));
    const controller = new SearchController({
      search,
    } as unknown as SearchService);

    await controller.search('org-1', user, { q: 'lake' } as never);
    expect(search).toHaveBeenLastCalledWith('org-1', user, 'lake', 5);

    await controller.search('org-1', user, { q: 'lake', limit: 12 } as never);
    expect(search).toHaveBeenLastCalledWith('org-1', user, 'lake', 12);
  });
});
