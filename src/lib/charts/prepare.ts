/**
 * validate -> build: turn (table, spec) into chart-ready data, or explain exactly
 * why it can't be drawn and what to do. Nothing here knows about ECharts.
 */

import { COLUMN_TYPE_LABELS, type Column, type ColumnType, type Table } from '@/lib/table/types';
import { AGG_LABELS, CHARTS, findColumn, type Aggregation, type ChartSpec, type RoleDef } from './spec';
import { autoUnit, formatTime, hasTimeOfDay, truncate, type ConcreteUnit } from './time';

export interface Issue {
	message: string;
	fix?: string;
}

export type XAxis =
	| { type: 'category'; categories: string[] }
	| { type: 'time'; unit: ConcreteUnit; withTime: boolean }
	| { type: 'value' };

export interface CartesianData {
	kind: 'cartesian';
	chart: 'bar' | 'line' | 'scatter';
	x: XAxis;
	xLabel: string;
	yLabel: string;
	yUnit?: string;
	xUnit?: string;
	/** bar: values aligned with categories; line/scatter: [x, y] pairs. */
	series: { name: string; data: (number | null)[] | [number, number][] }[];
	pointCount: number;
}

export interface PieData {
	kind: 'pie';
	slices: { name: string; value: number }[];
	valueLabel: string;
	unit?: string;
}

export interface HistogramData {
	kind: 'histogram';
	bins: { x0: number; x1: number; count: number }[];
	xLabel: string;
	unit?: string;
}

export type ChartData = CartesianData | PieData | HistogramData;

export type Prepared =
	| { ok: true; data: ChartData; warnings: Issue[]; notes: string[] }
	| { ok: false; errors: Issue[]; warnings: Issue[] };

export const MAX_BAR_CATEGORIES = 60;
export const MAX_TIME_BARS = 500;
/** Matches the 8-colour categorical palette: a 9th series folds into "Other", never a generated colour. */
export const MAX_SERIES = 8;
export const MAX_PIE_SLICES = 10;

const n = (x: number) => x.toLocaleString('en-US');
const plural = (count: number, word: string) => `${n(count)} ${word}${count === 1 ? '' : 's'}`;

function typesText(types: ColumnType[]): string {
	const words = types.map((t) => COLUMN_TYPE_LABELS[t].toLowerCase());
	return words.length === 1 ? `a ${words[0]} column` : `a ${words.slice(0, -1).join(', ')} or ${words[words.length - 1]} column`;
}

function validCount(col: Column): number {
	const v = col.values;
	let c = 0;
	if (!(v instanceof Float64Array)) {
		for (let i = 0; i < v.length; i++) if (v.get(i) !== null) c++;
		return c;
	}
	for (let i = 0; i < v.length; i++) if (!Number.isNaN(v[i])) c++;
	return c;
}

// ------------------------------------------------------------------ validation

