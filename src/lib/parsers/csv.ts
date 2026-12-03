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
import { GridBuilder, mode } from './grid';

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

export { firstRowIsData } from './grid';

const EMPTY_ERROR = () =>
	new TableLoadError('The file is empty', 'There is no data in this file.', 'Check that you picked the right file and that it was saved with its contents.', 'empty-file');

/** Excel's "sep=;" hint line, and the delimiter to use. */
function prelude(firstText: string, forced: string | undefined): { delimiter: string; skip: number } {
	const sep = /^sep=(.)\r?\n/i.exec(firstText);
	const skip = sep ? sep[0].length : 0;
	const delimiter = forced ?? sep?.[1] ?? sniffDelimiter(firstText.slice(skip));
	return { delimiter, skip };
}

/**
 * Receives rows from Papa Parse (either reader) and feeds the grid stage.
 * The very last row is held back: a final newline produces one empty row that is
 * not a real blank line.
 */
class CsvSink {
	readonly grid: GridBuilder;
	private readonly quoteErrorRows: number[] = [];
	private rows = 0;
	private pending: string[] | null = null;

	constructor(hasHeader: boolean | undefined) {
		this.grid = new GridBuilder({ hasHeader, unit: 'line', container: 'file' });
	}

	row(data: string[], hasError: boolean) {
		this.rows++;
		if (hasError && this.quoteErrorRows.length < 5) this.quoteErrorRows.push(this.rows);
		if (this.pending) this.grid.push(this.pending);
		this.pending = data;
	}

	finish(meta: { fileName: string; firstLine: string; delimiter: string; bytes: number; encoding: string }): RawTable {
		const last = this.pending;
		if (last && !(last.length === 1 && last[0] === '')) this.grid.push(last);
		this.pending = null;
		const grid = this.grid.finish();
		const warnings: TableWarning[] = grid.warnings;
		if (this.quoteErrorRows.length) {
			warnings.push({
				code: 'quotes',
				message: `Some quotation marks are not closed properly (near row ${this.quoteErrorRows.join(', ')}). Values around there may have been merged; check those rows.`,
			});
		}
		if (grid.headers.length === 1 && /[,;\t|]/.test(meta.firstLine)) {
			warnings.push({
				code: 'single-column',
				message: 'Only one column was found. If your data has several columns, choose the correct delimiter under file settings.',
			});
		}
		return {
			headers: grid.headers,
			columns: grid.columns,
			warnings,
			source: {
				fileName: meta.fileName,
				format: 'csv',
				formatLabel: meta.delimiter === '\t' ? 'Tab-separated text' : 'CSV',
				bytes: meta.bytes,
				encoding: meta.encoding,
				delimiter: meta.delimiter,
				hasHeader: grid.hasHeader,
				headerLine: grid.skippedLeading + 1,
				skippedLeadingLines: grid.skippedLeading,
			},
		};
	}
}

/** In-memory text (tests, samples, small files). */
export function parseCsvText(text: string, opts: CsvOptions & { bytes?: number; encoding?: string }): RawTable {
	const { delimiter, skip } = prelude(text, opts.delimiter);
	const body = skip ? text.slice(skip) : text;
	if (body.trim().length === 0) throw EMPTY_ERROR();
	const sink = new CsvSink(opts.hasHeader);
	const total = body.length;
	let seen = 0;
	Papa.parse<string[]>(body, {
		delimiter,
		skipEmptyLines: false,
		step: (result) => {
			sink.row(result.data, result.errors.length > 0);
			if (opts.onProgress && ++seen % 20000 === 0) opts.onProgress(Math.min(0.99, result.meta.cursor / total));
		},
	});
	const raw = sink.finish({ fileName: opts.fileName, firstLine: body.split(/\r?\n/, 1)[0], delimiter, bytes: opts.bytes ?? body.length, encoding: opts.encoding ?? 'UTF-8' });
	opts.onProgress?.(1);
	return raw;
}

