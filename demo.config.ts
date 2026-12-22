/**
 * @file Records the demo walkthrough as a video (test-results/.../video.webm).
 * Run `npm run demo`. Uses the real API if .env.local has a key.
 */
import { defineConfig } from '@playwright/test';

const PORT = 4174;
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;

export default defineConfig({
  testDir: 'tests/demo',
  timeout: 120_000,
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 720 },
    video: { mode: 'on', size: { width: 1280, height: 720 } },
    launchOptions: { slowMo: 400 },
  },
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${String(PORT)} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: true,
  },
});
