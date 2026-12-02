import { expect, test } from '@playwright/test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { continueToChart, renderedChart, trackErrors, upload } from './helpers';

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

test.describe('every file in /test-data charts or explains itself', () => {
	for (const file of testFiles()) {
		test(relative(TEST_DATA, file), async ({ page }) => {
			const errors = trackErrors(page);
			const loaded = await upload(page, file);
			if (loaded === 'load-error') {
				const box = page.getByTestId('load-error');
				await expect(box.locator('h2')).not.toBeEmpty();
				await expect(box).toContainText('What you can do:');
				expect(errors).toEqual([]);
				return;
			}
			await expect(page.getByTestId('column-card').first()).toBeVisible();
			const noSuggestions = await page.getByTestId('no-suggestions').isVisible();
			const result = await continueToChart(page);
			if (result === 'chart-error') {
				expect(noSuggestions, 'a suggested chart failed to draw').toBe(true);
				expect((await page.getByTestId('chart-error').innerText()).length).toBeGreaterThan(20);
			} else {
				await expect(page.locator('[data-testid="chart"] canvas').first()).toBeVisible();
			}
			// controls stay on screen after plotting
			await expect(page.getByRole('radiogroup', { name: 'Chart type' })).toBeVisible();
			expect(errors).toEqual([]);
		});
	}
});

test('iterate: chart types, column override, file settings, rows', async ({ page }) => {
	const errors = trackErrors(page);
	await upload(page, join(TEST_DATA, 'fixtures', '01-clean-sales.csv'));
	await continueToChart(page);

	for (const kind of ['Bar', 'Line', 'Scatter', 'Pie', 'Histogram']) {
		await page.getByRole('radio', { name: kind }).click();
		await expect(renderedChart(page)).toBeVisible();
		await expect(page.getByTestId('chart-error')).toHaveCount(0);
	}

	// Histogram of "units" -> make "units" a category in Review: the chart explains instead of going blank.
	await page.getByLabel('Values', { exact: true }).selectOption({ label: 'units' });
	await expect(page.getByRole('heading', { name: 'Distribution of units' })).toBeVisible();
	await page.getByRole('button', { name: 'Review columns' }).click();
	await page.getByLabel('Type of units').selectOption('category');
	await page.getByRole('button', { name: 'Build chart' }).click();
	await expect(page.getByTestId('chart-error')).toContainText('units');
	await page.getByTestId('chart-error').getByRole('button', { name: 'Review columns' }).click();
	await page.getByRole('button', { name: 'Undo change' }).click();
	await page.getByRole('button', { name: 'Build chart' }).click();
	await expect(renderedChart(page)).toBeVisible();

	// Custom title
	await page.getByLabel('Chart title').fill('Units sold');
	await expect(page.getByRole('heading', { name: 'Units sold' })).toBeVisible();

	// Data table tab
	await page.getByRole('tab', { name: 'Data table' }).click();
	await expect(page.getByTestId('chart-data-table')).toContainText('Number of rows');

	// Re-read with a wrong delimiter -> single-column warning; then fix it.
	await page.getByRole('button', { name: 'File settings' }).click();
	await page.getByLabel('Values are separated by').selectOption(';');
	await expect(page.getByTestId('file-warnings')).toContainText('Only one column');
	await page.getByRole('button', { name: 'File settings' }).click();
	await page.getByLabel('Values are separated by').selectOption(',');
	await expect(page.getByTestId('column-card')).toHaveCount(5);

	// Rows preview
	await page.keyboard.press('Escape');
	await page.getByRole('tab', { name: 'Rows' }).click();
	await expect(page.getByTestId('data-preview')).toContainText('2024-01-01');
	expect(errors).toEqual([]);
});

