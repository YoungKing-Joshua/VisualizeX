/**
 * JSON and newline-delimited JSON (NDJSON / JSON Lines) -> RawTable.
 *
 * Supported shapes:
 * - an array of objects (the common case), or newline-delimited objects;
 * - records nested inside an object, e.g. {"data": {"items": [...]}} (the largest
 *   array of objects within three levels is used, and the path is reported);
 * - an object of objects keyed by id ({"a": {...}, "b": {...}}) -> a "key" column;
 * - columns as arrays ({"x": [1,2], "y": [3,4]});
 * - an array of arrays (first row as header when it looks like one);
 * - an array of plain values -> one "value" column;
 * - a single object -> "field" / "value" rows.
 *
 * Nested objects are flattened into dotted columns ("address.city"). Lists of plain
 * values become "a; b; c". Lists of objects stay as JSON text and are reported.
 *
 * Large files: a top-level array or JSON Lines is read in a stream (parseJsonStream),
 * one record at a time, straight into compact columns.
 */

import { TableLoadError } from '@/lib/table/errors';
import { RawColumnBuilder, type RawColumn } from '@/lib/table/store';
import type { RawTable, TableWarning } from '@/lib/table/types';
import { decodeBytes, streamDecoder, type ByteSource } from './csv';
import { GridBuilder, shapeGrid } from './grid';

export interface JsonOptions {
	fileName: string;
	hasHeader?: boolean;
	onProgress?: (fraction: number) => void;
}

const MAX_DEPTH = 5;
const MAX_COLUMNS = 1000;
export const MAX_JSON_CELLS = 50_000_000;

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Obj = { [k: string]: Json };

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const lineOf = (text: string, pos: number) => text.slice(0, pos).split('\n').length;

/** The engine's description of a JSON error, without the snippet of the file engines quote. */
export function describeJsonError(raw: string): string {
	return (
		raw
			.replace(/^JSON\.parse: /, '')
			// V8/Chrome: `Unexpected token ']', ..." "b": 4},\n]\n" is not valid JSON` / `..., "[1,]" is not valid JSON`
			.split(/,\s*(?:\.\.\.)?"|\s+in JSON at|\s+is not valid JSON/)[0]
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 100) || 'invalid JSON'
	);
}

export function syntaxError(text: string, err: unknown, lineOffset = 0): TableLoadError {
	const raw = err instanceof Error ? err.message : String(err);
	const what = describeJsonError(raw);
	let where = '';
	const lc = /line (\d+) column (\d+)/.exec(raw);
	const pos = /position (\d+)/.exec(raw);
	if (lc) where = ` near line ${Number(lc[1]) + lineOffset}`;
	else if (pos) where = ` near line ${lineOf(text, Number(pos[1])) + lineOffset}`;
	let cause = '';
	const trailing = /,\s*[\]}]/.exec(text);
	if (trailing) {
		cause = ` There is a comma just before a closing bracket on line ${lineOf(text, trailing.index) + lineOffset}, which JSON does not allow.`;
		if (!where) where = ` near line ${lineOf(text, trailing.index) + lineOffset}`;
	}
	return new TableLoadError(
		'This JSON file has a syntax error',
		`The file could not be read as JSON${where} (${what}).${cause}`,
		'Common causes are a trailing comma, a missing quote or bracket, or a file that was cut off. Fix it in a text editor or re-export it, then try again.',
		'json-syntax',
	);
}

function primitive(v: Json): string {
	if (v === null) return '';
	if (typeof v === 'boolean') return v ? 'true' : 'false';
	if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
	return String(v);
}

interface FlattenState {
	listColumns: Set<string>;
	deepColumns: Set<string>;
}

function flatten(value: Json, prefix: string, out: Map<string, string>, depth: number, st: FlattenState) {
	const key = prefix || 'value';
	if (Array.isArray(value)) {
		if (value.every((v) => v === null || typeof v !== 'object')) out.set(key, value.map(primitive).filter((s) => s !== '').join('; '));
		else {
			out.set(key, JSON.stringify(value));
			st.listColumns.add(key);
		}
		return;
	}
	if (isObj(value)) {
		const keys = Object.keys(value);
		if (keys.length === 0) {
			if (prefix) out.set(prefix, '');
			return;
		}
		if (depth >= MAX_DEPTH) {
			out.set(key, JSON.stringify(value));
			st.deepColumns.add(key);
			return;
		}
		for (const k of keys) flatten(value[k], prefix ? `${prefix}.${k}` : k, out, depth + 1, st);
		return;
	}
	out.set(key, primitive(value));
}

