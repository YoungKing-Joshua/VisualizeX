import { defineConfig, devices } from '@playwright/test';

// Runs against the production static export (npm run build first).
export default defineConfig({
	testDir: './e2e',
	timeout: 60000,
	fullyParallel: true,
	reporter: [['list']],
	use: { baseURL: 'http://localhost:3123', trace: 'retain-on-failure' },
	projects: [
		{ name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /scale\.spec\.ts/ },
		// Large-file checks: run on their own (npm run test:scale), one at a time, as they need memory.
		{ name: 'scale', use: { ...devices['Desktop Chrome'] }, testMatch: /scale\.spec\.ts/ },
		{ name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /site\.spec\.ts/ },
	],
	webServer: {
		command: 'node scripts/serve-out.mjs 3123',
		url: 'http://localhost:3123',
		reuseExistingServer: true,
	},
});
