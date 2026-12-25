const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  expect: { timeout: 7000 },
  retries: 1,
  use: {
    ...(process.env.TM98_HOSTED_CI === '1' ? { channel: 'chrome', launchOptions: { chromiumSandbox: true } } : {}),
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173',
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  }
});