export function validateSpec(table: Table, spec: ChartSpec): { errors: Issue[]; warnings: Issue[] } {
	const errors: Issue[] = [];
	const warnings: Issue[] = [];
	const def = CHARTS[spec.kind];

	if (table.rowCount === 0) {
		errors.push({ message: 'The file has no rows of data to chart.', fix: 'Upload a file that has data under the column names.' });
		return { errors, warnings };
	}

	const checkRole = (role: RoleDef, keys: string[]) => {
		if (keys.length === 0) {
			if (!role.required) return;
			const candidates = table.columns.filter((c) => role.accepts.includes(c.settings.type));
			if (candidates.length === 0) {
				errors.push({
					message: `A ${def.label.toLowerCase()} chart needs ${typesText(role.accepts)} for "${role.label}", and this file has none.`,
					fix: `Try another chart type. If one of your columns really contains ${role.accepts.map((t) => COLUMN_TYPE_LABELS[t].toLowerCase()).join(' or ')} values, change its type in the Columns list.`,
				});
			} else {
				errors.push({ message: `Choose a column for "${role.label}".`, fix: role.help });
			}
			return;
		}
		for (const key of keys) {
			const col = findColumn(table, key);
			if (!col) {
				errors.push({ message: `A selected column no longer exists.`, fix: `Choose a column for "${role.label}" again.` });
				continue;
			}
			const type = col.settings.type;
			if (!role.accepts.includes(type)) {
				errors.push({
					message: `"${col.name}" is a ${COLUMN_TYPE_LABELS[type].toLowerCase()} column, but "${role.label}" needs ${typesText(role.accepts)}.`,
					fix: `Pick a different column, or change the type of "${col.name}" in the Columns list if it really holds ${role.accepts
						.map((t) => COLUMN_TYPE_LABELS[t].toLowerCase())
						.join(' or ')} values.`,
				});
				continue;
			}
			if (type === 'number' || type === 'date' || type === 'boolean') {
				const ok = validCount(col);
				const word = type === 'number' ? 'numbers' : type === 'date' ? 'dates' : 'true/false values';
				if (ok === 0) {
					const eg = col.invalidSamples.length ? ` Values look like ${col.invalidSamples.slice(0, 3).map((s) => `"${s}"`).join(', ')}.` : ' Every cell is empty.';
					errors.push({
						message: `"${col.name}" has no values that can be read as ${word}.${eg}`,
						fix:
							type === 'date'
								? `Check the date format for "${col.name}" in the Columns list (for example day/month order), or choose another column.`
								: type === 'number'
									? `Check the number format for "${col.name}" in the Columns list (for example decimal comma), or choose another column.`
									: `Choose another column.`,
					});
				} else if (col.invalid > 0) {
					warnings.push({
						message: `${plural(col.invalid, 'value')} in "${col.name}" could not be read as ${word} and ${col.invalid === 1 ? 'is' : 'are'} left out (e.g. ${col.invalidSamples
							.slice(0, 3)
							.map((s) => `"${s}"`)
							.join(', ')}).`,
						fix: `If these should count, fix them in the source file or adjust the format in the Columns list.`,
					});
				}
			}
		}
	};

	for (const role of def.roles) {
		const keys = role.key === 'y' ? spec.y : spec[role.key] ? [spec[role.key] as string] : [];
		if (role.key === 'y' && !role.multiple && keys.length > 1) {
			errors.push({ message: `"${role.label}" takes one column.`, fix: 'Remove the extra columns.' });
		}
		checkRole(role, keys);
	}

	if (spec.color && spec.y.length > 1) {
		errors.push({
			message: 'Splitting by a category works with one value column at a time.',
			fix: 'Remove extra value columns, or clear "Split by".',
		});
	}
	if (!def.aggs.includes(spec.agg)) {
		errors.push({ message: `"${AGG_LABELS[spec.agg]}" is not available for a ${def.label.toLowerCase()} chart.`, fix: 'Choose another summary.' });
	}
	return { errors, warnings };
}

// ------------------------------------------------------------------ aggregation

class Acc {
	sum = 0;
	count = 0;
	min = Infinity;
	max = -Infinity;
	vals: number[] | null;
	private median: number | undefined;
	constructor(keepValues: boolean) {
		this.vals = keepValues ? [] : null;
	}
	add(v: number) {
		this.sum += v;
		this.count++;
		if (v < this.min) this.min = v;
		if (v > this.max) this.max = v;
		this.vals?.push(v);
	}
	tick() {
		this.count++;
	}
	result(agg: Aggregation): number | null {
		if (agg === 'count') return this.count;
		if (this.count === 0) return null;
		switch (agg) {
			case 'sum':
			case 'none':
				return this.sum;
			case 'mean':
				return this.sum / this.count;
			case 'min':
				return this.min;
			case 'max':
				return this.max;
			case 'median': {
				if (this.median === undefined) {
					// Typed-array sort is native and much faster than sorting with a comparator.
					const v = Float64Array.from(this.vals ?? []).sort();
					const mid = v.length >> 1;
					this.median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
				}
				return this.median;
			}
		}
	}
}

