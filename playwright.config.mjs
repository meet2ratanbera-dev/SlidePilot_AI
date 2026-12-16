import { defineConfig } from '@playwright/test';

const useChannel = process.env.PW_CHANNEL || (process.env.CI ? undefined : 'chrome');

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: process.env.SLIDEPILOT_URL || 'http://127.0.0.1:5173',
    headless: true,
    ...(useChannel ? { channel: useChannel } : {}),
  },
  webServer: process.env.SLIDEPILOT_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://127.0.0.1:5173',
        reuseExistingServer: true,
        timeout: 30_000,
      },
});
