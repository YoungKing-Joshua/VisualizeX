import { rawToArray } from './store';
import type { Column, ColumnMeta, Table, TableMeta } from './types';

/** Rows of original text sent to the page for the Rows preview. */
export const PREVIEW_ROWS = 100;

export function columnMeta(c: Column): ColumnMeta {
	const { raw, values, ...rest } = c;
	const meta: ColumnMeta = { ...rest, preview: rawToArray(raw, PREVIEW_ROWS) };
	if (values instanceof Float64Array) {
		let min = Infinity;
		let max = -Infinity;
		for (let i = 0; i < values.length; i++) {
			const v = values[i];
			if (v < min) min = v;
			if (v > max) max = v;
		}
		if (min !== Infinity) {
			meta.min = min;
			meta.max = max;
		}
	}
	return meta;
}

/** What the page needs to know about a table; the data itself stays in the worker. */
export function tableMeta(t: Table): TableMeta {
	return { name: t.name, rowCount: t.rowCount, warnings: t.warnings, source: t.source, columns: t.columns.map(columnMeta) };
}