type Key = string | number;

/** Function that returns the group key for row i, or null when missing. */
function keyFn(col: Column, unit: ConcreteUnit): (i: number) => Key | null {
	const v = col.values;
	if (v instanceof Float64Array) {
		if (col.settings.type === 'boolean') return (i) => (Number.isNaN(v[i]) ? null : v[i] ? 'True' : 'False');
		if (col.settings.type === 'date') return (i) => (Number.isNaN(v[i]) ? null : truncate(v[i], unit));
		return (i) => (Number.isNaN(v[i]) ? null : v[i]);
	}
	return (i) => v.get(i);
}

function numbers(col: Column): Float64Array {
	return col.values as Float64Array;
}

interface SeriesDef {
	name: string;
	/** value column, or null to count rows */
	y: Column | null;
	/** only rows whose color label equals this (when splitting) */
	colorValue?: string;
}

function seriesDefs(table: Table, spec: ChartSpec): { defs: SeriesDef[]; color: Column | undefined } {
	const ys = spec.y.map((k) => findColumn(table, k)!).filter(Boolean);
	const color = findColumn(table, spec.color);
	if (!color) {
		if (ys.length === 0) return { defs: [{ name: 'Number of rows', y: null }], color };
		return { defs: ys.map((y) => ({ name: y.name, y })), color };
	}
	return { defs: [], color };
}

function colorLabels(color: Column): (string | null)[] {
	const fn = keyFn(color, 'none');
	return Array.from({ length: color.raw.length }, (_, i) => {
		const k = fn(i);
		return k === null ? null : String(k);
	});
}

/** Most frequent color labels first; the rest merged into "Other" when possible. */
function splitColor(labels: (string | null)[], agg: Aggregation, notes: string[], colorName: string): { values: string[]; map: (label: string | null) => string | null } {
	const counts = new Map<string, number>();
	for (const l of labels) if (l !== null) counts.set(l, (counts.get(l) ?? 0) + 1);
	const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
	if (ordered.length <= MAX_SERIES) return { values: ordered, map: (l) => l };
	const keep = new Set(ordered.slice(0, MAX_SERIES - 1));
	const additive = agg === 'sum' || agg === 'count' || agg === 'none';
	const hidden = ordered.length - keep.size;
	if (additive) {
		notes.push(`"${colorName}" has ${n(ordered.length)} values; the ${MAX_SERIES - 1} most common are shown and the other ${n(hidden)} are combined as "Other".`);
		return { values: [...keep, 'Other'], map: (l) => (l === null ? null : keep.has(l) ? l : 'Other') };
	}
	notes.push(`"${colorName}" has ${n(ordered.length)} values; only the ${MAX_SERIES - 1} most common are shown.`);
	return { values: [...keep], map: (l) => (l !== null && keep.has(l) ? l : null) };
}

function scaleWarning(series: { name: string; data: (number | null)[] | [number, number][] }[], warnings: Issue[]) {
	if (series.length < 2) return;
	const maxes = series.map((s) => {
		let m = 0;
		for (const d of s.data) {
			const v = Array.isArray(d) ? d[1] : d;
			if (v !== null && Math.abs(v) > m) m = Math.abs(v);
		}
		return m;
	});
	const hi = Math.max(...maxes);
	const loIdx = maxes.indexOf(Math.min(...maxes));
	if (maxes[loIdx] > 0 && hi / maxes[loIdx] > 50) {
		warnings.push({
			message: `"${series[loIdx].name}" is much smaller than the other values and will look flat.`,
			fix: 'Chart it on its own for a clearer picture.',
		});
	}
}

// ------------------------------------------------------------------ builders

