/**
 * File bytes -> Table. The only place that knows which parser handles which file.
 * Every parser produces a RawTable; everything downstream stays the same.
 *
 * Formats are recognised by content first (a .csv that is really an Excel file
 * still opens), then by extension.
 */

import { parseCsvBytes } from '@/lib/parsers/csv';
import { detectKind } from './detect';
import { inspectWorkbook, parseExcelBytes, sheetNames } from '@/lib/parsers/excel';
import { parseJsonBytes } from '@/lib/parsers/json';
import type { ProfileHints } from '@/lib/profile/profile';
import { buildTable } from './build';
import { TableLoadError } from './errors';
import type { RawTable, SheetInfo, Table } from './types';

export { ACCEPTED_EXTENSIONS } from './formats';

export interface LoadOptions {
	fileName: string;
	delimiter?: string;
	hasHeader?: boolean;
	/** Spreadsheets: the sheet to load. Omit to pick (or ask, via loadFile). */
	sheet?: string;
	/** Override the browser-derived date order hint. */
	hints?: Partial<ProfileHints>;
	onProgress?: (stage: 'parsing' | 'profiling', fraction: number) => void;
}

export { detectKind, hintsForLocale, type FileKind } from './detect';

export type LoadResult = { kind: 'table'; table: Table } | { kind: 'choose-sheet'; sheets: SheetInfo[] };

function parseRaw(bytes: Uint8Array, opts: LoadOptions, sheets?: SheetInfo[]): RawTable {
	const kind = detectKind(bytes, opts.fileName);
	const onProgress = (f: number) => opts.onProgress?.('parsing', f);
	if (kind === 'parquet') {
		throw new TableLoadError('Parquet needs the file loader', 'Parquet files are read in pieces from disk.', 'Use loadBlob (the worker does).', 'unsupported-format');
	}
	if (kind === 'excel') return parseExcelBytes(bytes, { fileName: opts.fileName, sheet: opts.sheet, hasHeader: opts.hasHeader }, sheets);
	if (kind === 'json') return parseJsonBytes(bytes, { fileName: opts.fileName, hasHeader: opts.hasHeader, onProgress });
	return parseCsvBytes(bytes, { fileName: opts.fileName, delimiter: opts.delimiter, hasHeader: opts.hasHeader, onProgress });
}

function finish(raw: RawTable, opts: LoadOptions): Table {
	opts.onProgress?.('profiling', 0);
	const hints: ProfileHints = {
		decimal: raw.source.delimiter === ';' ? ',' : '.',
		dateOrder: 'dmy',
		...opts.hints,
	};
	const table = buildTable(raw, hints);
	opts.onProgress?.('profiling', 1);
	return table;
}

/**
 * Load a file. For a workbook with more than one sheet holding data and no sheet
 * chosen yet, returns the sheet list so the user can pick.
 */
export function loadFile(bytes: Uint8Array, opts: LoadOptions): LoadResult {
	if (opts.sheet === undefined && bytes.length > 0 && detectKind(bytes, opts.fileName) === 'excel') {
		if (sheetNames(bytes).length <= 1) return { kind: 'table', table: finish(parseRaw(bytes, opts), opts) };
		const sheets = inspectWorkbook(bytes);
		if (sheets.filter((s) => s.rows > 0).length > 1) return { kind: 'choose-sheet', sheets };
		return { kind: 'table', table: finish(parseRaw(bytes, opts, sheets), opts) };
	}
	return { kind: 'table', table: finish(parseRaw(bytes, opts), opts) };
}

/** Load straight to a table (spreadsheets: the chosen sheet, or the first one with data). */
export function loadTable(bytes: Uint8Array, opts: LoadOptions): Table {
	return finish(parseRaw(bytes, opts), opts);
}
