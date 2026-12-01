/**
 * CSV (and other delimited text) -> RawTable.
 *
 * Papa Parse does the tokenising (quotes, embedded newlines). Around it we handle
 * the things that break real-world files: encodings and BOMs, delimiter sniffing
 * (including `;` files with comma decimals and Excel's `sep=` line), title lines
 * above the header, header-less files, blank rows, ragged rows and footer notes.
 */

import Papa from 'papaparse';
import { TableLoadError } from '@/lib/table/errors';
import type { RawTable, TableWarning } from '@/lib/table/types';
import { isMissing, parseDate, parseNumber } from '@/lib/profile/values';

export interface CsvOptions {
	fileName: string;
	/** Force a delimiter; omit to detect. */
	delimiter?: string;
	/** Force header on/off; omit to detect. */
	hasHeader?: boolean;
	onProgress?: (fraction: number) => void;
}

export const DELIMITER_CANDIDATES = [',', ';', '\t', '|'];
export const DELIMITER_LABELS: Record<string, string> = {
	',': 'Comma (,)',
	';': 'Semicolon (;)',
	'\t': 'Tab',
	'|': 'Pipe (|)',
};

// ------------------------------------------------------------ bytes -> text

function startsWith(bytes: Uint8Array, sig: number[]): boolean {
	return sig.every((b, i) => bytes[i] === b);
}

/** Reject files that are clearly not delimited text, with a useful explanation. */
export function checkNotBinary(bytes: Uint8Array, fileName: string): void {
	const ext = fileName.toLowerCase().split('.').pop() ?? '';
	if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
		const isExcel = ['xlsx', 'xlsm', 'csv', 'txt'].includes(ext);
		throw new TableLoadError(
			isExcel ? 'This looks like an Excel workbook, not a CSV file' : 'This is a zipped file, not a CSV file',
			isExcel
				? 'The file contains Excel (.xlsx) data even though its name may end in .csv. VisualizeX can currently read CSV files only.'
				: 'Zip archives cannot be read directly.',
			isExcel
				? 'Open it in Excel, Google Sheets or LibreOffice and use "Save as / Download as" > CSV, then upload the CSV. Excel support is planned.'
				: 'Extract the archive and upload the CSV file inside it.',
			'binary-zip',
		);
	}
	if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
		throw new TableLoadError(
			'This looks like an old Excel (.xls) file, not a CSV file',
			'VisualizeX can currently read CSV files only.',
			'Open it in Excel, Google Sheets or LibreOffice and save it as CSV, then upload the CSV.',
			'binary-xls',
		);
	}
	if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) {
		throw new TableLoadError(
			'This is a PDF, not a data file',
			'Tables inside PDFs cannot be read directly.',
			'Export the table from its original source as CSV, or copy it into a spreadsheet and save as CSV.',
			'binary-pdf',
		);
	}
	const images: number[][] = [
		[0x89, 0x50, 0x4e, 0x47],
		[0xff, 0xd8, 0xff],
		[0x47, 0x49, 0x46, 0x38],
	];
	if (images.some((sig) => startsWith(bytes, sig))) {
		throw new TableLoadError(
			'This is an image, not a data file',
			'VisualizeX needs a table of data (CSV) to draw a chart.',
			'Upload the CSV file that contains the data instead.',
			'binary-image',
		);
	}
}

function looksUtf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
	const n = Math.min(bytes.length, 2000);
	if (n < 4) return null;
	let evenZeros = 0;
	let oddZeros = 0;
	for (let i = 0; i < n; i++) {
		if (bytes[i] === 0) {
			if (i % 2 === 0) evenZeros++;
			else oddZeros++;
		}
	}
	const half = n / 2;
	if (oddZeros > half * 0.4 && evenZeros < half * 0.05) return 'utf-16le';
	if (evenZeros > half * 0.4 && oddZeros < half * 0.05) return 'utf-16be';
	return null;
}

