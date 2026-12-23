import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/globalSetup.ts',
  testIgnore: process.env.BENCH ? [] : ['**/bench.spec.ts'],
  timeout: 30_000,
  workers: 2,
  reporter: 'line',
});
