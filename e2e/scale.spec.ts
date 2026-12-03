/**
 * Phase 4: large files in a real browser. Needs the generated files:
 *   node scripts/bench/make-big.mjs 1000000 csv,json,parquet
 *   node scripts/make-format-fixtures.mjs --large
 * Each test logs its timings ("[scale] ...") for docs/decisions.md.
 */
import { expect, test, type Page } from '@playwright/test';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { renderedChart, trackErrors } from './helpers';

const GEN = join(__dirname, '..', 'test-data', 'generated');
const file = (name: string) => join(GEN, name);
const has = (name: string) => existsSync(file(name));

test.describe.configure({ mode: 'serial' });
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

async function openLarge(page: Page, name: string, timeout = 240000) {
	const t0 = Date.now();
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file(name));
	await expect(page.getByTestId('loading')).toBeVisible();
	await expect(page.getByTestId('continue-to-chart').or(page.getByTestId('load-error')).first()).toBeVisible({ timeout });
	const ms = Date.now() - t0;
	console.log(`[scale] ${name} (${(statSync(file(name)).size / 1024 / 1024).toFixed(0)} MB): ready to review in ${(ms / 1000).toFixed(1)} s`);
	return ms;
}

test('1M-row CSV: loads, charts say what they show, page stays responsive', async ({ page }) => {
	test.skip(!has('big-1m.csv'), 'generate big-1m.csv first');
	test.setTimeout(400000);
	const errors = trackErrors(page);
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file('big-1m.csv'));
	// the main thread keeps ticking while the worker parses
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
				}, 4000);
			}),
	);
	console.log(`[scale] worst main-thread gap while loading: ${Math.round(worstGap)} ms`);
	expect(worstGap).toBeLessThan(500);
	await expect(page.getByTestId('continue-to-chart')).toBeVisible({ timeout: 300000 });
	await expect(page.getByTestId('file-meta')).toContainText('1,000,000 rows');

	let t = Date.now();
	await page.getByTestId('continue-to-chart').click();
	await expect(renderedChart(page)).toBeVisible({ timeout: 60000 });
	console.log(`[scale] first chart on 1M rows: ${((Date.now() - t) / 1000).toFixed(1)} s`);
	await expect(page.getByTestId('chart-display')).toContainText('Summary of 1,000,000 rows');

	t = Date.now();
	await page.getByRole('radio', { name: 'Scatter' }).click();
	await expect(page.getByTestId('chart-display')).toHaveAttribute('data-kind', 'sampled', { timeout: 60000 });
	await expect(page.getByTestId('chart-display')).toContainText('random sample of 20,000 of 1,000,000 points');
	await expect(renderedChart(page)).toBeVisible({ timeout: 60000 });
	console.log(`[scale] scatter (sampled) on 1M rows: ${((Date.now() - t) / 1000).toFixed(1)} s`);

	t = Date.now();
	await page.getByRole('radio', { name: 'Line' }).click();
	await page.getByLabel('Combine rows with the same x').selectOption('none');
	await expect(page.getByTestId('chart-display')).toHaveAttribute('data-kind', 'simplified', { timeout: 60000 });
	console.log(`[scale] raw line (simplified) on 1M rows: ${((Date.now() - t) / 1000).toFixed(1)} s`);
	await page.getByRole('tab', { name: 'Data table' }).click();
	await expect(page.getByTestId('chart-data-table')).toContainText('points drawn, not all');
	expect(errors).toEqual([]);
});

test('a device without enough memory is refused before reading, without crashing', async ({ page }) => {
	test.skip(!has('big-1m.csv'), 'generate big-1m.csv first');
	// Simulate a low-memory phone: the browser reports 0.25 GB of device memory.
	await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { get: () => 0.25 }));
	const t0 = Date.now();
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file('big-1m.csv'));
	const err = page.getByTestId('load-error');
	await expect(err).toBeVisible({ timeout: 20000 });
	console.log(`[scale] refusal shown after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
	await expect(err).toContainText('too large for this device');
	await expect(err).toContainText('nothing crashed');
	await expect(err).toContainText('What you can do:');
	// the page still works
	await page.getByRole('button', { name: 'Use a sample instead' }).click();
	await expect(page.getByTestId('continue-to-chart')).toBeVisible();
});

test('large workbook: honest progress (no fake percentage) with an estimate', async ({ page }) => {
	test.skip(!has('large-200k.xlsx'), 'generate large-200k.xlsx first');
	test.setTimeout(300000);
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file('large-200k.xlsx'));
	const detail = page.getByTestId('loading-detail');
	await expect(detail).toContainText("progress can't be shown here", { timeout: 30000 });
	await expect(detail).toContainText('usually take about');
	await expect(page.getByTestId('loading').getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'In progress');
	const ms = await (async () => {
		const t = Date.now();
		await expect(page.getByTestId('continue-to-chart')).toBeVisible({ timeout: 240000 });
		return Date.now() - t;
	})();
	console.log(`[scale] large-200k.xlsx: parse+profile after progress shown ${(ms / 1000).toFixed(1)} s`);
});

test('small files stay fast (worker round-trips add no noticeable delay)', async ({ page }) => {
	const times: number[] = [];
	for (let i = 0; i < 3; i++) {
		await page.goto('/visualize/');
		const t = Date.now();
		await page.getByTestId('file-input').setInputFiles(join(__dirname, '..', 'test-data', 'fixtures', '01-clean-sales.csv'));
		await expect(page.getByTestId('continue-to-chart')).toBeVisible();
		await page.getByTestId('continue-to-chart').click();
		await expect(renderedChart(page)).toBeVisible();
		times.push(Date.now() - t);
	}
	times.sort((a, b) => a - b);
	console.log(`[scale] small CSV (180 rows) from file to drawn chart: median ${times[1]} ms (${times.join(', ')})`);
	expect(times[1]).toBeLessThan(3000);
});

test('3M-row CSV loads and charts', async ({ page }) => {
	test.skip(!has('big-3m.csv'), 'generate with: node scripts/bench/make-big.mjs 3000000 csv');
	test.setTimeout(600000);
	const errors = trackErrors(page);
	await openLarge(page, 'big-3m.csv', 500000);
	await expect(page.getByTestId('file-meta')).toContainText('3,000,000 rows');
	const t = Date.now();
	await page.getByTestId('continue-to-chart').click();
	await expect(renderedChart(page)).toBeVisible({ timeout: 120000 });
	console.log(`[scale] first chart on 3M rows: ${((Date.now() - t) / 1000).toFixed(1)} s`);
	const t2 = Date.now();
	await page.getByRole('radio', { name: 'Histogram' }).click();
	await expect(page.getByTestId('chart-display')).toContainText('Summary of 3,000,000 rows', { timeout: 120000 });
	console.log(`[scale] histogram on 3M rows: ${((Date.now() - t2) / 1000).toFixed(1)} s`);
	expect(errors).toEqual([]);
});

for (const name of ['big-1m.parquet', 'big-1m.json']) {
	test(`${name} loads`, async ({ page }) => {
		test.skip(!has(name), `generate ${name} first`);
		test.setTimeout(400000);
		await openLarge(page, name, 360000);
		await expect(page.getByTestId('load-error')).toHaveCount(0);
		await expect(page.getByTestId('file-meta')).toContainText('1,000,000 rows');
		await page.getByTestId('continue-to-chart').click();
		await expect(renderedChart(page)).toBeVisible({ timeout: 60000 });
	});
}
