import { describe, expect, it } from 'vitest';
import { applySettings } from '@/lib/table/build';
import { loadFixture } from '@/lib/testing/fixtures';
import type { Table } from '@/lib/table/types';
import { buildOption } from './option';
import { histogramBins, prepareChart, type CartesianData, type PieData } from './prepare';
import { emptySpec, type ChartSpec } from './spec';
import { specForKind, suggestCharts } from './suggest';
import { truncate, autoUnit, formatTime } from './time';

const key = (t: Table, name: string) => t.columns.find((c) => c.name === name)!.key;
const spec = (s: Partial<ChartSpec> & Pick<ChartSpec, 'kind'>): ChartSpec => ({ ...emptySpec(s.kind), ...s });

describe('time helpers', () => {
	it('truncates in UTC', () => {
		const t = Date.UTC(2024, 4, 15, 13, 45);
		expect(truncate(t, 'day')).toBe(Date.UTC(2024, 4, 15));
		expect(truncate(t, 'week')).toBe(Date.UTC(2024, 4, 13)); // Monday
		expect(truncate(t, 'month')).toBe(Date.UTC(2024, 4, 1));
		expect(truncate(t, 'quarter')).toBe(Date.UTC(2024, 3, 1));
		expect(truncate(t, 'year')).toBe(Date.UTC(2024, 0, 1));
		expect(formatTime(Date.UTC(2024, 3, 1), 'quarter')).toBe('2024 Q2');
	});
	it('auto unit keeps bucket count under target', () => {
		const days = Array.from({ length: 400 }, (_, i) => Date.UTC(2024, 0, 1 + i));
		expect(autoUnit(days, 40)).toBe('month');
		expect(autoUnit(days.slice(0, 30), 40)).toBe('none');
	});
});

describe('histogramBins', () => {
	it('covers every value with nice edges', () => {
		const vals = Array.from({ length: 100 }, (_, i) => i * 1.3);
		const bins = histogramBins(vals, 10);
		expect(bins.reduce((a, b) => a + b.count, 0)).toBe(100);
		expect(bins[0].x0).toBeLessThanOrEqual(0);
		expect(bins[bins.length - 1].x1).toBeGreaterThanOrEqual(128.7);
	});
	it('automatic bin count grows with data (Freedman-Diaconis), not shrinks', () => {
		// 10,000 values spread evenly over 0-100: FD gives ~22 bins (the Phase 1 formula gave the 5-bin minimum).
		const vals = Array.from({ length: 10000 }, (_, i) => (i * 100) / 9999);
		const bins = histogramBins(vals, null);
		expect(bins.length).toBeGreaterThanOrEqual(15);
		expect(bins.length).toBeLessThanOrEqual(60);
		expect(bins.reduce((a, b) => a + b.count, 0)).toBe(10000);
	});
	it('handles a constant column', () => {
		expect(histogramBins([5, 5, 5], null)).toEqual([{ x0: 4.5, x1: 5.5, count: 3 }]);
	});
});

