/**
 * Which reader handles a file: by content first (a .csv that is really an Excel
 * file still opens), then by extension. Kept separate from the parsers so the
 * worker can decide without loading every format's code.
 */

import { decodeBytes } from '@/lib/parsers/csv';
import type { ProfileHints } from '@/lib/profile/profile';
import { TableLoadError } from './errors';

export type FileKind = 'csv' | 'excel' | 'json' | 'parquet';

const EXCEL_EXT = new Set(['xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'fods', 'numbers']);
const JSON_EXT = new Set(['json', 'ndjson', 'jsonl', 'geojson']);
/** Delimited text for sure. (.txt and .dat are sniffed: they are sometimes JSON.) */
const TEXT_EXT = new Set(['csv', 'tsv', 'tab', 'psv']);
const UNSUPPORTED: Record<string, string> = {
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

export function hintsForLocale(locale: string | undefined): Pick<ProfileHints, 'dateOrder'> {
	// Month-first is the norm only in a handful of locales.
	const mdy = /^en-(US|PH)|^en$|-US$/i.test(locale ?? '');
	return { dateOrder: mdy ? 'mdy' : 'dmy' };
}

/** `bytes` only needs to be the start of the file (a few KiB). */
export function detectKind(bytes: Uint8Array, fileName: string): FileKind {
	const ext = fileName.toLowerCase().split('.').pop() ?? '';
	const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
	const cfb = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
	if (zip || cfb) return 'excel';
	const par1 = bytes[0] === 0x50 && bytes[1] === 0x41 && bytes[2] === 0x52 && bytes[3] === 0x31; // "PAR1"
	if (par1 || ext === 'parquet') return 'parquet';
	if (UNSUPPORTED[ext]) {
		throw new TableLoadError(
			`${UNSUPPORTED[ext]} files are not supported yet`,
			'VisualizeX reads CSV and other delimited text, Excel and OpenDocument spreadsheets, JSON and Parquet.',
			`Export the data from the program that created it as CSV, Excel or Parquet, then upload that.`,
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
