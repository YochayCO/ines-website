import { defineConfig, devices } from '@playwright/test'

// Runs against an already running app, by default the local podman container
// started by scripts/test-podman.sh. Override with E2E_BASE_URL.
export default defineConfig({
    testDir: './e2e',
    timeout: 60_000,
    expect: { timeout: 20_000 },
    fullyParallel: true,
    retries: process.env.CI ? 1 : 0,
    reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
    use: {
        baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8085',
        viewport: { width: 1440, height: 900 },
        trace: 'off',
        screenshot: 'only-on-failure',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
})