function buildGrouped(table: Table, spec: ChartSpec, chart: 'bar' | 'line', warnings: Issue[], notes: string[]): Prepared {
	const xCol = findColumn(table, spec.x)!;
	const isDate = xCol.settings.type === 'date';
	const target = chart === 'bar' ? 40 : 300;
	const unit: ConcreteUnit = isDate ? (spec.timeUnit === 'auto' ? autoUnit(numbers(xCol), target) : spec.timeUnit) : 'none';
	const agg: Aggregation = spec.agg;
	const xKey = keyFn(xCol, unit);
	const { defs: baseDefs, color } = seriesDefs(table, spec);
	const rows = table.rowCount;

	// Expand series definitions when splitting by color.
	let defs = baseDefs;
	let colorOf: ((i: number) => string | null) | null = null;
	if (color) {
		const labels = colorLabels(color);
		const y = spec.y.length ? findColumn(table, spec.y[0])! : null;
		const split = splitColor(labels, agg, notes, color.name);
		defs = split.values.map((v) => ({ name: v, y, colorValue: v }));
		colorOf = (i) => split.map(labels[i]);
	}

	const groups = defs.map(() => new Map<Key, Acc>());
	const keepValues = agg === 'median';
	let missingX = 0;
	let missingColor = 0;
	for (let i = 0; i < rows; i++) {
		const k = xKey(i);
		if (k === null) {
			missingX++;
			continue;
		}
		const c = colorOf ? colorOf(i) : null;
		if (colorOf && c === null) {
			missingColor++;
			continue;
		}
		for (let s = 0; s < defs.length; s++) {
			const def = defs[s];
			if (def.colorValue !== undefined && def.colorValue !== c) continue;
			let acc = groups[s].get(k);
			if (!acc) groups[s].set(k, (acc = new Acc(keepValues)));
			if (def.y) {
				const v = numbers(def.y)[i];
				if (!Number.isNaN(v)) {
					if (agg === 'count') acc.tick();
					else acc.add(v);
				}
			} else acc.tick();
		}
	}
	if (missingX) notes.push(`${plural(missingX, 'row')} without a value in "${xCol.name}" ${missingX === 1 ? 'was' : 'were'} left out.`);
	if (missingColor && color) notes.push(`${plural(missingColor, 'row')} without a value in "${color.name}" ${missingColor === 1 ? 'was' : 'were'} left out.`);

	const allKeys = new Set<Key>();
	for (const g of groups) for (const k of g.keys()) allKeys.add(k);
	if (allKeys.size === 0) {
		return {
			ok: false,
			errors: [{ message: 'There are no rows with values in the selected columns.', fix: 'Choose columns that have data, or check their types in the Columns list.' }],
			warnings,
		};
	}

	const effectiveAgg: Aggregation = defs.some((d) => d.y) ? agg : 'count';
	const aggLabel = AGG_LABELS[effectiveAgg === 'none' ? 'sum' : effectiveAgg];
	const yCols = spec.y.map((k) => findColumn(table, k)!).filter(Boolean);
	const yLabel = yCols.length === 0 ? 'Number of rows' : yCols.length === 1 ? (agg === 'none' ? yCols[0].name : `${aggLabel} of ${yCols[0].name}`) : agg === 'none' ? 'Value' : aggLabel;
	const yUnit = yCols.length && effectiveAgg !== 'count' ? yCols[0].profile.unit : undefined;

	if (chart === 'line') {
		// pairs sorted by x
		const series = defs.map((d, s) => {
			const data: [number, number][] = [];
			for (const [k, acc] of groups[s]) {
				const v = acc.result(effectiveAgg);
				if (v !== null) data.push([k as number, v]);
			}
			data.sort((a, b) => a[0] - b[0]);
			return { name: d.name, data };
		});
		scaleWarning(series, warnings);
		const points = series.reduce((a, s) => a + s.data.length, 0);
		if (allKeys.size === 1) warnings.push({ message: `Every row has the same "${xCol.name}", so the line is a single point.`, fix: 'Choose a column that varies along the x-axis.' });
		return {
			ok: true,
			warnings,
			notes,
			data: {
				kind: 'cartesian',
				chart: 'line',
				x: isDate ? { type: 'time', unit, withTime: unit === 'none' && hasTimeOfDay(numbers(xCol)) } : { type: 'value' },
				xLabel: unit !== 'none' ? `${xCol.name} (by ${unit})` : xCol.name,
				yLabel,
				yUnit,
				xUnit: xCol.profile.unit,
				series,
				pointCount: points,
			},
		};
	}

	// bar: category axis
	let keys = [...allKeys];
	if (isDate) {
		keys.sort((a, b) => (a as number) - (b as number));
		if (keys.length > MAX_TIME_BARS) {
			return {
				ok: false,
				errors: [
					{
						message: `There are ${n(keys.length)} different dates in "${xCol.name}", too many to show as bars.`,
						fix: 'Set "Group dates by" to week, month or year, or use a line chart.',
					},
				],
				warnings,
			};
		}
	} else {
		const totals = new Map<Key, number>();
		for (const k of keys) {
			let t = 0;
			groups.forEach((g) => (t += g.get(k)?.result(effectiveAgg) ?? 0));
			totals.set(k, t);
		}
		keys.sort((a, b) => totals.get(b)! - totals.get(a)!);
		if (keys.length > MAX_BAR_CATEGORIES) {
			notes.push(
				`"${xCol.name}" has ${n(keys.length)} categories; the ${MAX_BAR_CATEGORIES} largest are shown.`,
			);
			keys = keys.slice(0, MAX_BAR_CATEGORIES);
		}
		if (spec.sort === 'label') keys.sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
	}
	const withTime = isDate && unit === 'none' && hasTimeOfDay(numbers(xCol));
	const categories = keys.map((k) => (isDate ? formatTime(k as number, unit, withTime) : String(k)));
	const series = defs.map((d, s) => ({ name: d.name, data: keys.map((k) => groups[s].get(k)?.result(effectiveAgg) ?? null) }));
	scaleWarning(series, warnings);
	if (keys.length === 1) warnings.push({ message: `Every row has the same "${xCol.name}", so there is only one bar.`, fix: 'Choose a column with more than one value.' });
	return {
		ok: true,
		warnings,
		notes,
		data: {
			kind: 'cartesian',
			chart: 'bar',
			x: { type: 'category', categories },
			xLabel: isDate && unit !== 'none' ? `${xCol.name} (by ${unit})` : xCol.name,
			yLabel,
			yUnit,
			series,
			pointCount: keys.length * series.length,
		},
	};
}