describe('prepareChart', () => {
	const sales = loadFixture('01-clean-sales.csv');

	it('bar: sums per category, sorted by value', () => {
		const r = prepareChart(sales, spec({ kind: 'bar', x: key(sales, 'region'), y: [key(sales, 'revenue')], agg: 'sum' }));
		expect(r.ok).toBe(true);
		const d = (r as { data: CartesianData }).data;
		expect(d.x.type).toBe('category');
		const values = d.series[0].data as number[];
		expect([...values].sort((a, b) => b - a)).toEqual(values);
		const total = Array.from(sales.columns.find((c) => c.name === 'revenue')!.values as Float64Array).reduce((a, b) => a + b, 0);
		expect(values.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 6);
		expect(d.yLabel).toBe('Sum of revenue');
	});

	it('bar: counts rows when no value column', () => {
		const r = prepareChart(sales, spec({ kind: 'bar', x: key(sales, 'product'), agg: 'count' }));
		const d = (r as { data: CartesianData }).data;
		expect((d.series[0].data as number[]).reduce((a, b) => a + b, 0)).toBe(180);
	});

	it('bar: 90 days bucket by week automatically; month on request', () => {
		const auto = prepareChart(sales, spec({ kind: 'bar', x: key(sales, 'date'), y: [key(sales, 'units')], agg: 'sum', timeUnit: 'auto' }));
		const a = (auto as { data: CartesianData }).data;
		expect(a.x.type === 'category' && a.x.categories[0]).toBe('Week of 1 Jan 2024');
		const month = prepareChart(sales, spec({ kind: 'bar', x: key(sales, 'date'), y: [key(sales, 'units')], agg: 'sum', timeUnit: 'month' }));
		expect((month as { data: CartesianData }).data.x).toEqual({ type: 'category', categories: ['Jan 2024', 'Feb 2024', 'Mar 2024'] });
	});

	it('bar: split by colour', () => {
		const r = prepareChart(sales, spec({ kind: 'bar', x: key(sales, 'region'), y: [key(sales, 'units')], color: key(sales, 'product'), agg: 'sum' }));
		expect((r as { data: CartesianData }).data.series.map((s) => s.name).sort()).toEqual(['Gadget', 'Gizmo', 'Widget']);
	});

	it('line: aggregates duplicate dates and sorts by x', () => {
		const r = prepareChart(sales, spec({ kind: 'line', x: key(sales, 'date'), y: [key(sales, 'units')], agg: 'sum', timeUnit: 'none' }));
		const d = (r as { data: CartesianData }).data;
		const pts = d.series[0].data as [number, number][];
		expect(pts.length).toBe(90);
		expect(pts.every((p, i) => i === 0 || p[0] > pts[i - 1][0])).toBe(true);
	});

	it('line without aggregation warns about duplicate x values', () => {
		const r = prepareChart(sales, spec({ kind: 'line', x: key(sales, 'date'), y: [key(sales, 'units')], agg: 'none' }));
		expect(r.ok).toBe(true);
		expect(r.warnings.some((w) => /more than once/.test(w.message))).toBe(true);
	});

	it('rejects a category column on a numeric axis, with a fix', () => {
		const r = prepareChart(sales, spec({ kind: 'scatter', x: key(sales, 'region'), y: [key(sales, 'units')] }));
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.errors[0].message).toMatch(/"region" is a category column/);
			expect(r.errors[0].fix).toBeTruthy();
		}
	});

	it('explains missing required roles', () => {
		const r = prepareChart(sales, spec({ kind: 'line' }));
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.errors.map((e) => e.message).join(' ')).toMatch(/Choose a column/);
	});

	it('explains when the file has no suitable column at all', () => {
		const text = loadFixture('11-text-only.csv');
		const r = prepareChart(text, spec({ kind: 'histogram' }));
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.errors[0].message).toMatch(/this file has none/);
	});

	it('pie refuses negative values', () => {
		const t = loadFixture('19-negatives.csv');
		const r = prepareChart(t, spec({ kind: 'pie', x: key(t, 'account'), y: [key(t, 'balance')], agg: 'sum' }));
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.errors[0].message).toMatch(/negative/);
	});

	it('pie folds small slices into Other', () => {
		const t = loadFixture('18-years-pipe-many-categories.csv');
		const r = prepareChart(t, spec({ kind: 'pie', x: key(t, 'country'), y: [key(t, 'value')], agg: 'sum' }));
		const d = (r as { data: PieData }).data;
		expect(d.slices.length).toBe(10);
		expect(d.slices[9].name).toMatch(/^Other/);
	});

	it('bar caps very many categories with a note', () => {
		const t = loadFixture('18-years-pipe-many-categories.csv');
		const r = prepareChart(t, spec({ kind: 'bar', x: key(t, 'country'), y: [key(t, 'value')], agg: 'sum' }));
		expect(r.ok).toBe(true);
		if (r.ok) expect(r.notes.join(' ')).toMatch(/75 categories/);
	});

	it('warns about values that could not be read', () => {
		const t = loadFixture('02-messy-numbers.csv');
		const r = prepareChart(t, spec({ kind: 'bar', x: key(t, 'Store'), y: [key(t, 'Staff')], agg: 'sum' }));
		expect(r.ok).toBe(true);
		expect(r.warnings[0].message).toMatch(/approx 10/);
	});

	it('explains a column with no readable values after a bad override', () => {
		const t = loadFixture('01-clean-sales.csv');
		const i = t.columns.findIndex((c) => c.name === 'region');
		t.columns[i] = applySettings(t.columns[i], { type: 'number' });
		const r = prepareChart(t, spec({ kind: 'histogram', x: t.columns[i].key }));
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.errors[0].message).toMatch(/no values that can be read as numbers/);
	});
});

describe('suggestions', () => {
	it('suggests a time series first for date + number data', () => {
		const s = suggestCharts(loadFixture('01-clean-sales.csv'));
		expect(s[0].spec.kind).toBe('line');
		expect(s.map((x) => x.spec.kind)).toEqual(expect.arrayContaining(['bar', 'scatter', 'pie', 'histogram']));
	});
	it('prefers columns in file order and never suggests a pie of negative values', () => {
		const t = loadFixture('02-messy-numbers.csv');
		const s = suggestCharts(t);
		const bar = s.find((x) => x.spec.kind === 'bar')!;
		expect(bar.spec.y).toEqual([key(t, 'Revenue')]);
		for (const x of s) expect(prepareChart(t, x.spec).ok).toBe(true);
	});
	it('falls back to counts for category-only data', () => {
		const t = loadFixture('16-ids-codes-booleans.csv');
		expect(suggestCharts(t).length).toBeGreaterThan(0);
	});
	it('specForKind keeps valid selections and fills the rest', () => {
		const t = loadFixture('01-clean-sales.csv');
		const bar = spec({ kind: 'bar', x: key(t, 'region'), y: [key(t, 'units')], agg: 'sum' });
		const scatter = specForKind(t, 'scatter', bar);
		expect(scatter.x).not.toBe(key(t, 'region')); // region is invalid for scatter x
		expect(scatter.y).toEqual([key(t, 'units')]);
		expect(prepareChart(t, scatter).ok).toBe(true);
	});
});

describe('buildOption', () => {
	it('never uses two y-axes and sets UTC', () => {
		const t = loadFixture('01-clean-sales.csv');
		for (const s of suggestCharts(t)) {
			const r = prepareChart(t, s.spec);
			expect(r.ok).toBe(true);
			if (!r.ok) continue;
			const o = buildOption(r.data) as { yAxis?: unknown; useUTC: boolean };
			expect(Array.isArray(o.yAxis)).toBe(false);
			expect(o.useUTC).toBe(true);
		}
	});
});
