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
 */

import { TableLoadError } from '@/lib/table/errors';
import type { RawTable, TableWarning } from '@/lib/table/types';
import { decodeBytes } from './csv';
import { shapeGrid } from './grid';

export interface JsonOptions {
	fileName: string;
	hasHeader?: boolean;
	onProgress?: (fraction: number) => void;
}

const MAX_DEPTH = 5;
const MAX_COLUMNS = 1000;
export const MAX_JSON_CELLS = 20_000_000;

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

export function syntaxError(text: string, err: unknown): TableLoadError {
	const raw = err instanceof Error ? err.message : String(err);
	const what = describeJsonError(raw);
	let where = '';
	const lc = /line (\d+) column (\d+)/.exec(raw);
	const pos = /position (\d+)/.exec(raw);
	if (lc) where = ` near line ${lc[1]}`;
	else if (pos) where = ` near line ${lineOf(text, Number(pos[1]))}`;
	let cause = '';
	const trailing = /,\s*[\]}]/.exec(text);
	if (trailing) {
		cause = ` There is a comma just before a closing bracket on line ${lineOf(text, trailing.index)}, which JSON does not allow.`;
		if (!where) where = ` near line ${lineOf(text, trailing.index)}`;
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

function recordsToTable(records: Json[], warnings: TableWarning[], prefixColumn?: { name: string; values: string[] }): { headers: string[]; rows: string[][] } {
	const st: FlattenState = { listColumns: new Set(), deepColumns: new Set() };
	const flat: Map<string, string>[] = new Array(records.length);
	const keys: string[] = prefixColumn ? [prefixColumn.name] : [];
	const seen = new Set(keys);
	let dropped = 0;
	for (let i = 0; i < records.length; i++) {
		const m = new Map<string, string>();
		if (prefixColumn) m.set(prefixColumn.name, prefixColumn.values[i]);
		const rec = records[i];
		if (isObj(rec)) flatten(rec, '', m, 0, st);
		else flatten(rec, 'value', m, 0, st);
		for (const k of m.keys()) {
			if (seen.has(k)) continue;
			if (keys.length >= MAX_COLUMNS) {
				dropped++;
				continue;
			}
			seen.add(k);
			keys.push(k);
		}
		flat[i] = m;
	}
	if (records.length * keys.length > MAX_JSON_CELLS) {
		throw new TableLoadError(
			'This JSON file is too large to open here',
			`It has ${records.length.toLocaleString('en-US')} records and ${keys.length.toLocaleString('en-US')} fields, more than this version can hold in a browser tab.`,
			'Export fewer fields or records, or convert it to CSV. Support for very large files is planned.',
			'json-too-large',
		);
	}
	let incomplete = 0;
	const rows = flat.map((m) => {
		if (m.size < keys.length) incomplete++;
		return keys.map((k) => m.get(k) ?? '');
	});
	if (dropped) warnings.push({ code: 'json-too-many-fields', message: `Only the first ${MAX_COLUMNS} fields were kept; the records have more.` });
	if (st.listColumns.size) {
		warnings.push({
			code: 'json-nested-lists',
			message: `${[...st.listColumns].slice(0, 3).map((c) => `"${c}"`).join(', ')}${st.listColumns.size > 3 ? ' and others' : ''} hold lists of records; they are kept as text.`,
		});
	}
	if (st.deepColumns.size) {
		warnings.push({ code: 'json-deep', message: `Fields nested more than ${MAX_DEPTH} levels deep are kept as text (e.g. "${[...st.deepColumns][0]}").` });
	}
	if (incomplete && incomplete < records.length) {
		warnings.push({
			code: 'json-missing-fields',
			message: `${incomplete.toLocaleString('en-US')} record${incomplete === 1 ? " doesn't" : "s don't"} have every field; those cells are left blank.`,
		});
	}
	return { headers: keys, rows };
}

function parseNdjson(text: string, opts: JsonOptions): { records: Json[]; badLines: number[] } {
	const records: Json[] = [];
	const badLines: number[] = [];
	const lines = text.split(/\r?\n/);
	let nonEmpty = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].trim();
		if (!line) continue;
		nonEmpty++;
		try {
			records.push(JSON.parse(line) as Json);
		} catch {
			badLines.push(i + 1);
		}
		if (opts.onProgress && i % 20000 === 0) opts.onProgress(Math.min(0.99, i / lines.length));
	}
	if (badLines.length > Math.max(3, nonEmpty * 0.1)) {
		throw new TableLoadError(
			'This JSON Lines file has many broken lines',
			`${badLines.length} of ${nonEmpty} lines are not valid JSON (e.g. line ${badLines.slice(0, 3).join(', ')}).`,
			'Each line should hold one complete JSON record. Check how the file was exported.',
			'json-syntax',
		);
	}
	return { records, badLines };
}

