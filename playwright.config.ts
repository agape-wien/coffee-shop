import { defineConfig } from '@playwright/test'
import { BASE_URL } from './e2e/env.js'

export default defineConfig({
  testDir: './e2e',
  // Refuses to run against anything but the disposable test stack.
  globalSetup: './e2e/global-setup.ts',
  // Tests share a running server instance and a real DB — run sequentially so
  // socket events from one test don't bleed into assertions in another.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 20_000,
  use: {
    // The disposable stack from `npm run test:e2e:up`, never the dev server.
    baseURL: BASE_URL,
    // Landscape tablet viewport — closest to real usage.
    viewport: { width: 1024, height: 768 },
    actionTimeout: 8_000,
  },
})