/** Decode and parse delimited text held in memory. Callers have already ruled out binary formats. */
export function parseCsvBytes(bytes: Uint8Array, opts: CsvOptions): RawTable {
	if (bytes.length === 0) {
		throw new TableLoadError('The file is empty', 'The file has 0 bytes.', 'Check that you picked the right file and that it was saved with its contents.', 'empty-file');
	}
	checkNotBinary(bytes, opts.fileName);
	const { text, encoding, warnings } = decodeBytes(bytes);
	const raw = parseCsvText(text, { ...opts, bytes: bytes.length, encoding });
	raw.warnings.unshift(...warnings);
	return raw;
}

// ------------------------------------------------------------ streaming reader

/** Bytes that can be read in chunks: a File in the browser, or bytes in memory. */
export interface ByteSource {
	readonly size: number;
	chunks(): AsyncIterable<Uint8Array>;
}

export const CHUNK_BYTES = 4 * 1024 * 1024;

export function bytesSource(bytes: Uint8Array, chunkSize = CHUNK_BYTES): ByteSource {
	return {
		size: bytes.length,
		async *chunks() {
			for (let i = 0; i < bytes.length; i += chunkSize) yield bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
		},
	};
}

/** Reads a File/Blob from disk a slice at a time: the whole file is never in memory. */
export function blobSource(blob: Blob, chunkSize = CHUNK_BYTES): ByteSource {
	return {
		size: blob.size,
		async *chunks() {
			for (let i = 0; i < blob.size; i += chunkSize) yield new Uint8Array(await blob.slice(i, Math.min(blob.size, i + chunkSize)).arrayBuffer());
		},
	};
}

export interface StreamDecoder {
	encoding: string;
	warnings: TableWarning[];
	decode(chunk: Uint8Array, more: boolean): string;
	/** Characters that could not be decoded (U+FFFD substitutions). */
	replaced(): number;
}

/** Incremental decoder chosen from the first bytes of a file (BOM, UTF-16, UTF-8 or Windows-1252). */
export function streamDecoder(head: Uint8Array): StreamDecoder {
	const warnings: TableWarning[] = [];
	let enc: string;
	if (startsWith(head, [0xef, 0xbb, 0xbf])) enc = 'utf-8';
	else if (startsWith(head, [0xff, 0xfe])) enc = 'utf-16le';
	else if (startsWith(head, [0xfe, 0xff])) enc = 'utf-16be';
	else enc = looksUtf16(head) ?? 'utf-8';
	if (enc === 'utf-8') {
		try {
			// stream: true tolerates a multi-byte character cut at the end of the sample
			new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: true });
		} catch {
			enc = 'windows-1252';
			warnings.push({
				code: 'encoding-fallback',
				message:
					'The file is not saved as UTF-8, so it was read as Windows-1252 (Western European). If accented letters or symbols look wrong, re-save the file as "CSV UTF-8" and upload it again.',
			});
		}
	} else {
		warnings.push({ code: 'encoding-utf16', message: `The file is saved as ${enc.toUpperCase()} (common for Excel "Unicode text" exports); it was converted automatically.` });
	}
	if (enc === 'windows-1252') {
		return { encoding: 'Windows-1252', warnings, decode: (c) => decodeCp1252(c), replaced: () => 0 };
	}
	const td = new TextDecoder(enc);
	let replaced = 0;
	let first = true;
	return {
		encoding: enc.toUpperCase(),
		warnings,
		decode(chunk, more) {
			let s = td.decode(chunk, { stream: more });
			if (first) {
				s = stripBom(s);
				first = false;
			}
			if (enc === 'utf-8') for (let i = s.indexOf('�'); i !== -1; i = s.indexOf('�', i + 1)) replaced++;
			return s;
		},
		replaced: () => replaced,
	};
}