function looksLikeNdjson(text: string): boolean {
	const lines = text.split(/\r?\n/, 50).map((l) => l.trim()).filter(Boolean);
	if (lines.length < 2) return false;
	return lines.every((l) => (l.startsWith('{') && l.endsWith('}')) || (l.startsWith('[') && l.endsWith(']')));
}

export function parseJsonBytes(bytes: Uint8Array, opts: JsonOptions): RawTable {
	if (bytes.length === 0) {
		throw new TableLoadError('The file is empty', 'The file has 0 bytes.', 'Check that you picked the right file.', 'empty-file');
	}
	const { text, encoding, warnings: decodeWarnings } = decodeBytes(bytes);
	const warnings: TableWarning[] = [...decodeWarnings];
	if (!text.trim()) throw new TableLoadError('The file is empty', 'There is no data in this file.', 'Check that you picked the right file.', 'empty-file');

	const ext = opts.fileName.toLowerCase().split('.').pop() ?? '';
	let records: Json[] | null = null;
	let root: Json | undefined;
	let label = 'JSON';
	let path = '';

	const ndjsonByName = ext === 'ndjson' || ext === 'jsonl';
	if (!ndjsonByName) {
		try {
			root = JSON.parse(text) as Json;
		} catch (e) {
			if (!looksLikeNdjson(text)) throw syntaxError(text, e);
		}
	}
	if (root === undefined) {
		const nd = parseNdjson(text, opts);
		records = nd.records;
		label = 'JSON Lines';
		if (nd.badLines.length) warnings.push({ code: 'json-bad-lines', message: `Skipped ${nd.badLines.length} line${nd.badLines.length === 1 ? '' : 's'} that ${nd.badLines.length === 1 ? 'is' : 'are'} not valid JSON (line ${nd.badLines.slice(0, 3).join(', ')}).` });
	}

	let headers: string[];
	let rows: string[][];
	let hasHeader = true;
	if (records) {
		({ headers, rows } = recordsToTable(records, warnings));
	} else {
		const found = locate(root as Json);
		switch (found.kind) {
			case 'records':
				path = found.path;
				({ headers, rows } = recordsToTable(found.records, warnings));
				break;
			case 'keyed': {
				const keys = Object.keys(found.obj);
				({ headers, rows } = recordsToTable(Object.values(found.obj), warnings, { name: 'key', values: keys }));
				warnings.push({ code: 'json-keyed', message: 'Records were stored under keys; the keys are in the "key" column.' });
				break;
			}
			case 'columns': {
				headers = Object.keys(found.cols);
				const n = (Object.values(found.cols)[0] as Json[]).length;
				rows = Array.from({ length: n }, (_, i) => headers.map((h) => primitive((found.cols[h] as Json[])[i])));
				break;
			}
			case 'grid': {
				const grid = found.rows.map((r) => r.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : primitive(v))));
				const shaped = shapeGrid(grid, { hasHeader: opts.hasHeader, unit: 'row', container: 'file' });
				headers = shaped.headers;
				rows = shaped.rows;
				hasHeader = shaped.hasHeader;
				warnings.push(...shaped.warnings);
				break;
			}
			case 'single': {
				const m = new Map<string, string>();
				flatten(found.obj, '', m, 0, { listColumns: new Set(), deepColumns: new Set() });
				headers = ['field', 'value'];
				rows = [...m.entries()].map(([k, v]) => [k, v]);
				warnings.push({ code: 'json-single', message: 'The file holds a single record, so it is shown as one row per field.' });
				break;
			}
		}
	}

	if (rows.length === 0 || headers.length === 0) {
		throw new TableLoadError(
			'This JSON file has no records',
			path ? `The array at "${path}" is empty.` : 'No records were found in the file.',
			'Check that the file was exported with its data.',
			'no-rows',
		);
	}
	if (path) warnings.unshift({ code: 'json-path', message: `Used the ${rows.length.toLocaleString('en-US')} records found at "${path}".` });

	opts.onProgress?.(1);
	return {
		headers,
		rows,
		warnings,
		source: {
			fileName: opts.fileName,
			format: 'json',
			formatLabel: label,
			bytes: bytes.length,
			encoding,
			delimiter: '',
			jsonPath: path,
			hasHeader,
			headerLine: 1,
			skippedLeadingLines: 0,
		},
	};
}
