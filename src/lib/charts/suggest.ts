/** Suggest sensible charts for a table, and fill sensible defaults when the user picks a chart type. */

import { prefersMean } from '@/lib/profile/profile';
import type { ColumnShape as Column, TableShape as Table } from '@/lib/table/types';
import { CHARTS, columnFits, emptySpec, findColumn, type Aggregation, type ChartKind, type ChartSpec } from './spec';

export interface Suggestion {
	spec: ChartSpec;
	title: string;
	why: string;
}

function usable(c: Column): boolean {
	return c.profile.missing < c.profile.rows && c.invalid < c.profile.rows - c.profile.missing;
}

/** Number columns in file order; columns with many gaps (over 20%) go last. */
function measures(table: Table): Column[] {
	const gappy = (c: Column) => (c.profile.missing + c.invalid > c.profile.rows * 0.2 ? 1 : 0);
	return table.columns.filter((c) => c.settings.type === 'number' && usable(c)).sort((a, b) => gappy(a) - gappy(b));
}

/** Uses the column's minimum (the page has no values); falls back to scanning values when present. */
function hasNegative(c: Column & { values?: unknown }): boolean {
	if (c.min !== undefined) return c.min < 0;
	const v = c.values;
	if (!(v instanceof Float64Array)) return false;
	for (let i = 0; i < v.length; i++) if (v[i] < 0) return true;
	return false;
}

function categories(table: Table, maxDistinct = 60): Column[] {
	return table.columns
		.filter((c) => (c.settings.type === 'category' || c.settings.type === 'boolean') && c.profile.distinct >= 2 && c.profile.distinct <= maxDistinct)
		.sort((a, b) => a.profile.distinct - b.profile.distinct);
}

function dates(table: Table): Column[] {
	return table.columns.filter((c) => c.settings.type === 'date' && usable(c) && c.profile.distinct >= 2);
}

function hasDuplicates(c: Column): boolean {
	return c.profile.distinct < c.profile.rows - c.profile.missing;
}

export function defaultAgg(kind: ChartKind, x: Column | undefined, y: Column | undefined): Aggregation {
	if (kind === 'scatter') return 'none';
	if (kind === 'histogram') return 'count';
	if (kind === 'pie') return y ? 'sum' : 'count';
	if (!y) return 'count';
	if (kind === 'line' && x && !hasDuplicates(x)) return 'none';
	return prefersMean(y.name, y.profile) ? 'mean' : 'sum';
}

function aggWord(agg: Aggregation): string {
	return agg === 'mean' ? 'Average' : agg === 'count' ? 'Count of' : agg === 'none' ? '' : 'Total';
}

export function suggestCharts(table: Table): Suggestion[] {
	const out: Suggestion[] = [];
	const m = measures(table);
	const cats = categories(table);
	const ds = dates(table);

	if (ds.length && m.length) {
		const x = ds[0];
		const y = m[0];
		const agg = defaultAgg('line', x, y);
		out.push({
			spec: { ...emptySpec('line'), x: x.key, y: [y.key], agg, timeUnit: agg === 'none' ? 'none' : 'auto' },
			title: `${aggWord(agg)} ${y.name} over ${x.name}`.trim(),
			why: 'A date column and a number column: a line shows the trend over time.',
		});
	}
	if (cats.length && m.length) {
		const x = cats[0];
		const y = m[0];
		const agg = defaultAgg('bar', x, y);
		out.push({
			spec: { ...emptySpec('bar'), x: x.key, y: [y.key], agg },
			title: `${aggWord(agg)} ${y.name} by ${x.name}`,
			why: 'A category and a number column: bars compare the categories.',
		});
	}
	if (m.length >= 2) {
		out.push({
			spec: { ...emptySpec('scatter'), x: m[0].key, y: [m[1].key], agg: 'none' },
			title: `${m[1].name} vs ${m[0].name}`,
			why: 'Two number columns: a scatter plot shows whether they move together.',
		});
	}
	const smallCat = cats.find((c) => c.profile.distinct <= 8);
	if (smallCat) {
		// pie slices must be positive parts of a whole
		const y = m.find((c) => !hasNegative(c));
		out.push({
			spec: { ...emptySpec('pie'), x: smallCat.key, y: y ? [y.key] : [], agg: y ? 'sum' : 'count' },
			title: y ? `Share of ${y.name} by ${smallCat.name}` : `Share of rows by ${smallCat.name}`,
			why: `"${smallCat.name}" has only ${smallCat.profile.distinct} values, which suits a pie chart.`,
		});
	}
	if (m.length) {
		out.push({
			spec: { ...emptySpec('histogram'), x: m[0].key, agg: 'count' },
			title: `Distribution of ${m[0].name}`,
			why: 'A histogram shows which values are common and which are rare.',
		});
	}
	if (cats.length && !m.length) {
		out.push({
			spec: { ...emptySpec('bar'), x: cats[0].key, agg: 'count' },
			title: `Rows per ${cats[0].name}`,
			why: 'No number columns, so the chart counts rows in each category.',
		});
	}
	if (ds.length && !m.length) {
		out.push({
			spec: { ...emptySpec('bar'), x: ds[0].key, agg: 'count', timeUnit: 'auto' },
			title: `Rows per period of ${ds[0].name}`,
			why: 'No number columns, so the chart counts rows over time.',
		});
	}
	return out.slice(0, 5);
}

