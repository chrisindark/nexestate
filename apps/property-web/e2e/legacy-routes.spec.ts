import { expect, test } from '@playwright/test';

const pmsBase = (
  process.env.NEXT_PUBLIC_PMS_URL?.trim() || 'http://localhost:3002'
).replace(/\/+$/, '');

test.describe('retired property-web routes', () => {
  for (const path of ['/lodge', '/dormitory']) {
    test(`${path} redirects to the standalone PMS app`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });

      expect(response.status()).toBe(307);
      expect(response.headers().location).toBe(`${pmsBase}${path}`);
    });

    test(`${path} preserves query strings when redirecting to the PMS app`, async ({
      request,
    }) => {
      const response = await request.get(`${path}?new=1`, { maxRedirects: 0 });

      expect(response.status()).toBe(307);
      expect(response.headers().location).toBe(`${pmsBase}${path}?new=1`);
    });
  }
});
