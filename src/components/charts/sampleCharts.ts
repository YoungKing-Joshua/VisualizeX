/**
 * Builds chart options for the bundled sample datasets, running them through the
 * same engine as user files. Everything is imported lazily so the homepage only
 * downloads the engine and ECharts when a sample chart scrolls into view.
 */
import type { SampleDataset } from '@/config/samples';
import type { ChartSpec } from '@/lib/charts/spec';
import type { Table } from '@/lib/table/types';

export async function fetchSampleFile(sample: SampleDataset): Promise<File> {
	const res = await fetch(sample.file);
	if (!res.ok) throw new Error(`Could not load ${sample.file} (${res.status})`);
	const blob = await res.blob();
	return new File([blob], sample.file.split('/').pop()!, { type: 'text/csv' });
}

export function resolveSampleSpec(table: Table, sample: SampleDataset): ChartSpec {
	const key = (name: string) => table.columns.find((c) => c.name === name)?.key ?? null;
	return {
		...sample.chart,
		x: key(sample.chart.x),
		y: sample.chart.y.map(key).filter((k): k is string => k !== null),
		color: sample.chart.color ? key(sample.chart.color) : null,
	};
}

export async function buildSampleOption(sample: SampleDataset): Promise<{ option: Record<string, unknown>; summary: string }> {
	// Samples are CSV: use the CSV parser directly so the homepage never downloads the Excel library.
	const [{ parseCsvBytes }, { buildTable }, { prepareChart }, { buildOption }, { describeSpec }, file] = await Promise.all([
		import('@/lib/parsers/csv'),
		import('@/lib/table/build'),
		import('@/lib/charts/prepare'),
		import('@/lib/charts/option'),
		import('@/lib/charts/suggest'),
		fetchSampleFile(sample),
	]);
	const raw = parseCsvBytes(new Uint8Array(await file.arrayBuffer()), { fileName: file.name });
	const table = buildTable(raw, { decimal: '.', dateOrder: 'dmy' });
	const spec = resolveSampleSpec(table, sample);
	const prepared = prepareChart(table, spec);
	if (!prepared.ok) throw new Error(prepared.errors.map((e) => e.message).join(' '));
	const option = buildOption(prepared.data);
	return {
		option: { ...option, toolbox: { show: false }, animationDuration: 600 },
		summary: `${describeSpec(table, spec)} (${table.rowCount.toLocaleString('en-US')} rows of sample data)`,
	};
}
