import { expect, test, type Locator, type Page } from '@playwright/test';

const READ_MS = 2500;

/** Scrolls smoothly so the recording is easy to follow. */
async function show(page: Page, target: Locator): Promise<void> {
  await target.evaluate((node) => {
    node.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  await page.waitForTimeout(1200);
}

test('demo walkthrough', async ({ page }) => {
  const press = (name: string | RegExp): Promise<void> =>
    page.getByRole('button', { name }).click();
  const phone = page.getByLabel("Resident's phone");
  const stage = page.getByLabel('Live machine');

  await page.goto('/');
  await page.waitForTimeout(3500);
  await press('Watch a wash get cut short');
  await expect(phone.getByText('32 of 40 min')).toBeVisible({ timeout: 40_000 });
  await page.screenshot({ path: 'docs/screenshot.png' });
  await page.waitForTimeout(4000);

  await press('Hack a free wash');
  await page.waitForTimeout(3500);

  await press(/^Pay ₹20/);
  await expect(page.getByText('Motor running')).toBeVisible();
  await press('Pay twice');
  await page.waitForTimeout(READ_MS);
  await press('Jam the motor');
  await expect(phone.getByText('Motor jammed')).toBeVisible();
  await page.waitForTimeout(3500);

  await press(/^Pay ₹20/);
  await expect(phone.getByText('Washing')).toBeVisible();
  await page.waitForTimeout(3000);
  await press('Cut the power');
  await expect(phone.getByText('Power cut')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(3500);

  await show(page, page.locator('#ledger'));
  await page.waitForTimeout(READ_MS);
  await press('Secretly edit the first refund');
  await page.waitForTimeout(4000);
  await show(page, page.locator('#how'));
  await page.waitForTimeout(6000);
  await show(page, stage);
});
