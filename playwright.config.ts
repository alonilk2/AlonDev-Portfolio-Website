import { defineConfig } from '@playwright/test';

const preview = 'http://127.0.0.1:4328';

export default defineConfig({
  testDir: './tests',
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  use: {
    baseURL: process.env.BASE_URL || preview,
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
  },
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'npm run preview -- --host 127.0.0.1 --port 4328',
        url: preview,
        reuseExistingServer: !process.env.CI,
      },
});
