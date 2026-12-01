import { expect, type Page } from '@playwright/test';

export function trackErrors(page: Page): string[] {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(`console: ${m.text()}`);
	});
	return errors;
}

export const renderedChart = (page: Page) => page.locator('[data-testid="chart"][data-state="rendered"]');

/** Upload a file on /visualize/ and wait until it is either loaded (Review step) or rejected. */
export async function upload(page: Page, file: string): Promise<'review' | 'load-error'> {
	await page.goto('/visualize/');
	await page.getByTestId('file-input').setInputFiles(file);
	const review = page.getByTestId('continue-to-chart');
	const loadError = page.getByTestId('load-error');
	await expect(review.or(loadError).first()).toBeVisible({ timeout: 60000 });
	return (await loadError.isVisible()) ? 'load-error' : 'review';
}

/** From the Review step, continue to the chart and return the outcome. */
export async function continueToChart(page: Page): Promise<'chart' | 'chart-error'> {
	await page.getByTestId('continue-to-chart').click();
	const err = page.getByTestId('chart-error');
	await expect(renderedChart(page).or(err).first()).toBeVisible({ timeout: 60000 });
	return (await err.isVisible()) ? 'chart-error' : 'chart';
}
