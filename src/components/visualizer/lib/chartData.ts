/**
 * Turn prepared chart data into a plain table (for the accessible "Data" view
 * and CSV export) and into a one-sentence summary for screen readers.
 */
import { formatFull } from '@/lib/charts/format';
import type { ChartData } from '@/lib/charts/prepare';
import { formatTime } from '@/lib/charts/time';

export interface DataTable {
	headers: string[];
	rows: string[][];
	/** numeric columns, for right alignment */
	numeric: boolean[];
}

export function chartDataTable(data: ChartData): DataTable {
	if (data.kind === 'pie') {
		const total = data.slices.reduce((a, s) => a + s.value, 0);
		return {
			headers: ['Slice', data.valueLabel, 'Share'],
			rows: data.slices.map((s) => [s.name, formatFull(s.value, data.unit), `${((s.value / total) * 100).toFixed(1)}%`]),
			numeric: [false, true, true],
		};
	}
	if (data.kind === 'histogram') {
		return {
			headers: [`${data.xLabel} from`, 'to', 'Number of rows'],
			rows: data.bins.map((b) => [formatFull(b.x0, data.unit), formatFull(b.x1, data.unit), b.count.toLocaleString('en-US')]),
			numeric: [true, true, true],
		};
	}
	if (data.x.type === 'category') {
		const cats = data.x.categories;
		return {
			headers: [data.xLabel, ...data.series.map((s) => s.name)],
			rows: cats.map((c, i) => [c, ...data.series.map((s) => formatFull((s.data as (number | null)[])[i], data.yUnit))]),
			numeric: [false, ...data.series.map(() => true)],
		};
	}
	const fmtX = (v: number) => (data.x.type === 'time' ? formatTime(v, data.x.unit, data.x.withTime) : formatFull(v, data.xUnit));
	const multi = data.series.length > 1;
	const rows: string[][] = [];
	for (const s of data.series) {
		for (const [x, y] of s.data as [number, number][]) rows.push(multi ? [s.name, fmtX(x), formatFull(y, data.yUnit)] : [fmtX(x), formatFull(y, data.yUnit)]);
	}
	return {
		headers: multi ? ['Series', data.xLabel, data.yLabel] : [data.xLabel, data.yLabel],
		rows,
		numeric: multi ? [false, data.x.type !== 'time', true] : [data.x.type !== 'time', true],
	};
}

export function toCsv(table: DataTable): string {
	const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
	return [table.headers, ...table.rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

const KIND_WORD = { bar: 'Bar chart', line: 'Line chart', scatter: 'Scatter plot' } as const;

/** Short spoken summary of what the chart now shows. */
export function chartSummary(title: string, data: ChartData): string {
	if (data.kind === 'pie') {
		const top = data.slices[0];
		const total = data.slices.reduce((a, s) => a + s.value, 0);
		return `Pie chart: ${title}. ${data.slices.length} slices; largest is ${top.name} at ${((top.value / total) * 100).toFixed(0)}%.`;
	}
	if (data.kind === 'histogram') {
		const peak = data.bins.reduce((a, b) => (b.count > a.count ? b : a));
		return `Histogram: ${title}. ${data.bins.length} bins; most values fall between ${formatFull(peak.x0, data.unit)} and ${formatFull(peak.x1, data.unit)}.`;
	}
	const series = data.series.length > 1 ? `${data.series.length} series, ` : '';
	if (data.x.type === 'category') {
		const s0 = data.series[0].data as (number | null)[];
		let best = 0;
		s0.forEach((v, i) => {
			if ((v ?? -Infinity) > (s0[best] ?? -Infinity)) best = i;
		});
		return `${KIND_WORD[data.chart]}: ${title}. ${series}${data.x.categories.length} categories; highest is ${data.x.categories[best]} at ${formatFull(s0[best], data.yUnit)}.`;
	}
	return `${KIND_WORD[data.chart]}: ${title}. ${series}${data.pointCount.toLocaleString('en-US')} points.`;
}
