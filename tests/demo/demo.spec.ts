import { expect, test } from '@playwright/test';

/** Edit this walkthrough to show the app's best journey for the judges. */
test('demo walkthrough', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(1500);
  await page.getByLabel('Your question').pressSequentially('What can this app do?', { delay: 60 });
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByRole('status')).not.toHaveText('Thinking…', { timeout: 30_000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'docs/screenshot.png' });
});