/** Find the records to tabulate inside a parsed document. */
function locate(root: Json): { kind: 'records'; records: Json[]; path: string } | { kind: 'grid'; rows: Json[][]; path: string } | { kind: 'columns'; cols: Obj; path: string } | { kind: 'keyed'; obj: Obj; path: string } | { kind: 'single'; obj: Obj } {
	if (Array.isArray(root)) {
		if (root.length && root.every((r) => Array.isArray(r))) return { kind: 'grid', rows: root as Json[][], path: '' };
		return { kind: 'records', records: root, path: '' };
	}
	if (!isObj(root)) return { kind: 'records', records: [root], path: '' };

	// Largest array of objects within three levels (breadth-first, shallower wins ties).
	let best: { arr: Json[]; path: string } | null = null;
	const queue: { node: Obj; path: string; depth: number }[] = [{ node: root, path: '', depth: 0 }];
	while (queue.length) {
		const { node, path, depth } = queue.shift()!;
		for (const [k, v] of Object.entries(node)) {
			const p = path ? `${path}.${k}` : k;
			if (Array.isArray(v) && v.length && v.filter(isObj).length >= v.length * 0.5) {
				if (!best || v.length > best.arr.length) best = { arr: v, path: p };
			} else if (isObj(v) && depth < 2) queue.push({ node: v, path: p, depth: depth + 1 });
		}
	}
	if (best && best.arr.length >= 2) return { kind: 'records', records: best.arr, path: best.path };

	const values = Object.values(root);
	if (values.length >= 2 && values.every((v) => Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object'))) {
		const lens = new Set(values.map((v) => (v as Json[]).length));
		if (lens.size === 1) return { kind: 'columns', cols: root, path: '' };
	}
	if (values.length >= 2 && values.every(isObj)) return { kind: 'keyed', obj: root, path: '' };
	if (best) return { kind: 'records', records: best.arr, path: best.path };
	return { kind: 'single', obj: root };
}

/**
 * Records -> compact columns, one record at a time. Columns appear in first-seen
 * order; a field that first appears late is blank for earlier records.
 */
export class RecordColumns {
	private readonly builders = new Map<string, RawColumnBuilder>();
	private readonly order: string[] = [];
	private readonly st: FlattenState = { listColumns: new Set(), deepColumns: new Set() };
	private sizes = new Uint16Array(1024);
	private n = 0;
	private dropped = 0;

	constructor(private readonly prefixName?: string) {
		if (prefixName) {
			this.builders.set(prefixName, new RawColumnBuilder());
			this.order.push(prefixName);
		}
	}

	get count() {
		return this.n;
	}

	add(rec: Json, prefixValue?: string) {
		const m = new Map<string, string>();
		if (this.prefixName) m.set(this.prefixName, prefixValue ?? '');
		if (isObj(rec)) flatten(rec, '', m, 0, this.st);
		else flatten(rec, 'value', m, 0, this.st);
		for (const [k, v] of m) {
			let b = this.builders.get(k);
			if (!b) {
				if (this.order.length >= MAX_COLUMNS) {
					this.dropped++;
					continue;
				}
				b = new RawColumnBuilder();
				b.padTo(this.n);
				this.builders.set(k, b);
				this.order.push(k);
			}
			b.push(v);
		}
		this.n++;
		if (m.size < this.builders.size) for (const b of this.builders.values()) if (b.length < this.n) b.push('');
		if (this.n > this.sizes.length) {
			const next = new Uint16Array(this.sizes.length * 2);
			next.set(this.sizes);
			this.sizes = next;
		}
		this.sizes[this.n - 1] = Math.min(m.size, 65535);
		if ((this.n & 0xffff) === 0) this.checkSize();
	}

	private checkSize() {
		if (this.n * this.order.length > MAX_JSON_CELLS) {
			throw new TableLoadError(
				'This JSON file is too large to open here',
				`It has more than ${this.n.toLocaleString('en-US')} records with ${this.order.length.toLocaleString('en-US')} fields, more than a browser tab can hold.`,
				'Export fewer fields or records, or convert it to CSV or Parquet.',
				'json-too-large',
			);
		}
	}

	finish(warnings: TableWarning[]): { headers: string[]; columns: RawColumn[] } {
		this.checkSize();
		const cols = this.order.length;
		let incomplete = 0;
		for (let i = 0; i < this.n; i++) if (this.sizes[i] < cols) incomplete++;
		if (this.dropped) warnings.push({ code: 'json-too-many-fields', message: `Only the first ${MAX_COLUMNS} fields were kept; the records have more.` });
		if (this.st.listColumns.size) {
			warnings.push({
				code: 'json-nested-lists',
				message: `${[...this.st.listColumns].slice(0, 3).map((c) => `"${c}"`).join(', ')}${this.st.listColumns.size > 3 ? ' and others' : ''} hold lists of records; they are kept as text.`,
			});
		}
		if (this.st.deepColumns.size) {
			warnings.push({ code: 'json-deep', message: `Fields nested more than ${MAX_DEPTH} levels deep are kept as text (e.g. "${[...this.st.deepColumns][0]}").` });
		}
		if (incomplete && incomplete < this.n) {
			warnings.push({
				code: 'json-missing-fields',
				message: `${incomplete.toLocaleString('en-US')} record${incomplete === 1 ? " doesn't" : "s don't"} have every field; those cells are left blank.`,
			});
		}
		return { headers: [...this.order], columns: this.order.map((k) => this.builders.get(k)!.build()) };
	}
}

/** JSON Lines reader shared by the in-memory and streaming paths. */
class NdjsonReader {
	readonly records = new RecordColumns();
	readonly badLines: number[] = [];
	private nonEmpty = 0;
	private line = 0;
	private partial = '';

	push(text: string, more: boolean) {
		const s = this.partial + text;
		const lines = s.split(/\r?\n/);
		this.partial = more ? (lines.pop() ?? '') : '';
		for (const raw of lines) this.take(raw);
		if (!more && this.partial) this.take(this.partial);
	}

	private take(raw: string) {
		this.line++;
		const l = raw.trim();
		if (!l) return;
		this.nonEmpty++;
		let rec: Json;
		try {
			rec = JSON.parse(l) as Json;
		} catch {
			this.badLines.push(this.line);
			return;
		}
		this.records.add(rec);
	}

	finish(warnings: TableWarning[]) {
		if (this.badLines.length > Math.max(3, this.nonEmpty * 0.1)) {
			throw new TableLoadError(
				'This JSON Lines file has many broken lines',
				`${this.badLines.length} of ${this.nonEmpty} lines are not valid JSON (e.g. line ${this.badLines.slice(0, 3).join(', ')}).`,
				'Each line should hold one complete JSON record. Check how the file was exported.',
				'json-syntax',
			);
		}
		if (this.badLines.length) {
			warnings.push({
				code: 'json-bad-lines',
				message: `Skipped ${this.badLines.length} line${this.badLines.length === 1 ? '' : 's'} that ${this.badLines.length === 1 ? 'is' : 'are'} not valid JSON (line ${this.badLines.slice(0, 3).join(', ')}).`,
			});
		}
		return this.records.finish(warnings);
	}
}

function looksLikeNdjson(text: string): boolean {
	const lines = text.split(/\r?\n/, 50).map((l) => l.trim()).filter(Boolean);
	if (lines.length < 2) return false;
	return lines.every((l) => (l.startsWith('{') && l.endsWith('}')) || (l.startsWith('[') && l.endsWith(']')));
}

interface JsonResult {
	headers: string[];
	columns: RawColumn[];
	hasHeader: boolean;
	label: string;
	path: string;
	encoding: string;
	bytes: number;
}

function finishTable(r: JsonResult, warnings: TableWarning[], opts: JsonOptions): RawTable {
	const count = r.columns[0]?.length ?? 0;
	if (count === 0 || r.headers.length === 0) {
		throw new TableLoadError(
			'This JSON file has no records',
			r.path ? `The array at "${r.path}" is empty.` : 'No records were found in the file.',
			'Check that the file was exported with its data.',
			'no-rows',
		);
	}
	if (r.path) warnings.unshift({ code: 'json-path', message: `Used the ${count.toLocaleString('en-US')} records found at "${r.path}".` });
	opts.onProgress?.(1);
	return {
		headers: r.headers,
		columns: r.columns,
		warnings,
		source: {
			fileName: opts.fileName,
			format: 'json',
			formatLabel: r.label,
			bytes: r.bytes,
			encoding: r.encoding,
			delimiter: '',
			jsonPath: r.path,
			hasHeader: r.hasHeader,
			headerLine: 1,
			skippedLeadingLines: 0,
		},
	};
}

function fromRows(headers: string[], rows: string[][]): RawColumn[] {
	return headers.map((_, c) => {
		const b = new RawColumnBuilder();
		for (const r of rows) b.push(r[c] ?? '');
		return b.build();
	});
}

/** In-memory reader: every shape is supported. */
export function parseJsonBytes(bytes: Uint8Array, opts: JsonOptions): RawTable {
	if (bytes.length === 0) {
		throw new TableLoadError('The file is empty', 'The file has 0 bytes.', 'Check that you picked the right file.', 'empty-file');
	}
	const { text, encoding, warnings: decodeWarnings } = decodeBytes(bytes);
	const warnings: TableWarning[] = [...decodeWarnings];
	if (!text.trim()) throw new TableLoadError('The file is empty', 'There is no data in this file.', 'Check that you picked the right file.', 'empty-file');

	const ext = opts.fileName.toLowerCase().split('.').pop() ?? '';
	let root: Json | undefined;
	const base = { encoding, bytes: bytes.length, hasHeader: true, path: '' };

	if (!(ext === 'ndjson' || ext === 'jsonl')) {
		try {
			root = JSON.parse(text) as Json;
		} catch (e) {
			if (!looksLikeNdjson(text)) throw syntaxError(text, e);
		}
	}
	if (root === undefined) {
		const nd = new NdjsonReader();
		nd.push(text, false);
		const t = nd.finish(warnings);
		return finishTable({ ...base, ...t, label: 'JSON Lines' }, warnings, opts);
	}

	const found = locate(root);
	switch (found.kind) {
		case 'records': {
			const rc = new RecordColumns();
			for (const r of found.records) rc.add(r);
			return finishTable({ ...base, ...rc.finish(warnings), path: found.path, label: 'JSON' }, warnings, opts);
		}
		case 'keyed': {
			const rc = new RecordColumns('key');
			for (const [k, v] of Object.entries(found.obj)) rc.add(v, k);
			const t = rc.finish(warnings);
			warnings.push({ code: 'json-keyed', message: 'Records were stored under keys; the keys are in the "key" column.' });
			return finishTable({ ...base, ...t, label: 'JSON' }, warnings, opts);
		}
		case 'columns': {
			const headers = Object.keys(found.cols);
			const columns = headers.map((h) => {
				const b = new RawColumnBuilder();
				for (const v of found.cols[h] as Json[]) b.push(primitive(v));
				return b.build();
			});
			return finishTable({ ...base, headers, columns, label: 'JSON' }, warnings, opts);
		}
		case 'grid': {
			const grid = found.rows.map((r) => r.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : primitive(v))));
			const shaped = shapeGrid(grid, { hasHeader: opts.hasHeader, unit: 'row', container: 'file' });
			warnings.push(...shaped.warnings);
			return finishTable({ ...base, headers: shaped.headers, columns: shaped.columns, hasHeader: shaped.hasHeader, label: 'JSON' }, warnings, opts);
		}
		case 'single': {
			const m = new Map<string, string>();
			flatten(found.obj, '', m, 0, { listColumns: new Set(), deepColumns: new Set() });
			warnings.push({ code: 'json-single', message: 'The file holds a single record, so it is shown as one row per field.' });
			const headers = ['field', 'value'];
			return finishTable({ ...base, headers, columns: fromRows(headers, [...m.entries()]), label: 'JSON' }, warnings, opts);
		}
	}
}

