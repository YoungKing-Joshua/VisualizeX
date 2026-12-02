/**
 * File bytes -> Table. The only place that knows which parser handles which file.
 * Every parser produces a RawTable; everything downstream stays the same.
 *
 * Formats are recognised by content first (a .csv that is really an Excel file
 * still opens), then by extension.
 */

import { decodeBytes, parseCsvBytes } from '@/lib/parsers/csv';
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

export type FileKind = 'csv' | 'excel' | 'json';

export type LoadResult = { kind: 'table'; table: Table } | { kind: 'choose-sheet'; sheets: SheetInfo[] };

const EXCEL_EXT = new Set(['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'fods', 'numbers']);
const JSON_EXT = new Set(['json', 'ndjson', 'jsonl', 'geojson']);
/** Delimited text for sure. (.txt and .dat are sniffed: they are sometimes JSON.) */
const TEXT_EXT = new Set(['csv', 'tsv', 'tab', 'psv']);

/** Share of control characters (other than tab/CR/LF) in the first KiB: high means binary. */
function looksBinary(bytes: Uint8Array): boolean {
	const n = Math.min(bytes.length, 1024);
	if (n === 0) return false;
	let control = 0;
	for (let i = 0; i < n; i++) {
		const b = bytes[i];
		if (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) control++;
	}
	return control / n > 0.1;
}
const UNSUPPORTED: Record<string, string> = {
	parquet: 'Parquet',
	sav: 'SPSS',
	dta: 'Stata',
	sas7bdat: 'SAS',
	rds: 'R',
	feather: 'Feather',
	sqlite: 'SQLite',
	db: 'database',
	accdb: 'Access',
	mdb: 'Access',
};

export function hintsForLocale(locale: string | undefined): Pick<ProfileHints, 'dateOrder'> {
	// Month-first is the norm only in a handful of locales.
	const mdy = /^en-(US|PH)|^en$|-US$/i.test(locale ?? '');
	return { dateOrder: mdy ? 'mdy' : 'dmy' };
}

export function detectKind(bytes: Uint8Array, fileName: string): FileKind {
	const ext = fileName.toLowerCase().split('.').pop() ?? '';
	const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
	const cfb = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
	if (zip || cfb) return 'excel';
	if (UNSUPPORTED[ext]) {
		throw new TableLoadError(
			`${UNSUPPORTED[ext]} files are not supported yet`,
			'VisualizeX reads CSV and other delimited text, Excel and OpenDocument spreadsheets, and JSON.',
			`Export the data from the program that created it as CSV or Excel, then upload that.`,
			'unsupported-format',
		);
	}
	if (JSON_EXT.has(ext)) return 'json';
	if (TEXT_EXT.has(ext)) return 'csv';
	const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
	const head = looksBinary(bytes) && !utf16 ? '' : decodeBytes(bytes.subarray(0, 512)).text.trimStart();
	if (EXCEL_EXT.has(ext)) {
		// Not a real workbook container. Some systems export HTML/XML "spreadsheets" or plain CSV
		// with an Excel name; anything else is not something we can read.
		if (head.startsWith('<')) return 'excel';
		if (head) return 'csv';
		throw new TableLoadError(
			'This is not a valid spreadsheet',
			`The file is named like a spreadsheet (.${ext}), but its contents are not in any spreadsheet format we recognise.`,
			'Check that you picked the right file. If it opens in Excel, save it again as .xlsx or CSV and upload that.',
			'spreadsheet-unreadable',
		);
	}
	// Other extensions (.txt, .dat, none): look at the first character.
	if (head.startsWith('{') || head.startsWith('[')) return 'json';
	return 'csv';
}

function parseRaw(bytes: Uint8Array, opts: LoadOptions, sheets?: SheetInfo[]): RawTable {
	const kind = detectKind(bytes, opts.fileName);
	const onProgress = (f: number) => opts.onProgress?.('parsing', f);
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
