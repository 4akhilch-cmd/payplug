/**
 * @file Playwright configuration for end-to-end and WCAG 2.2 AA accessibility
 * tests on desktop and 360 px mobile viewports. Runs Vite as the webServer;
 * `/api/*` routes are mocked via `page.route` so CI never needs a Gemini key.
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;
const MOBILE_WIDTH = 360;
const MOBILE_HEIGHT = 740;
const isCi = Boolean(process.env['CI']);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: isCi ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'mobile-360',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: MOBILE_WIDTH, height: MOBILE_HEIGHT },
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${String(PORT)} --strictPort --bypass-lock`,
    url: BASE_URL,
    reuseExistingServer: !isCi,
    timeout: 60_000,
  },
});