test('workbook: pick a sheet, chart it, switch sheets', async ({ page }) => {
	const errors = trackErrors(page);
	expect(await upload(page, join(TEST_DATA, 'fixtures', 'excel', '30-multi-sheet.xlsx'), { pickSheet: false })).toBe('sheets');
	const options = page.getByTestId('sheet-option');
	// match on the sheet name (its title attribute), not on preview text
	const sheetOpt = (name: string) => options.filter({ has: page.locator(`span[title="${name}"]`) });
	await expect(options).toHaveCount(5);
	await expect(sheetOpt('Empty')).toBeDisabled();
	await expect(sheetOpt('Lookup')).toContainText('Hidden');
	await sheetOpt('Sales').click();

	await expect(page.getByTestId('file-meta')).toContainText('Sheet: Sales');
	await expect(page.getByTestId('file-meta')).toContainText('Excel (.xlsx)');
	await expect(page.getByTestId('file-warnings')).toContainText('merged cell');
	await expect(page.getByTestId('column-card')).toHaveCount(7);
	await continueToChart(page);

	await page.getByRole('button', { name: 'Change sheet' }).click();
	await expect(sheetOpt('Sales')).toContainText('Open now');
	await sheetOpt('Targets').click();
	await expect(page.getByTestId('file-meta')).toContainText('Sheet: Targets');
	await continueToChart(page);
	expect(errors).toEqual([]);
});

test('JSON with nested records goes straight to Review', async ({ page }) => {
	const errors = trackErrors(page);
	expect(await upload(page, join(TEST_DATA, 'fixtures', 'json', '51-wrapped.json'))).toBe('review');
	await expect(page.getByTestId('file-meta')).toContainText('Records at data.items');
	await expect(page.getByRole('button', { name: 'File settings' })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'address.city' })).toBeVisible();
	await continueToChart(page);
	expect(errors).toEqual([]);
});

test('JSON syntax errors read cleanly in the browser (no raw snippet)', async ({ page }) => {
	expect(await upload(page, join(TEST_DATA, 'fixtures', 'json', '56-syntax-error.json'))).toBe('load-error');
	const box = page.getByTestId('load-error');
	await expect(box).toContainText('near line 3');
	await expect(box).toContainText('comma just before a closing bracket');
	await expect(box).not.toContainText('"b"');
});

test('export PNG, SVG and CSV', async ({ page }) => {
	await upload(page, join(TEST_DATA, 'fixtures', '02-messy-numbers.csv'));
	await continueToChart(page);
	const title = (await page.locator('#chart-title').innerText()).trim();

	for (const [item, ext] of [
		['SVG vector', 'svg'],
		['PNG image', 'png'],
		['Chart data (CSV)', 'csv'],
	] as const) {
		await page.getByTestId('export-trigger').click();
		const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: new RegExp(item.replace(/[()]/g, '\\$&')) }).click()]);
		expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${ext}$`));
		const path = await download.path();
		const buf = readFileSync(path!);
		if (ext === 'svg') {
			const svg = buf.toString('utf8');
			expect(svg).toContain('<svg');
			expect(svg).toContain(title);
		}
		if (ext === 'png') {
			expect(buf.subarray(1, 4).toString()).toBe('PNG');
			expect(buf.length).toBeGreaterThan(10000);
		}
		if (ext === 'csv') expect(buf.toString('utf8')).toContain('Cape Coast');
	}
});

test('samples open from the upload screen and from a link', async ({ page }) => {
	const errors = trackErrors(page);
	await page.goto('/visualize/');
	await page.getByRole('button', { name: /Staff Record Attendance/ }).click();
	await expect(page.getByTestId('file-name')).toHaveText('staff-attendance.csv');
	await continueToChart(page);
	await page.goto('/visualize/?sample=food-industries');
	await expect(page.getByTestId('file-name')).toHaveText('food-industries.csv');
	expect(errors).toEqual([]);
});

test('large file loads without freezing the page; previews use sampled rows', async ({ page }) => {
	const file = join(TEST_DATA, 'generated', 'large-500k.csv');
	test.skip(!existsSync(file), 'run "node scripts/make-fixtures.mjs --large" first');
	test.setTimeout(180000);
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file);
	await expect(page.getByTestId('loading')).toBeVisible();
	const worstGap = await page.evaluate(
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
	expect(worstGap).toBeLessThan(500);
	await expect(page.getByTestId('continue-to-chart')).toBeVisible({ timeout: 150000 });
	await expect(page.getByText(/Previews use 2,000 sampled rows/)).toBeVisible();
	await continueToChart(page);
});