// ------------------------------------------------------------ streaming reader

/**
 * Splits a top-level JSON array into its elements as text arrives, without
 * holding the whole document. Tracks strings/escapes so brackets and commas
 * inside strings are ignored.
 */
class ArraySplitter {
	private depth = 0;
	private inString = false;
	private escape = false;
	private started = false;
	private ended = false;
	private buf = '';
	private line = 1;
	private elementLine = 1;
	trailing = '';

	constructor(private readonly onElement: (text: string, line: number) => void) {}

	push(text: string) {
		let from = 0;
		for (let i = 0; i < text.length; i++) {
			const c = text.charCodeAt(i);
			if (c === 10) this.line++;
			if (this.ended) {
				if (c > 32) this.trailing += text[i];
				continue;
			}
			if (!this.started) {
				if (c === 91) {
					// [
					this.started = true;
					this.depth = 1;
					from = i + 1;
					this.elementLine = this.line;
				} else if (c > 32) throw new Error('not an array');
				continue;
			}
			if (this.inString) {
				if (this.escape) this.escape = false;
				else if (c === 92) this.escape = true;
				else if (c === 34) this.inString = false;
				continue;
			}
			if (c === 34) this.inString = true;
			else if (c === 123 || c === 91) this.depth++;
			else if (c === 125 || c === 93) {
				this.depth--;
				if (this.depth === 0) {
					this.emit(this.buf + text.slice(from, i), true);
					this.buf = '';
					this.ended = true;
				}
			} else if (c === 44 && this.depth === 1) {
				this.emit(this.buf + text.slice(from, i));
				this.buf = '';
				from = i + 1;
				this.elementLine = this.line;
			}
		}
		if (this.started && !this.ended) this.buf += text.slice(from);
	}