function buildLineRaw(table: Table, spec: ChartSpec, warnings: Issue[], notes: string[], chart: 'line' | 'scatter'): Prepared {
	const xCol = findColumn(table, spec.x)!;
	const yCols = spec.y.map((k) => findColumn(table, k)!).filter(Boolean);
	const xs = numbers(xCol);
	const color = findColumn(table, spec.color);
	const series: { name: string; data: [number, number][] }[] = [];
	let skipped = 0;
	if (color) {
		const labels = colorLabels(color);
		const split = splitColor(labels, 'none', notes, color.name);
		const idx = new Map(split.values.map((v, i) => [v, i]));
		split.values.forEach((v) => series.push({ name: v, data: [] }));
		const ys = numbers(yCols[0]);
		for (let i = 0; i < table.rowCount; i++) {
			const label = split.map(labels[i]);
			if (label === null || Number.isNaN(xs[i]) || Number.isNaN(ys[i])) {
				skipped++;
				continue;
			}
			series[idx.get(label)!].data.push([xs[i], ys[i]]);
		}
	} else {
		for (const y of yCols) {
			const ys = numbers(y);
			const data: [number, number][] = [];
			for (let i = 0; i < table.rowCount; i++) {
				if (Number.isNaN(xs[i]) || Number.isNaN(ys[i])) skipped++;
				else data.push([xs[i], ys[i]]);
			}
			series.push({ name: y.name, data });
		}
	}
	if (chart === 'line') for (const s of series) s.data.sort((a, b) => a[0] - b[0]);
	const points = series.reduce((a, s) => a + s.data.length, 0);
	if (points === 0) {
		return {
			ok: false,
			errors: [{ message: 'No rows have values in both selected columns.', fix: 'Choose columns that have data in the same rows, or check their types in the Columns list.' }],
			warnings,
		};
	}
	if (skipped) notes.push(`${plural(skipped, 'row')} with a missing value ${skipped === 1 ? 'was' : 'were'} left out.`);
	if (chart === 'line') {
		const dupes = series.some((s) => s.data.some((p, i) => i > 0 && p[0] === s.data[i - 1][0]));
		if (dupes) {
			warnings.push({
				message: `Some "${xCol.name}" values appear more than once, so the line zig-zags between them.`,
				fix: 'Choose a summary such as Sum or Average to combine rows with the same x value.',
			});
		}
	}
	if (points > 200000) notes.push(`Drawing ${n(points)} points; the chart may take a moment to respond.`);
	scaleWarning(series, warnings);
	return {
		ok: true,
		warnings,
		notes,
		data: {
			kind: 'cartesian',
			chart,
			x: xCol.settings.type === 'date' ? { type: 'time', unit: 'none', withTime: hasTimeOfDay(xs) } : { type: 'value' },
			xLabel: xCol.name,
			yLabel: yCols.length === 1 ? yCols[0].name : 'Value',
			yUnit: yCols[0]?.profile.unit,
			xUnit: xCol.profile.unit,
			series,
			pointCount: points,
		},
	};
}

