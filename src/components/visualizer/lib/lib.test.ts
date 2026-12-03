import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveSampleSpec } from '@/components/charts/sampleCharts';
import { SAMPLES } from '@/config/samples';
import { prepareChart } from '@/lib/charts/prepare';
import { emptySpec } from '@/lib/charts/spec';
import { suggestCharts } from '@/lib/charts/suggest';
import { loadTable } from '@/lib/table/load';
import { loadFixture } from '@/lib/testing/fixtures';
import { chartDataTable, chartSummary, toCsv } from './chartData';
import { fileSlug } from './export';
import { sampleTable } from '@/lib/table/sample';

describe('sampleTable', () => {
	it('keeps small tables as they are', () => {
		const t = loadFixture('01-clean-sales.csv');
		expect(sampleTable(t, 2000)).toEqual({ table: t, sampled: false });
	});
	it('takes evenly spaced rows across every column', () => {
		const t = loadFixture('01-clean-sales.csv');
		const { table, sampled } = sampleTable(t, 30);
		expect(sampled).toBe(true);
		expect(table.rowCount).toBe(30);
		for (const c of table.columns) {
			expect(c.raw.length).toBe(30);
			expect(c.values.length).toBe(30);
		}
		expect(table.columns[0].raw.get(0)).toBe(t.columns[0].raw.get(0));
		expect(table.columns[0].raw.get(29)).toBe(t.columns[0].raw.get(174));
		// every suggestion still renders from the sample
		for (const s of suggestCharts(table)) expect(prepareChart(table, s.spec).ok).toBe(true);
	});
});

describe('chart data table, CSV and summary', () => {
	const t = loadFixture('01-clean-sales.csv');
	const key = (n: string) => t.columns.find((c) => c.name === n)!.key;

	it('bar -> one row per category', () => {
		const r = prepareChart(t, { ...emptySpec('bar'), x: key('region'), y: [key('units')], agg: 'sum' });
		if (!r.ok) throw new Error('expected ok');
		const dt = chartDataTable(r.data);
		expect(dt.headers).toEqual(['region', 'units']);
		expect(dt.rows.length).toBe(4);
		expect(chartSummary('Units by region', r.data)).toMatch(/^Bar chart: Units by region\. 4 categories; highest is \w+/);
		expect(toCsv(dt).split('\n')[0]).toBe('region,units');
	});

	it('csv escapes commas and quotes', () => {
		expect(toCsv({ headers: ['a'], rows: [['x, "y"']], numeric: [false] })).toBe('a\n"x, ""y"""\n');
	});

	it('pie and histogram summaries', () => {
		const pie = prepareChart(t, { ...emptySpec('pie'), x: key('product'), agg: 'count' });
		if (!pie.ok) throw new Error('expected ok');
		expect(chartDataTable(pie.data).headers).toEqual(['Slice', 'Number of rows', 'Share']);
		expect(chartSummary('Share', pie.data)).toMatch(/^Pie chart: Share\. 3 slices/);
		const hist = prepareChart(t, { ...emptySpec('histogram'), x: key('units') });
		if (!hist.ok) throw new Error('expected ok');
		expect(chartSummary('Dist', hist.data)).toMatch(/^Histogram: Dist\. \d+ bins/);
	});

	it('file names are safe slugs', () => {
		expect(fileSlug('Total Revenue by Store (GH₵)!')).toBe('total-revenue-by-store-gh');
		expect(fileSlug('???')).toBe('chart');
	});
});

describe('bundled samples', () => {
	for (const s of SAMPLES) {
		it(`${s.id}: homepage chart renders and suggestions draw`, () => {
			const bytes = new Uint8Array(readFileSync(join(__dirname, '..', '..', '..', '..', 'public', s.file)));
			const table = loadTable(bytes, { fileName: s.file, hints: { dateOrder: 'dmy' } });
			const spec = resolveSampleSpec(table, s);
			expect(spec.x).not.toBeNull();
			expect(prepareChart(table, spec).ok).toBe(true);
			for (const sug of suggestCharts(table)) expect(prepareChart(table, sug.spec).ok).toBe(true);
		});
	}
});
