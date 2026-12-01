import { expect, test } from '@playwright/test';

const SHOTS = process.env.SCREENSHOT_DIR;

test('homepage renders with working navigation', async ({ page }, info) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Welcome to VisualizeX' })).toBeVisible();
	await expect(page.getByText('Featured Visualizations')).toBeVisible();
	await expect(page.getByText('Visualize how food industries are distributed across regions.')).toBeVisible();
	await expect(page.getByText(`© Copyright ${new Date().getFullYear()}, VisualizeX`)).toBeVisible();
	// all images load
	const broken = await page.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src));
	expect(broken).toEqual([]);
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-${info.project.name}.png`, fullPage: true });

	if (info.project.name === 'mobile') {
		await page.getByRole('button', { name: 'Toggle navigation' }).click();
	}
	await page.getByRole('link', { name: 'Visualizations' }).click();
	await expect(page).toHaveURL(/\/visualize\/$/);
	await expect(page.getByRole('heading', { name: 'VisualizeX Analysis Hub' })).toBeVisible();
	expect(errors).toEqual([]);
});

test('no internal link is dead', async ({ page, request }) => {
	for (const path of ['/', '/visualize/', '/signup/', '/about/', '/privacy/', '/terms/']) {
		await page.goto(path);
		const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')!));
		for (const href of new Set(hrefs)) {
			const res = await request.get(href);
			expect(res.status(), `${path} -> ${href}`).toBe(200);
		}
	}
});

test('waitlist is closed without an endpoint, and says so', async ({ page }, info) => {
	await page.goto('/signup/');
	await expect(page.getByTestId('waitlist-closed')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Join the waitlist' })).toBeDisabled();
	if (SHOTS) await page.screenshot({ path: `${SHOTS}/signup-${info.project.name}.png`, fullPage: true });
});

test('pages never scroll sideways (incl. a loaded visualizer)', async ({ page }) => {
	const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	for (const path of ['/', '/visualize/', '/signup/', '/about/', '/privacy/']) {
		await page.goto(path);
		expect(await overflow(), path).toBeLessThanOrEqual(1);
	}
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles('test-data/fixtures/02-messy-numbers.csv');
	await expect(page.locator('[data-testid="chart"][data-state="rendered"]')).toBeVisible();
	expect(await overflow()).toBeLessThanOrEqual(1);
});

test('visualizer screenshots', async ({ page }, info) => {
	test.skip(!SHOTS, 'set SCREENSHOT_DIR to capture');
	await page.goto('/visualize/');
	await page.screenshot({ path: `${SHOTS}/visualize-empty-${info.project.name}.png`, fullPage: true });
	await page.getByTestId('file-input').setInputFiles('test-data/fixtures/02-messy-numbers.csv');
	await expect(page.locator('[data-testid="chart"][data-state="rendered"]')).toBeVisible();
	await page.screenshot({ path: `${SHOTS}/visualize-messy-${info.project.name}.png`, fullPage: true });
});
