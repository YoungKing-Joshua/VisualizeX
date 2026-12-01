import type { Column, Table } from '@/lib/table/types';

/**
 * A lightweight view of a table using at most `maxRows` evenly spaced rows.
 * Used for suggestion previews so they stay fast on large files. Column
 * profiles still describe the full file.
 */
export function sampleTable(table: Table, maxRows: number): { table: Table; sampled: boolean } {
	if (table.rowCount <= maxRows) return { table, sampled: false };
	const step = table.rowCount / maxRows;
	const idx = Array.from({ length: maxRows }, (_, i) => Math.floor(i * step));
	const columns: Column[] = table.columns.map((c) => {
		const values = c.values instanceof Float64Array ? Float64Array.from(idx, (i) => (c.values as Float64Array)[i]) : idx.map((i) => (c.values as (string | null)[])[i]);
		return { ...c, raw: idx.map((i) => c.raw[i]), values };
	});
	return { table: { ...table, rowCount: maxRows, columns }, sampled: true };
}
