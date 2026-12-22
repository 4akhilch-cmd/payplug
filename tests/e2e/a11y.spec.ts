import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Mock the API so e2e never needs a Gemini key.
  await page.route('**/api/ask', (route) =>
    route.fulfill({ json: { source: 'ai', answer: 'Mocked answer.' } }),
  );
});

test('zero serious/critical WCAG 2.2 AA violations, no horizontal overflow', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(severe.map((v) => v.id)).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test('main journey: ask a question and see the answer', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Your question').fill('What is this app?');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByRole('status')).toHaveText('Mocked answer.');
});
