import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Only the pure Node file helpers run here. Electron UI tests stay in Playwright.
    projects: [
      'packages/*',
      'apps/website',
      {
        test: {
          name: 'desktop-files',
          environment: 'node',
          include: ['apps/desktop/src/**/*.test.ts'],
        },
      },
    ],
  },
})