/** The minimal Node-style readable stream that Papa Parse's stream reader expects. */
function papaStream() {
	const listeners: Record<string, ((arg?: unknown) => void)[]> = { data: [], end: [], error: [] };
	const stream = {
		readable: true,
		read() {},
		pause() {},
		resume() {},
		on(ev: string, fn: (arg?: unknown) => void) {
			(listeners[ev] ??= []).push(fn);
			return stream;
		},
		removeListener(ev: string, fn: (arg?: unknown) => void) {
			listeners[ev] = (listeners[ev] ?? []).filter((f) => f !== fn);
			return stream;
		},
	};
	const emit = (ev: string, arg?: unknown) => [...(listeners[ev] ?? [])].forEach((f) => f(arg));
	return { stream, push: (s: string) => emit('data', s), end: () => emit('end'), fail: (e: unknown) => emit('error', e) };
}

/**
 * Streaming reader: reads the source a chunk at a time, decodes incrementally and
 * feeds Papa Parse's stream interface. Memory use is the compact columns plus one
 * chunk, regardless of file size; progress is reported per chunk.
 */
export async function parseCsvStream(src: ByteSource, opts: CsvOptions): Promise<RawTable> {
	if (src.size === 0) {
		throw new TableLoadError('The file is empty', 'The file has 0 bytes.', 'Check that you picked the right file and that it was saved with its contents.', 'empty-file');
	}
	const it = src.chunks()[Symbol.asyncIterator]();
	// Enough of the start of the file to detect the encoding and the delimiter.
	const headParts: Uint8Array[] = [];
	let headLen = 0;
	let done = false;
	while (headLen < 65536) {
		const r = await it.next();
		if (r.done) {
			done = true;
			break;
		}
		headParts.push(r.value);
		headLen += r.value.length;
	}
	const head = new Uint8Array(headLen);
	let o = 0;
	for (const p of headParts) {
		head.set(p, o);
		o += p.length;
	}
	checkNotBinary(head, opts.fileName);
	const dec = streamDecoder(head);
	let text = dec.decode(head, !done);
	if (text.includes('\u0000')) {
		throw new TableLoadError(
			'This does not look like a text data file',
			'The file contains binary data, so it cannot be read as CSV.',
			'Make sure you picked the right file. If it came from a spreadsheet program, save it as CSV first.',
			'binary-unknown',
		);
	}
	const { delimiter, skip } = prelude(text, opts.delimiter);
	if (skip) text = text.slice(skip);
	const firstLine = text.split(/\r?\n/, 1)[0];

	const sink = new CsvSink(opts.hasHeader);
	const { stream, push, end } = papaStream();
	let sawContent = false;
	const finished = new Promise<void>((resolve, reject) => {
		Papa.parse(stream as unknown as Papa.LocalFile, {
			delimiter,
			skipEmptyLines: false,
			step: (result: Papa.ParseStepResult<string[]>) => sink.row(result.data, result.errors.length > 0),
			complete: () => resolve(),
			error: (e: Error) => reject(e),
		});
	});
	const feed = (s: string) => {
		if (!sawContent && s.trim().length) sawContent = true;
		if (s) push(s);
	};
	let read = headLen;
	feed(text);
	opts.onProgress?.(Math.min(0.99, read / src.size));
	while (!done) {
		const r = await it.next();
		if (r.done) break;
		read += r.value.length;
		feed(dec.decode(r.value, true));
		opts.onProgress?.(Math.min(0.99, read / src.size));
	}
	if (!done) feed(dec.decode(new Uint8Array(0), false));
	end();
	await finished;
	if (!sawContent) throw EMPTY_ERROR();

	const raw = sink.finish({ fileName: opts.fileName, firstLine, delimiter, bytes: src.size, encoding: dec.encoding });
	raw.warnings.unshift(...dec.warnings);
	if (dec.replaced() > 0) {
		raw.warnings.push({
			code: 'encoding-replaced',
			message: `${dec.replaced().toLocaleString('en-US')} character${dec.replaced() === 1 ? '' : 's'} could not be read as UTF-8 and ${dec.replaced() === 1 ? 'was' : 'were'} replaced with "�". If text looks wrong, re-save the file as "CSV UTF-8".`,
		});
	}
	opts.onProgress?.(1);
	return raw;
}