export function decodeBytes(bytes: Uint8Array): { text: string; encoding: string; warnings: TableWarning[] } {
	const warnings: TableWarning[] = [];
	let encoding: string;
	if (startsWith(bytes, [0xef, 0xbb, 0xbf])) encoding = 'utf-8';
	else if (startsWith(bytes, [0xff, 0xfe])) encoding = 'utf-16le';
	else if (startsWith(bytes, [0xfe, 0xff])) encoding = 'utf-16be';
	else encoding = looksUtf16(bytes) ?? 'utf-8';

	if (encoding === 'utf-8') {
		try {
			const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
			return { text: stripBom(text), encoding: 'UTF-8', warnings };
		} catch {
			encoding = 'windows-1252';
			warnings.push({
				code: 'encoding-fallback',
				message:
					'The file is not saved as UTF-8, so it was read as Windows-1252 (Western European). If accented letters or symbols look wrong, re-save the file as "CSV UTF-8" and upload it again.',
			});
		}
	} else {
		warnings.push({ code: 'encoding-utf16', message: `The file is saved as ${encoding.toUpperCase()} (common for Excel "Unicode text" exports); it was converted automatically.` });
	}
	const text = encoding === 'windows-1252' ? decodeCp1252(bytes) : new TextDecoder(encoding).decode(bytes);
	if (text.includes('\u0000')) {
		throw new TableLoadError(
			'This does not look like a text data file',
			'The file contains binary data, so it cannot be read as CSV.',
			'Make sure you picked the right file. If it came from a spreadsheet program, save it as CSV first.',
			'binary-unknown',
		);
	}
	return { text: stripBom(text), encoding: encoding === 'windows-1252' ? 'Windows-1252' : encoding.toUpperCase(), warnings };
}

// 0x80-0x9F in Windows-1252 (undefined slots map to the same code point, as browsers do).
const CP1252_HIGH = [
	0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d, 0x017d, 0x8f,
	0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x9d, 0x017e, 0x0178,
];

/** Windows-1252 decoder (Node's TextDecoder treats it as Latin-1, so do it ourselves). */
function decodeCp1252(bytes: Uint8Array): string {
	const CHUNK = 8192;
	let out = '';
	const codes = new Array<number>(CHUNK);
	for (let start = 0; start < bytes.length; start += CHUNK) {
		const end = Math.min(bytes.length, start + CHUNK);
		codes.length = end - start;
		for (let i = start; i < end; i++) {
			const b = bytes[i];
			codes[i - start] = b >= 0x80 && b <= 0x9f ? CP1252_HIGH[b - 0x80] : b;
		}
		out += String.fromCharCode(...codes);
	}
	return out;
}

function stripBom(s: string): string {
	return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

// ------------------------------------------------------------ delimiter sniffing

function countFields(line: string, delim: string): number {
	let count = 1;
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		const c = line[i];
		if (c === '"') inQuotes = !inQuotes;
		else if (!inQuotes && c === delim) count++;
	}
	return count;
}

function mode(nums: number[]): { value: number; share: number } {
	const counts = new Map<number, number>();
	for (const n of nums) counts.set(n, (counts.get(n) ?? 0) + 1);
	let best = 0;
	let bestCount = 0;
	for (const [v, c] of counts) {
		if (c > bestCount || (c === bestCount && v > best)) {
			best = v;
			bestCount = c;
		}
	}
	return { value: best, share: nums.length ? bestCount / nums.length : 0 };
}

export function sniffDelimiter(text: string): string {
	const lines = text
		.slice(0, 65536)
		.split(/\r\n|\n|\r/)
		.filter((l) => l.trim().length > 0)
		.slice(0, 60);
	if (lines.length === 0) return ',';
	let best = ',';
	let bestScore = 0;
	for (const d of DELIMITER_CANDIDATES) {
		const counts = lines.map((l) => countFields(l, d));
		const m = mode(counts);
		if (m.value < 2) continue;
		// consistency matters most; more columns breaks ties
		const score = m.share * 100 + Math.min(m.value, 50) / 100;
		if (score > bestScore) {
			bestScore = score;
			best = d;
		}
	}
	return best;
}

// ------------------------------------------------------------ text -> raw table

function nonEmptyCount(row: string[]): number {
	let n = 0;
	for (const c of row) if (c.trim() !== '') n++;
	return n;
}

function looksLikeDataValue(cell: string): boolean {
	if (isMissing(cell)) return false;
	return (
		parseNumber(cell, '.') !== null ||
		parseNumber(cell, ',') !== null ||
		parseDate(cell, { order: 'dmy' }) !== null
	);
}

/** True when the first row looks like data rather than column names. */
export function firstRowIsData(first: string[], rest: string[][]): boolean {
	const filled = first.filter((c) => c.trim() !== '');
	if (filled.length === 0) return false;
	if (!filled.every(looksLikeDataValue)) return false;
	// Year-style headers ("2019", "2020") over numeric data are rare; if there's
	// no following data we can't tell, so assume a header.
	return rest.length > 0;
}

