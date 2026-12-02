import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { continueToChart, renderedChart, trackErrors, upload } from './helpers';

const FIXTURES = join(__dirname, '..', 'test-data', 'fixtures');

async function axe(page: Page, label: string) {
	// The brand wordmark is a logotype (WCAG 1.4.3 exception), so it is excluded from the contrast check.
	const results = await new AxeBuilder({ page }).exclude('[data-logo]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
	const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
	expect(
		serious.map((v) => `${label}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`),
		label,
	).toEqual([]);
}

test('homepage: live sample charts load lazily, nav works', async ({ page }, info) => {
	const errors = trackErrors(page);
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Welcome to VisualizeX' })).toBeVisible();
	await expect(page.getByText(`© Copyright ${new Date().getFullYear()}, VisualizeX`)).toBeVisible();
	if (info.project.name === 'desktop') {
		// charts are below the fold: nothing rendered until scrolled into view
		await expect(page.getByTestId('sample-echart')).toHaveCount(0);
	}
	await page.getByRole('heading', { name: 'Featured Visualizations' }).scrollIntoViewIfNeeded();
	for (const id of ['ocean-nutrients', 'staff-attendance', 'food-industries']) {
		const card = page.getByTestId(`sample-chart-${id}`);
		await card.scrollIntoViewIfNeeded();
		await expect(card.locator('[data-state="rendered"]')).toBeVisible({ timeout: 20000 });
	}
	const broken = await page.evaluate(() => [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src));
	expect(broken).toEqual([]);

	if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Toggle navigation' }).click();
	await page.getByRole('link', { name: 'Visualizations' }).click();
	await expect(page).toHaveURL(/\/visualize\/$/);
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

test('waitlist is closed without an endpoint, and says so', async ({ page }) => {
	await page.goto('/signup/');
	await expect(page.getByTestId('waitlist-closed')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Join the waitlist' })).toBeDisabled();
});

test('legal pages show placeholders and review flags, not guesses', async ({ page }) => {
	for (const path of ['/privacy/', '/terms/']) {
		await page.goto(path);
		await expect(page.getByText('Draft, not yet in force.')).toBeVisible();
		await expect(page.locator('[data-placeholder]', { hasText: 'contact email' }).first()).toBeVisible();
		await expect(page.locator('[data-placeholder]', { hasText: 'legal entity name' }).first()).toBeVisible();
		await expect(page.locator('[data-legal-review]').first()).toBeVisible();
	}
});

test('pages never scroll sideways', async ({ page }) => {
	const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	for (const path of ['/', '/visualize/', '/signup/', '/about/', '/privacy/', '/terms/']) {
		await page.goto(path);
		expect(await overflow(), path).toBeLessThanOrEqual(1);
	}
	await upload(page, join(FIXTURES, '02-messy-numbers.csv'));
	expect(await overflow(), 'review').toBeLessThanOrEqual(1);
	await continueToChart(page);
	expect(await overflow(), 'chart').toBeLessThanOrEqual(1);
});

test('accessibility: no serious or critical axe violations', async ({ page }) => {
	for (const path of ['/', '/signup/', '/about/', '/privacy/', '/terms/', '/visualize/']) {
		await page.goto(path);
		await axe(page, path);
	}
	await upload(page, join(FIXTURES, '02-messy-numbers.csv'));
	await axe(page, 'review step');
	await continueToChart(page);
	await axe(page, 'chart step');
	await page.getByRole('tab', { name: 'Data table' }).click();
	await axe(page, 'data table');
	await upload(page, join(FIXTURES, 'excel', '30-multi-sheet.xlsx'), { pickSheet: false });
	await axe(page, 'sheet picker');
});

test('keyboard only: upload a sample, reach the chart, open export', async ({ page }, info) => {
	test.skip(info.project.name === 'mobile', 'keyboard flow is a desktop check');
	await page.goto('/visualize/');
	const sample = page.getByRole('button', { name: /Food Industries Distribution/ });
	await sample.focus();
	await page.keyboard.press('Enter');
	const cont = page.getByTestId('continue-to-chart');
	await expect(cont).toBeVisible();
	await cont.focus();
	await page.keyboard.press('Enter');
	await expect(renderedChart(page)).toBeVisible();
	await page.getByTestId('export-trigger').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('menuitem', { name: /SVG vector/ })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByTestId('chart-summary')).toContainText('Bar chart: Total employees by region');
});

test('mobile: adjust chart in the bottom sheet', async ({ page }, info) => {
	test.skip(info.project.name !== 'mobile', 'mobile only');
	const errors = trackErrors(page);
	await upload(page, join(FIXTURES, '01-clean-sales.csv'));
	await continueToChart(page);
	await page.getByTestId('open-controls').click();
	const sheet = page.getByRole('dialog', { name: 'Adjust chart' });
	await expect(sheet).toBeVisible();
	await sheet.getByRole('radio', { name: 'Bar' }).click();
	await sheet.getByRole('button', { name: 'Done' }).click();
	await expect(sheet).toBeHidden();
	await expect(renderedChart(page)).toBeVisible();
	await expect(page.getByRole('heading', { level: 2, name: /by/ })).toBeVisible();
	expect(errors).toEqual([]);
});
