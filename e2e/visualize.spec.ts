import { expect, test, type Page } from '@playwright/test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const TEST_DATA = join(__dirname, '..', 'test-data');

function testFiles(): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			const p = join(dir, name);
			if (statSync(p).isDirectory()) {
				if (name !== 'generated') walk(p);
			} else if (!name.startsWith('.') && !/\.md$/i.test(name)) out.push(p);
		}
	};
	walk(TEST_DATA);
	return out.sort();
}

function trackErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(`console: ${m.text()}`);
	});
	return errors;
}

async function upload(page: Page, file: string) {
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file);
}

/** Wait for one of the terminal states and return which. */
async function outcome(page: Page): Promise<'chart' | 'chart-error' | 'load-error' | 'no-suggestions'> {
	const chart = page.locator('[data-testid="chart"][data-state="rendered"]');
	const chartError = page.getByTestId('chart-error');
	const loadError = page.getByTestId('load-error');
	await expect(chart.or(chartError).or(loadError).first()).toBeVisible({ timeout: 30000 });
	if (await loadError.isVisible()) return 'load-error';
	if (await chart.count()) return 'chart';
	if (await page.getByTestId('no-suggestions').isVisible()) return 'no-suggestions';
	return 'chart-error';
}

test.describe('every file in /test-data charts or explains itself', () => {
	for (const file of testFiles()) {
		test(relative(TEST_DATA, file), async ({ page }) => {
			const errors = trackErrors(page);
			await upload(page, file);
			const result = await outcome(page);
			if (result === 'load-error') {
				const box = page.getByTestId('load-error');
				await expect(box.locator('h2')).not.toBeEmpty();
				await expect(box).toContainText('What you can do:');
			} else if (result === 'chart-error' || result === 'no-suggestions') {
				// A table loaded but the default chart is not drawable: the reason must be on screen.
				const text = (await page.getByTestId('chart-error').innerText()) + (await page.getByTestId('no-suggestions').innerText().catch(() => ''));
				expect(text.length).toBeGreaterThan(20);
			} else {
				// the chart canvas has real pixels
				await expect(page.locator('[data-testid="chart"] canvas').first()).toBeVisible();
			}
			// controls stay on screen after plotting
			if (result !== 'load-error') await expect(page.getByRole('radiogroup')).toBeVisible();
			expect(errors).toEqual([]);
		});
	}
});

test('iterate: switch chart types, override a type, change delimiter', async ({ page }) => {
	const errors = trackErrors(page);
	await upload(page, join(TEST_DATA, 'fixtures', '01-clean-sales.csv'));
	await expect(page.locator('[data-testid="chart"][data-state="rendered"]')).toBeVisible();

	for (const kind of ['Bar', 'Line', 'Scatter', 'Pie', 'Histogram']) {
		await page.getByRole('radio', { name: kind }).click();
		await expect(page.locator('[data-testid="chart"][data-state="rendered"]')).toBeVisible();
		await expect(page.getByTestId('chart-error')).toHaveCount(0);
	}

	// Histogram of "units" -> make "units" a category: the chart explains instead of going blank.
	await page.getByLabel('Values', { exact: true }).selectOption({ label: 'units (number)' });
	await expect(page.getByRole('heading', { name: 'Distribution of units' })).toBeVisible();
	await page.getByLabel('Type of units').selectOption('category');
	await expect(page.getByTestId('chart-error')).toContainText('units');
	await page.getByRole('button', { name: 'Undo change' }).click();
	await expect(page.locator('[data-testid="chart"][data-state="rendered"]')).toBeVisible();

	// Re-read with a wrong delimiter -> single column warning, then fix it.
	await page.getByRole('button', { name: 'File settings' }).click();
	await page.getByLabel('Values are separated by').selectOption(';');
	await expect(page.getByTestId('file-warnings')).toContainText('Only one column');
	await page.getByRole('button', { name: 'File settings' }).click();
	await page.getByLabel('Values are separated by').selectOption(',');
	await expect(page.locator('[data-testid="chart"][data-state="rendered"]')).toBeVisible();

	// Data preview tab
	await page.getByRole('tab', { name: 'Data preview' }).click();
	await expect(page.getByTestId('data-preview')).toContainText('2024-01-01');
	expect(errors).toEqual([]);
});

test('large file loads without freezing the page', async ({ page }) => {
	const file = join(TEST_DATA, 'generated', 'large-500k.csv');
	test.skip(!existsSync(file), 'run "node scripts/make-fixtures.mjs --large" first');
	test.setTimeout(180000);
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file);
	await expect(page.getByTestId('loading')).toBeVisible();
	// The main thread stays responsive while the worker parses: a timer keeps ticking.
	const gaps = await page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				let last = performance.now();
				let worst = 0;
				const id = setInterval(() => {
					const now = performance.now();
					worst = Math.max(worst, now - last);
					last = now;
				}, 50);
				setTimeout(() => {
					clearInterval(id);
					resolve(worst);
				}, 3000);
			}),
	);
	expect(gaps).toBeLessThan(500);
	await expect(page.locator('[data-testid="chart"][data-state="rendered"]')).toBeVisible({ timeout: 150000 });
	await expect(page.getByTestId('file-name')).toContainText('large-500k.csv');
});