export function parseCsvText(text: string, opts: CsvOptions & { bytes?: number; encoding?: string }): RawTable {
	const warnings: TableWarning[] = [];
	let body = text;

	// Excel's "sep=;" hint line
	let delimiter = opts.delimiter;
	const sep = /^sep=(.)\r?\n/i.exec(body);
	if (sep) {
		delimiter = delimiter ?? sep[1];
		body = body.slice(sep[0].length);
	}
	if (body.trim().length === 0) {
		throw new TableLoadError(
			'The file is empty',
			'There is no data in this file.',
			'Check that you picked the right file and that it was saved with its contents.',
			'empty-file',
		);
	}
	delimiter = delimiter ?? sniffDelimiter(body);

	const rows: string[][] = [];
	const quoteErrorRows: number[] = [];
	const total = body.length;
	let lastReport = 0;
	Papa.parse<string[]>(body, {
		delimiter,
		skipEmptyLines: false,
		step: (result) => {
			rows.push(result.data);
			if (result.errors.length && quoteErrorRows.length < 5) quoteErrorRows.push(rows.length);
			if (opts.onProgress && rows.length - lastReport >= 20000) {
				lastReport = rows.length;
				opts.onProgress(Math.min(0.99, result.meta.cursor / total));
			}
		},
	});

	// Drop fully blank rows, remembering how many.
	// The newline at the end of the last line yields one empty row; that is not a blank line.
	if (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
	let blankRows = 0;
	const nonBlank: string[][] = [];
	for (const r of rows) {
		if (nonEmptyCount(r) === 0) blankRows++;
		else nonBlank.push(r);
	}
	if (nonBlank.length === 0) {
		throw new TableLoadError(
			'The file is empty',
			'The file only contains blank lines.',
			'Check that you picked the right file.',
			'empty-file',
		);
	}

	// Typical row width from the first 1000 rows.
	const probe = nonBlank.slice(0, 1000);
	const width = mode(probe.map((r) => r.length)).value;

	// Title / note lines above the header ("Sales report 2023", "Generated on ...").
	let start = 0;
	if (width >= 2) {
		const needed = Math.max(2, Math.ceil(width * 0.5));
		while (start < Math.min(nonBlank.length - 1, 30) && nonEmptyCount(nonBlank[start]) < needed) start++;
		if (start >= 30 || start >= nonBlank.length - 1) start = 0;
	}
	const leading = nonBlank.slice(0, start);
	let dataRows = nonBlank.slice(start);
	if (start > 0) {
		warnings.push({
			code: 'preamble-skipped',
			message: `Skipped ${start} line${start === 1 ? '' : 's'} above the column headers (${leading
				.map((r) => `"${r.filter((c) => c.trim()).join(' ').slice(0, 40)}"`)
				.join(', ')}).`,
		});
	}

	// Footer notes: trailing rows with a single non-numeric cell in a multi-column file.
	if (width >= 3) {
		let end = dataRows.length;
		while (end > 1) {
			const r = dataRows[end - 1];
			const filled = r.filter((c) => c.trim() !== '');
			if (filled.length === 1 && parseNumber(filled[0]) === null && dataRows.length - end < 5) end--;
			else break;
		}
		if (end < dataRows.length) {
			const removed = dataRows.length - end;
			warnings.push({
				code: 'footer-skipped',
				message: `Skipped ${removed} note line${removed === 1 ? '' : 's'} at the end of the file (e.g. "${dataRows[end]
					.filter((c) => c.trim())
					.join(' ')
					.slice(0, 40)}").`,
			});
			dataRows = dataRows.slice(0, end);
		}
	}

	const hasHeader = opts.hasHeader ?? !firstRowIsData(dataRows[0], dataRows.slice(1));
	let headers = hasHeader ? dataRows[0].map((h) => h.trim()) : [];
	const body2 = hasHeader ? dataRows.slice(1) : dataRows;
	if (body2.length === 0) {
		throw new TableLoadError(
			'The file has column names but no data',
			`Found the columns ${headers
				.filter((h) => h)
				.slice(0, 5)
				.map((h) => `"${h}"`)
				.join(', ')}${headers.length > 5 ? ', ...' : ''}, but no rows of data underneath.`,
			'Check that the file was exported completely. If the first row is actually data, turn off "First row contains column names".',
			'no-rows',
		);
	}

	// A "Total" row at the bottom would double-count in charts.
	const lastRow = body2[body2.length - 1];
	const firstCell = lastRow.find((c) => c.trim() !== '')?.trim() ?? '';
	if (body2.length > 2 && /^(grand\s+)?totals?:?$/i.test(firstCell)) {
		body2.pop();
		warnings.push({
			code: 'total-row-skipped',
			message: `Skipped the "${firstCell}" row at the end so it isn't counted twice in charts.`,
		});
	}

	// Normalise row widths.
	let cols = Math.max(hasHeader ? headers.length : 0, width);
	if (hasHeader) {
		// Trailing empty header cells with no data under them are dropped later.
		while (headers.length < cols) headers.push('');
	}
	let short = 0;
	let long = 0;
	const longExamples: number[] = [];
	for (let i = 0; i < body2.length; i++) {
		const r = body2[i];
		if (r.length < cols) {
			short++;
			while (r.length < cols) r.push('');
		} else if (r.length > cols) {
			// extra cells: drop if empty, otherwise widen the table
			let last = r.length;
			while (last > cols && r[last - 1].trim() === '') last--;
			r.length = last;
			if (last > cols) {
				long++;
				if (longExamples.length < 3) longExamples.push(i + 1);
				cols = last;
			}
		}
	}
	if (long) {
		for (const r of body2) while (r.length < cols) r.push('');
		while (headers.length < cols) headers.push('');
		warnings.push({
			code: 'ragged-long',
			message: `${long} row${long === 1 ? ' has' : 's have'} more values than there are column names (e.g. data row ${longExamples.join(', ')}). Extra columns were added; check the delimiter if this looks wrong.`,
		});
	}
	if (short) {
		warnings.push({
			code: 'ragged-short',
			message: `${short} row${short === 1 ? ' has' : 's have'} fewer values than there are columns; the missing cells were left blank.`,
		});
	}

	// Drop columns with no header and no data at all (trailing delimiters).
	const keep: number[] = [];
	for (let c = 0; c < cols; c++) {
		const named = hasHeader && (headers[c] ?? '').trim() !== '';
		if (named || body2.some((r) => (r[c] ?? '').trim() !== '')) keep.push(c);
	}
	if (keep.length < cols) {
		headers = keep.map((c) => headers[c] ?? '');
		for (let i = 0; i < body2.length; i++) body2[i] = keep.map((c) => body2[i][c]);
		cols = keep.length;
	}
	if (!hasHeader) headers = Array.from({ length: cols }, () => '');

	if (blankRows) {
		warnings.push({ code: 'blank-rows', message: `Ignored ${blankRows} blank line${blankRows === 1 ? '' : 's'}.` });
	}
	if (quoteErrorRows.length) {
		warnings.push({
			code: 'quotes',
			message: `Some quotation marks are not closed properly (near row ${quoteErrorRows.join(', ')}). Values around there may have been merged; check those rows.`,
		});
	}
	if (!hasHeader) {
		warnings.push({
			code: 'no-header',
			message: 'The first row looks like data, so columns were named "Column 1", "Column 2", ... You can change this under file settings.',
		});
	}
	if (cols === 1 && body.length > 0) {
		const line = body.split(/\r?\n/, 1)[0];
		if (/[,;\t|]/.test(line)) {
			warnings.push({
				code: 'single-column',
				message: 'Only one column was found. If your data has several columns, choose the correct delimiter under file settings.',
			});
		}
	}

	opts.onProgress?.(1);
	return {
		headers,
		rows: body2,
		warnings,
		source: {
			fileName: opts.fileName,
			format: 'csv',
			bytes: opts.bytes ?? body.length,
			encoding: opts.encoding ?? 'UTF-8',
			delimiter,
			hasHeader,
			headerLine: start + 1,
			skippedLeadingLines: start,
		},
	};
}

export function parseCsvBytes(bytes: Uint8Array, opts: CsvOptions): RawTable {
	if (bytes.length === 0) {
		throw new TableLoadError(
			'The file is empty',
			'The file has 0 bytes.',
			'Check that you picked the right file and that it was saved with its contents.',
			'empty-file',
		);
	}
	checkNotBinary(bytes, opts.fileName);
	const { text, encoding, warnings } = decodeBytes(bytes);
	const raw = parseCsvText(text, { ...opts, bytes: bytes.length, encoding });
	raw.warnings.unshift(...warnings);
	return raw;
}