function buildPie(table: Table, spec: ChartSpec, warnings: Issue[], notes: string[]): Prepared {
	const xCol = findColumn(table, spec.x)!;
	const yCol = findColumn(table, spec.y[0]);
	const key = keyFn(xCol, 'none');
	const sums = new Map<string, number>();
	let missing = 0;
	let negatives = 0;
	for (let i = 0; i < table.rowCount; i++) {
		const k = key(i);
		if (k === null) {
			missing++;
			continue;
		}
		let v = 1;
		if (yCol) {
			v = numbers(yCol)[i];
			if (Number.isNaN(v)) continue;
			if (spec.agg === 'count') v = 1;
			else if (v < 0) negatives++;
		}
		sums.set(String(k), (sums.get(String(k)) ?? 0) + v);
	}
	if (negatives) {
		return {
			ok: false,
			errors: [
				{
					message: `"${yCol!.name}" contains ${plural(negatives, 'negative value')}. A pie chart can only show parts of a positive total.`,
					fix: 'Use a bar chart instead, or choose a column with only positive values.',
				},
			],
			warnings,
		};
	}
	let slices = [...sums.entries()].map(([name, value]) => ({ name, value })).filter((s) => s.value > 0);
	const total = slices.reduce((a, s) => a + s.value, 0);
	if (total === 0) {
		return {
			ok: false,
			errors: [{ message: 'All slice sizes are zero or missing, so there is nothing to draw.', fix: 'Choose a different value column, or leave it empty to count rows.' }],
			warnings,
		};
	}
	slices.sort((a, b) => b.value - a.value);
	if (slices.length > MAX_PIE_SLICES) {
		const rest = slices.slice(MAX_PIE_SLICES - 1);
		slices = [...slices.slice(0, MAX_PIE_SLICES - 1), { name: `Other (${rest.length})`, value: rest.reduce((a, s) => a + s.value, 0) }];
		warnings.push({
			message: `"${xCol.name}" has ${n(sums.size)} categories; the smallest ${rest.length} are combined as "Other".`,
			fix: 'Pie charts work best with a few slices. A bar chart shows every category.',
		});
	}
	if (missing) notes.push(`${plural(missing, 'row')} without a value in "${xCol.name}" ${missing === 1 ? 'was' : 'were'} left out.`);
	return {
		ok: true,
		warnings,
		notes,
		data: {
			kind: 'pie',
			slices,
			valueLabel: yCol && spec.agg !== 'count' ? `Sum of ${yCol.name}` : 'Number of rows',
			unit: yCol && spec.agg !== 'count' ? yCol.profile.unit : undefined,
		},
	};
}

