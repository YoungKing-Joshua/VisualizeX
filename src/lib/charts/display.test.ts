import { describe, expect, it } from 'vitest';
import { loadFixture } from '@/lib/testing/fixtures';
import { fitForDisplay, lttb, MAX_LINE_POINTS, MAX_SCATTER_POINTS, sampleIndexes } from './display';
import { prepareChart, type CartesianData, type Prepared } from './prepare';
import { emptySpec, type ChartSpec } from './spec';

describe('lttb', () => {
	it('keeps endpoints and the extremes of a spiky series', () => {
		const data: [number, number][] = Array.from({ length: 10000 }, (_, i) => [i, i === 5000 ? 1000 : Math.sin(i / 100)]);
		const out = lttb(data, 500);
		expect(out.length).toBe(500);
		expect(out[0]).toEqual(data[0]);
		expect(out[499]).toEqual(data[9999]);
		expect(out.some(([, y]) => y === 1000)).toBe(true); // the spike survives
		expect(out.every((p, i) => i === 0 || p[0] > out[i - 1][0])).toBe(true);
	});
	it('leaves short series alone', () => {
		const d: [number, number][] = [[0, 1], [1, 2], [2, 3]];
		expect(lttb(d, 2000)).toBe(d);
	});
});

describe('sampleIndexes', () => {
	it('is deterministic, sorted, unique and the right size', () => {
		const a = sampleIndexes(1_000_000, 20000, 7);
		const b = sampleIndexes(1_000_000, 20000, 7);
		expect(a).toEqual(b);
		expect(a.length).toBe(20000);
		expect(new Set(a).size).toBe(20000);
		expect(a.every((v, i) => i === 0 || v > a[i - 1])).toBe(true);
	});
});

describe('fitForDisplay', () => {
	const sales = loadFixture('01-clean-sales.csv');
	const key = (n: string) => sales.columns.find((c) => c.name === n)!.key;
	const spec = (s: Partial<ChartSpec> & Pick<ChartSpec, 'kind'>): ChartSpec => ({ ...emptySpec(s.kind), ...s });

	it('labels summaries with the number of rows', () => {
		const sp = spec({ kind: 'bar', x: key('region'), y: [key('revenue')], agg: 'sum' });
		const r = fitForDisplay(prepareChart(sales, sp), sp, sales.rowCount);
		expect(r.ok && r.display.kind).toBe('aggregated');
		if (r.ok) expect(r.display.message).toMatch(/^Summary of 180 rows: each bar is the sum/);
	});

	it('small raw charts show every row', () => {
		const sp = spec({ kind: 'scatter', x: key('units'), y: [key('revenue')] });
		const r = fitForDisplay(prepareChart(sales, sp), sp, sales.rowCount);
		expect(r.ok && r.display.kind).toBe('all');
	});

	const bigLine = (n: number, series = 1): Prepared => ({
		ok: true,
		warnings: [],
		notes: [],
		data: {
			kind: 'cartesian',
			chart: 'line',
			x: { type: 'value' },
			xLabel: 'x',
			yLabel: 'y',
			series: Array.from({ length: series }, (_, s) => ({ name: `s${s}`, data: Array.from({ length: n }, (_, i) => [i, Math.sin(i / 50) + s] as [number, number]) })),
			pointCount: n * series,
		},
	});

	it('simplifies long lines and says so', () => {
		const sp = spec({ kind: 'line', agg: 'none' });
		const r = fitForDisplay(bigLine(1_000_00, 2), sp, 200000);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.display.kind).toBe('simplified');
		const d = r.data as CartesianData;
		expect(d.series.every((s) => s.data.length === MAX_LINE_POINTS)).toBe(true);
		expect(r.display.message).toMatch(/4,000 of 200,000 points/);
	});

	it('samples big scatter plots, keeping each series', () => {
		const p = bigLine(60000, 3);
		if (p.ok && p.data.kind === 'cartesian') p.data.chart = 'scatter';
		const sp = spec({ kind: 'scatter' });
		const r = fitForDisplay(p, sp, 180000);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.display.kind).toBe('sampled');
		const d = r.data as CartesianData;
		expect(d.series.reduce((a, s) => a + s.data.length, 0)).toBe(MAX_SCATTER_POINTS);
		expect(d.series.every((s) => s.data.length > MAX_SCATTER_POINTS / 3 - 500)).toBe(true);
		expect(r.display.message).toMatch(/random sample of 20,000 of 180,000 points/);
	});

	it('passes errors through', () => {
		const sp = spec({ kind: 'line' });
		const r = fitForDisplay(prepareChart(sales, sp), sp, sales.rowCount);
		expect(r.ok).toBe(false);
	});
});
