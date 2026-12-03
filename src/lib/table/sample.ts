import { materialize } from './build';
import { rawPick } from './store';
import type { Column, Table } from './types';

/**
 * A lightweight view of a table using at most `maxRows` evenly spaced rows.
 * Used for suggestion previews so they stay fast on large files. Column
 * profiles (and invalid counts) still describe the full file.
 */
export function sampleTable(table: Table, maxRows: number): { table: Table; sampled: boolean } {
	if (table.rowCount <= maxRows) return { table, sampled: false };
	const step = table.rowCount / maxRows;
	const idx = Uint32Array.from({ length: maxRows }, (_, i) => Math.floor(i * step));
	const columns: Column[] = table.columns.map((c) => {
		const raw = rawPick(c.raw, idx);
		const { values } = materialize(raw, c.settings, c.profile.yearLike && c.settings.type === 'date');
		return { ...c, raw, values };
	});
	return { table: { ...table, rowCount: maxRows, columns }, sampled: true };
}