function niceStep(raw: number): number {
	const exp = Math.floor(Math.log10(raw));
	const base = raw / 10 ** exp;
	const nice = base <= 1 ? 1 : base <= 2 ? 2 : base <= 2.5 ? 2.5 : base <= 5 ? 5 : 10;
	return nice * 10 ** exp;
}

export function histogramBins(values: ArrayLike<number>, requested: number | null): { x0: number; x1: number; count: number }[] {
	const sorted = Float64Array.from(values).sort();
	const len = sorted.length;
	const min = sorted[0];
	const max = sorted[len - 1];
	if (min === max) return [{ x0: min - 0.5, x1: max + 0.5, count: len }];
	let bins = requested;
	if (!bins) {
		const q1 = sorted[Math.floor(len * 0.25)];
		const q3 = sorted[Math.floor(len * 0.75)];
		const iqr = q3 - q1;
		// Freedman-Diaconis: bin width = 2 * IQR / cbrt(n); bins = range / width.
		const fd = iqr > 0 ? Math.ceil(((max - min) * Math.cbrt(len)) / (2 * iqr)) : 0;
		const sturges = Math.ceil(Math.log2(len) + 1);
		bins = Math.max(5, Math.min(60, fd || sturges));
	}
	bins = Math.max(1, Math.min(200, Math.round(bins)));
	const step = niceStep((max - min) / bins);
	const start = Math.floor(min / step) * step;
	const count = Math.max(1, Math.ceil((max - start) / step + 1e-9));
	const out = Array.from({ length: count }, (_, i) => ({ x0: start + i * step, x1: start + (i + 1) * step, count: 0 }));
	for (const v of sorted) {
		let i = Math.floor((v - start) / step);
		if (i >= count) i = count - 1;
		out[i].count++;
	}
	// fix floating point drift in edges
	for (const b of out) {
		b.x0 = Number(b.x0.toPrecision(12));
		b.x1 = Number(b.x1.toPrecision(12));
	}
	return out;
}

function buildHistogram(table: Table, spec: ChartSpec, warnings: Issue[], notes: string[]): Prepared {
	const col = findColumn(table, spec.x)!;
	const xs = numbers(col);
	const values = xs.filter((v) => !Number.isNaN(v));
	if (values.length === 0) {
		return { ok: false, errors: [{ message: `"${col.name}" has no numbers to count.`, fix: 'Choose another column.' }], warnings };
	}
	const missing = table.rowCount - values.length;
	if (missing) notes.push(`${plural(missing, 'row')} without a number in "${col.name}" ${missing === 1 ? 'was' : 'were'} left out.`);
	const bins = histogramBins(values, spec.bins);
	if (bins.length === 1) warnings.push({ message: `Every value in "${col.name}" is the same (${values[0]}), so there is a single bar.` });
	return { ok: true, warnings, notes, data: { kind: 'histogram', bins, xLabel: col.name, unit: col.profile.unit } };
}

// ------------------------------------------------------------------ entry point

export function prepareChart(table: Table, spec: ChartSpec): Prepared {
	const { errors, warnings } = validateSpec(table, spec);
	if (errors.length) return { ok: false, errors, warnings };
	const notes: string[] = [];
	switch (spec.kind) {
		case 'bar':
			return buildGrouped(table, spec, 'bar', warnings, notes);
		case 'line':
			return spec.agg === 'none' ? buildLineRaw(table, spec, warnings, notes, 'line') : buildGrouped(table, spec, 'line', warnings, notes);
		case 'scatter':
			return buildLineRaw(table, spec, warnings, notes, 'scatter');
		case 'pie':
			return buildPie(table, spec, warnings, notes);
		case 'histogram':
			return buildHistogram(table, spec, warnings, notes);
	}
}
