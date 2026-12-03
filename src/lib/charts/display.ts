/**
 * Large-data display: keep charts fast and say plainly what they show.
 *
 * - Bar, pie and histogram charts (and lines that combine rows) are summaries:
 *   the chart says how many rows it summarises.
 * - A line with more points than a screen can show is simplified with LTTB
 *   (Largest-Triangle-Three-Buckets), which keeps the visible shape: peaks, dips
 *   and trends.
 * - A scatter plot with more points than can be drawn usefully shows a fixed
 *   random sample (the same sample every time).
 */

import { AGG_LABELS, type ChartSpec } from './spec';
import type { ChartData, Prepared } from './prepare';

/** Points per line series kept on screen. */
export const MAX_LINE_POINTS = 2000;
/** Points kept in a scatter plot. */
export const MAX_SCATTER_POINTS = 20000;

export type DisplayKind = 'all' | 'aggregated' | 'simplified' | 'sampled';

export interface Display {
	kind: DisplayKind;
	/** Short label for a badge, e.g. "Sample", "Simplified", "Summary". */
	label: string;
	/** One plain sentence about what the chart shows. */
	message: string;
	rows: number;
	pointsShown: number;
	pointsTotal: number;
}

export type DisplayPrepared = (Extract<Prepared, { ok: true }> & { display: Display }) | Extract<Prepared, { ok: false }>;

const n = (x: number) => x.toLocaleString('en-US');

/** LTTB downsampling of [x, y] pairs sorted by x. Keeps the first and last point. */
export function lttb(data: [number, number][], threshold: number): [number, number][] {
	const len = data.length;
	if (threshold >= len || threshold < 3) return data;
	const out: [number, number][] = [data[0]];
	const every = (len - 2) / (threshold - 2);
	let a = 0;
	for (let i = 0; i < threshold - 2; i++) {
		// average of the next bucket
		const nextStart = Math.floor((i + 1) * every) + 1;
		const nextEnd = Math.min(Math.floor((i + 2) * every) + 1, len);
		let avgX = 0;
		let avgY = 0;
		for (let j = nextStart; j < nextEnd; j++) {
			avgX += data[j][0];
			avgY += data[j][1];
		}
		const span = nextEnd - nextStart || 1;
		avgX /= span;
		avgY /= span;
		// point in this bucket forming the largest triangle with a and the next average
		const start = Math.floor(i * every) + 1;
		const end = Math.floor((i + 1) * every) + 1;
		const [ax, ay] = data[a];
		let maxArea = -1;
		let pick = start;
		for (let j = start; j < end; j++) {
			const area = Math.abs((ax - avgX) * (data[j][1] - ay) - (ax - data[j][0]) * (avgY - ay));
			if (area > maxArea) {
				maxArea = area;
				pick = j;
			}
		}
		out.push(data[pick]);
		a = pick;
	}
	out.push(data[len - 1]);
	return out;
}

/** Deterministic sample of k items (same input -> same sample). Keeps original order. */
export function sampleIndexes(length: number, k: number, seed = 1): Uint32Array {
	if (k >= length) return Uint32Array.from({ length }, (_, i) => i);
	// Floyd's algorithm with a small LCG
	let s = seed >>> 0 || 1;
	const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
	const chosen = new Set<number>();
	for (let j = length - k; j < length; j++) {
		const t = Math.floor(rand() * (j + 1));
		chosen.add(chosen.has(t) ? j : t);
	}
	return Uint32Array.from(chosen).sort();
}

function summary(data: ChartData, spec: ChartSpec, rows: number): string {
	const agg = AGG_LABELS[spec.agg === 'none' ? 'sum' : spec.agg].toLowerCase();
	if (data.kind === 'pie') return `Summary of ${n(rows)} rows: each slice is the ${spec.agg === 'count' || !spec.y.length ? 'number of rows' : 'total'} for its group.`;
	if (data.kind === 'histogram') return `Summary of ${n(rows)} rows: each bar counts the values in its range.`;
	if (data.chart === 'bar') return `Summary of ${n(rows)} rows: each bar is the ${spec.y.length ? agg : 'count of rows'} for its group.`;
	return `Summary of ${n(rows)} rows: each point is the ${spec.y.length ? agg : 'count of rows'} for its x value${data.x.type === 'time' && data.x.unit !== 'none' ? ` (per ${data.x.unit})` : ''}.`;
}

/**
 * Reduce chart data to what can be drawn quickly, and describe what is shown.
 * `rows` is the number of rows in the table the chart was built from.
 */
export function fitForDisplay(p: Prepared, spec: ChartSpec, rows: number): DisplayPrepared {
	if (!p.ok) return p;
	const data = p.data;
	const base = { rows, pointsShown: 0, pointsTotal: 0 };

	if (data.kind !== 'cartesian' || data.chart === 'bar') {
		const count = data.kind === 'pie' ? data.slices.length : data.kind === 'histogram' ? data.bins.length : data.pointCount;
		return { ...p, display: { ...base, kind: 'aggregated', label: 'Summary', message: summary(data, spec, rows), pointsShown: count, pointsTotal: count } };
	}

	const aggregated = spec.agg !== 'none';
	const total = data.pointCount;

	if (data.chart === 'scatter' && total > MAX_SCATTER_POINTS) {
		// Sample positions across all series together, so each series keeps its share of points.
		const keep = sampleIndexes(total, MAX_SCATTER_POINTS, 7);
		const series = data.series.map((ser) => ({ name: ser.name, data: [] as [number, number][] }));
		let s = 0;
		let offset = 0;
		for (const k of keep) {
			// keep is sorted, so walk forward through the series
			while (k >= offset + data.series[s].data.length) offset += data.series[s++].data.length;
			series[s].data.push((data.series[s].data as [number, number][])[k - offset]);
		}
		return {
			...p,
			data: { ...data, series, pointCount: keep.length },
			display: {
				...base,
				kind: 'sampled',
				label: 'Sample',
				message: `Showing a random sample of ${n(keep.length)} of ${n(total)} points. The overall pattern is representative, but individual outliers may not appear.`,
				pointsShown: keep.length,
				pointsTotal: total,
			},
		};
	}

	if (data.chart === 'line' && data.series.some((s) => s.data.length > MAX_LINE_POINTS)) {
		const series = data.series.map((s) => ({ name: s.name, data: lttb(s.data as [number, number][], MAX_LINE_POINTS) }));
		const shown = series.reduce((a, s) => a + s.data.length, 0);
		return {
			...p,
			data: { ...data, series, pointCount: shown },
			display: {
				...base,
				kind: 'simplified',
				label: aggregated ? 'Summary, simplified' : 'Simplified',
				message: `${aggregated ? summary(data, spec, rows) + ' ' : ''}Simplified for display: ${n(shown)} of ${n(total)} points are drawn, chosen to keep the line's shape (peaks, dips and trends).`,
				pointsShown: shown,
				pointsTotal: total,
			},
		};
	}

	if (aggregated) {
		return { ...p, display: { ...base, kind: 'aggregated', label: 'Summary', message: summary(data, spec, rows), pointsShown: total, pointsTotal: total } };
	}
	return { ...p, display: { ...base, kind: 'all', label: 'All rows', message: `Every row with values is shown (${n(total)} points).`, pointsShown: total, pointsTotal: total } };
}
