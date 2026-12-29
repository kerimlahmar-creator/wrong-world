import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  workers: 2, // more of them only get in each other's way
  // Following a page is a lot of work, and the computer may be busy with something else. Nothing waits longer than it has to.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'chrome',
    viewport: { width: 1360, height: 860 },
    actionTimeout: 20_000,
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  webServer: { command: 'npm start', url: 'http://localhost:5173', reuseExistingServer: true },
})
