import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('login page loads without serious/critical accessibility violations', async ({
  page,
}) => {
  await page.goto('/login');
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();

  const severe = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(severe, JSON.stringify(severe, null, 2)).toEqual([]);
});
