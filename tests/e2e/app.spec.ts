import { spawn } from 'node:child_process';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TSX_CLI = path.resolve('node_modules/tsx/dist/cli.mjs');

async function expectAccessible(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes[0]?.html])).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test('guided demo: a wash cut short refunds ₹4.00', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Ordinary UPI switch')).toBeVisible();
  await expect(
    page.getByText('21 of 24 stretches counted right through', { exact: false }),
  ).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Watch a wash get cut short' }).click();
  await expect(page.getByText('Motor running')).toBeVisible();
  await expectAccessible(page);
  const phone = page.getByLabel("Resident's phone");
  await expect(phone.getByText('32 of 40 min')).toBeVisible({ timeout: 25_000 });
  await expect(phone.getByText('₹4.00')).toBeVisible();
  await expect(page.getByText('₹16.00 for 32 minutes')).toBeVisible();
  await expect(page.getByText('Every entry checks out.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Secretly edit the first refund' }).click();
  await expect(page.getByText('Tampering found at entry 1.')).toBeVisible();
  await expectAccessible(page);
});

test('connected mode pays through the real API', async ({ page }, info) => {
  await page.goto(`/?machine=E2E-${info.project.name}-${String(Date.now())}`);
  await page.getByRole('button', { name: /^Pay ₹20/ }).click();
  await expect(page.getByText('Paid. Unlocking the machine…')).toBeVisible();
  await expectAccessible(page);
});

test('two pages follow the same wash through the QR link', async ({ browser, baseURL }, info) => {
  const machineId = `QR-${info.project.name}-${String(Date.now())}`;
  const context = await browser.newContext();
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  const child = spawn(
    process.execPath,
    [
      TSX_CLI,
      'scripts/device.ts',
      '--server',
      baseURL ?? 'http://127.0.0.1:4173',
      '--machine',
      machineId,
      '--pull-at',
      '32',
      '--tick-ms',
      '120',
    ],
    { stdio: 'ignore' },
  );
  try {
    await pageA.goto(`/?machine=${machineId}`);
    const qrLink = pageA.getByRole('link', { name: new RegExp(`\\?machine=${machineId}$`) });
    const href = await qrLink.getAttribute('href');
    expect(href).toContain(`/?machine=${machineId}`);
    await pageA.getByRole('button', { name: /^Pay ₹20/ }).click();
    await expect(pageA.getByText('Washing', { exact: true })).toBeVisible({ timeout: 10_000 });
    await pageB.goto(href!);
    await expect(pageB.getByText('Washing', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(pageA.getByLabel("Resident's phone").getByText('₹4.00')).toBeVisible({
      timeout: 25_000,
    });
    await expect(pageB.getByLabel("Resident's phone").getByText('₹4.00')).toBeVisible({
      timeout: 25_000,
    });
  } finally {
    child.kill();
    await context.close();
  }
});

test('separate device process unlocks and refunds ₹4.00 when unplugged at minute 32', async ({
  page,
  baseURL,
}, info) => {
  const machineId = `PROC-${info.project.name}-${String(Date.now())}`;
  const child = spawn(
    process.execPath,
    [
      TSX_CLI,
      'scripts/device.ts',
      '--server',
      baseURL ?? 'http://127.0.0.1:4173',
      '--machine',
      machineId,
      '--pull-at',
      '32',
      '--tick-ms',
      '120',
    ],
    { stdio: 'ignore' },
  );
  try {
    await page.goto(`/?machine=${machineId}`);
    await page.getByRole('button', { name: /^Pay ₹20/ }).click();
    const phone = page.getByLabel("Resident's phone");
    await expect(phone.getByText('32 of 40 min')).toBeVisible({ timeout: 25_000 });
    await expect(phone.getByText('₹4.00')).toBeVisible();
    await expect(page.getByText('Every entry checks out.')).toBeVisible();
  } finally {
    child.kill();
  }
});