/** Human title for the current chart, e.g. "Sum of revenue by region". */
export function describeSpec(table: Table, spec: ChartSpec): string {
	const x = findColumn(table, spec.x);
	const ys = spec.y.map((k) => findColumn(table, k)).filter((c): c is Column => !!c);
	const color = findColumn(table, spec.color);
	const yText = ys.length ? ys.map((c) => c.name).join(', ') : 'rows';
	const aggText = (agg: Aggregation) =>
		!ys.length || agg === 'count' ? 'Number of ' + (ys.length ? `${yText} values` : 'rows') : agg === 'none' ? yText : `${aggLabel(agg)} ${yText}`;
	const split = color ? `, split by ${color.name}` : '';
	if (!x) return CHARTS[spec.kind].label + ' chart';
	switch (spec.kind) {
		case 'bar':
			return `${aggText(spec.agg)} by ${x.name}${split}`;
		case 'line':
			return `${aggText(spec.agg)} over ${x.name}${split}`;
		case 'scatter':
			return `${yText} vs ${x.name}${split}`;
		case 'pie':
			return `Share of ${ys.length && spec.agg !== 'count' ? yText : 'rows'} by ${x.name}`;
		case 'histogram':
			return `Distribution of ${x.name}`;
	}
}

function aggLabel(agg: Aggregation): string {
	return { sum: 'Total', mean: 'Average', median: 'Median', min: 'Minimum', max: 'Maximum', count: 'Count of', none: '' }[agg];
}

/**
 * Spec for a newly chosen chart kind: keep the current selections that are still
 * valid for the new kind, fill the rest with the first suitable columns.
 */
export function specForKind(table: Table, kind: ChartKind, current?: ChartSpec): ChartSpec {
	const def = CHARTS[kind];
	const spec = emptySpec(kind);
	const fits = (key: string | null | undefined, roleKey: 'x' | 'y' | 'color') => {
		const role = def.roles.find((r) => r.key === roleKey);
		const col = findColumn(table, key ?? null);
		return role && col && columnFits(col, role) ? col : undefined;
	};
	const xRole = def.roles.find((r) => r.key === 'x')!;
	const keepX = fits(current?.x, 'x');
	const preferred =
		kind === 'line'
			? [...dates(table), ...measures(table)]
			: kind === 'bar' || kind === 'pie'
				? [...categories(table, kind === 'pie' ? 12 : 60), ...dates(table), ...categories(table, Infinity)]
				: measures(table);
	const taken = new Set(current?.y ?? []);
	const x =
		keepX ??
		preferred.find((c) => columnFits(c, xRole) && !taken.has(c.key)) ??
		table.columns.find((c) => columnFits(c, xRole) && !taken.has(c.key)) ??
		table.columns.find((c) => columnFits(c, xRole));
	spec.x = x?.key ?? null;

	const yRole = def.roles.find((r) => r.key === 'y');
	if (yRole) {
		const kept = (current?.y ?? []).filter((k) => fits(k, 'y') && k !== spec.x);
		const ys = yRole.multiple ? kept : kept.slice(0, 1);
		if (ys.length === 0 && (yRole.required || kind === 'bar' || kind === 'pie')) {
			const candidate = measures(table).find((c) => c.key !== spec.x);
			if (candidate) ys.push(candidate.key);
		}
		spec.y = ys;
	}
	if (def.roles.some((r) => r.key === 'color') && spec.y.length <= 1) {
		spec.color = fits(current?.color, 'color')?.key ?? null;
	}
	const y = findColumn(table, spec.y[0] ?? null);
	spec.agg = def.aggs.includes(current?.agg as Aggregation) && current?.kind === kind ? current!.agg : defaultAgg(kind, x, y);
	if (!def.aggs.includes(spec.agg)) spec.agg = def.aggs[0];
	spec.timeUnit = kind === 'line' && spec.agg === 'none' ? 'none' : (current?.timeUnit ?? 'auto');
	spec.sort = current?.sort ?? 'value';
	spec.bins = kind === 'histogram' ? (current?.bins ?? null) : null;
	return spec;
}