	private elements = 0;

	private emit(s: string, closing = false) {
		const t = s.trim();
		if (t) {
			this.elements++;
			this.onElement(t, this.elementLine);
		} else if (!(closing && this.elements === 0)) {
			// empty element: "[1,,2]" or a trailing comma "[1,2,]" (an empty array "[]" is fine)
			this.onElement('', this.elementLine);
		}
	}

	get complete() {
		return this.ended;
	}
}

/**
 * Streaming reader for large JSON: a top-level array (of objects, arrays or
 * values) or JSON Lines. Other shapes (records nested in a wrapper object) need
 * the whole document; callers fall back to parseJsonBytes for those.
 * Returns null when the file is not a top-level array or JSON Lines.
 */
export async function parseJsonStream(src: ByteSource, opts: JsonOptions): Promise<RawTable | null> {
	if (src.size === 0) throw new TableLoadError('The file is empty', 'The file has 0 bytes.', 'Check that you picked the right file.', 'empty-file');
	const it = src.chunks()[Symbol.asyncIterator]();
	const first = await it.next();
	if (first.done) throw new TableLoadError('The file is empty', 'There is no data in this file.', 'Check that you picked the right file.', 'empty-file');
	const dec = streamDecoder(first.value);
	const warnings: TableWarning[] = [...dec.warnings];
	let read = first.value.length;
	let text = dec.decode(first.value, true);
	const ext = opts.fileName.toLowerCase().split('.').pop() ?? '';
	const head = text.trimStart();
	const ndjson = ext === 'ndjson' || ext === 'jsonl' || looksLikeNdjson(text);
	if (!ndjson && !head.startsWith('[')) return null;

	const base = { encoding: dec.encoding, bytes: src.size, hasHeader: true, path: '' };
	const pump = async (push: (t: string, more: boolean) => void) => {
		push(text, true);
		opts.onProgress?.(Math.min(0.99, read / src.size));
		for (;;) {
			const r = await it.next();
			if (r.done) break;
			read += r.value.length;
			push(dec.decode(r.value, true), true);
			opts.onProgress?.(Math.min(0.99, read / src.size));
		}
		push(dec.decode(new Uint8Array(0), false), false);
		text = '';
	};

	if (ndjson) {
		const nd = new NdjsonReader();
		await pump((t, more) => nd.push(t, more));
		const t = nd.finish(warnings);
		return finishTable({ ...base, ...t, label: 'JSON Lines' }, warnings, opts);
	}

	// Top-level array: the first element decides records / grid / values.
	let mode: 'records' | 'grid' | 'values' | null = null;
	const records = new RecordColumns();
	const grid = new GridBuilder({ hasHeader: opts.hasHeader, unit: 'row', container: 'file' });
	const splitter = new ArraySplitter((elText, line) => {
		if (!elText) throw syntaxError(',]', new Error('Unexpected token \']\''), line - 1);
		let v: Json;
		try {
			v = JSON.parse(elText) as Json;
		} catch (e) {
			throw syntaxError(elText, e, line - 1);
		}
		mode ??= Array.isArray(v) ? 'grid' : isObj(v) ? 'records' : 'values';
		if (mode === 'grid' && Array.isArray(v)) grid.push(v.map((x) => (x !== null && typeof x === 'object' ? JSON.stringify(x) : primitive(x))));
		else records.add(v);
	});
	await pump((t) => splitter.push(t));
	if (!splitter.complete) {
		throw new TableLoadError(
			'This JSON file has a syntax error',
			'The file ends before its closing "]" (it may have been cut off while downloading or exporting).',
			'Download or export the file again, then try again.',
			'json-syntax',
		);
	}
	if (splitter.trailing) {
		throw new TableLoadError(
			'This JSON file has a syntax error',
			`There is extra text after the closing "]" ("${splitter.trailing.slice(0, 20)}").`,
			'Fix it in a text editor or re-export it, then try again.',
			'json-syntax',
		);
	}
	if (mode === 'grid') {
		const shaped = grid.finish();
		warnings.push(...shaped.warnings);
		return finishTable({ ...base, headers: shaped.headers, columns: shaped.columns, hasHeader: shaped.hasHeader, label: 'JSON' }, warnings, opts);
	}
	return finishTable({ ...base, ...records.finish(warnings), label: 'JSON' }, warnings, opts);
}
