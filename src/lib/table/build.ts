/**
 * RawTable (strings from any parser) -> Table (named, profiled, typed columns).
 */

import { defaultSettings, profileColumn, type ProfileHints } from '@/lib/profile/profile';
import { isMissing, parseBoolean, parseDate, parseNumber } from '@/lib/profile/values';
import { ArrayRaw, DictRaw, DictValues, LazyValues, NumberRaw, RawColumnBuilder, type RawColumn } from './store';
import type { Column, ColumnSettings, RawTable, Table } from './types';

const INVALID_SAMPLE_LIMIT = 5;

/** Trim, fill empty and de-duplicate header names. */
export function cleanHeaders(headers: string[]): string[] {
	const used = new Map<string, number>();
	return headers.map((h, i) => {
		let name = (h ?? '').replace(/\s+/g, ' ').trim();
		if (!name) name = `Column ${i + 1}`;
		const key = name.toLowerCase();
		const seen = used.get(key) ?? 0;
		used.set(key, seen + 1);
		if (seen > 0) {
			let n = seen + 1;
			while (used.has(`${key} (${n})`)) n++;
			name = `${name} (${n})`;
			used.set(name.toLowerCase(), 1);
		}
		return name;
	});
}

export interface Materialized {
	values: Column['values'];
	invalid: number;
	invalidSamples: string[];
}

/** Parser for one non-missing cell under the given settings: number, or null when unreadable. */
function numericParser(settings: ColumnSettings, yearLike: boolean): (v: string) => number | null {
	switch (settings.type) {
		case 'number':
			return (v) => parseNumber(v, settings.decimal);
		case 'boolean':
			return (v) => parseBoolean(v, true);
		case 'date': {
			if (settings.epoch) {
				const scale = settings.epoch === 's' ? 1000 : 1;
				return (v) => {
					const x = parseNumber(v, '.');
					return x === null ? null : x * scale;
				};
			}
			const opts = { order: settings.dateOrder, allowYearOnly: true };
			return (v) => {
				const t = parseDate(v, opts);
				if (t !== null || !yearLike) return t;
				const x = parseNumber(v, '.');
				return x !== null && Number.isInteger(x) ? Date.UTC(x, 0, 1) : null;
			};
		}
		default:
			return () => null;
	}
}

/** Parse every raw cell of a column into values for the given settings. */
export function materialize(input: RawColumn | string[], settings: ColumnSettings, yearLike = false): Materialized {
	const raw = Array.isArray(input) ? new ArrayRaw(input) : input;
	const n = raw.length;
	let invalid = 0;
	const invalidSamples: string[] = [];
	const bad = (v: string, count = 1) => {
		invalid += count;
		const t = v.trim();
		if (invalidSamples.length < INVALID_SAMPLE_LIMIT && !invalidSamples.includes(t)) invalidSamples.push(t);
	};

	if (settings.type === 'number' && raw instanceof NumberRaw) {
		// Typed source (Parquet): the numbers are the values; nothing to parse.
		return { values: raw.nums, invalid: 0, invalidSamples: [] };
	}
	if (settings.type === 'number' || settings.type === 'date' || settings.type === 'boolean') {
		const parse = numericParser(settings, yearLike);
		const out = new Float64Array(n);
		if (raw instanceof DictRaw) {
			// Parse each distinct value once.
			const dictVals = new Float64Array(raw.dict.length);
			const counts = new Uint32Array(raw.dict.length);
			for (let i = 0; i < n; i++) counts[raw.codes[i]]++;
			raw.dict.forEach((s, c) => {
				if (isMissing(s)) dictVals[c] = NaN;
				else {
					const x = parse(s);
					dictVals[c] = x === null ? NaN : x;
					if (x === null && counts[c]) bad(s, counts[c]);
				}
			});
			for (let i = 0; i < n; i++) out[i] = dictVals[raw.codes[i]];
			return { values: out, invalid, invalidSamples };
		}
		for (let i = 0; i < n; i++) {
			const v = raw.get(i);
			if (isMissing(v)) {
				out[i] = NaN;
				continue;
			}
			const x = parse(v);
			if (x === null) {
				out[i] = NaN;
				bad(v);
			} else out[i] = x;
		}
		return { values: out, invalid, invalidSamples };
	}

	if (settings.type === 'category') {
		// Labels as dictionary codes: a few bytes per row instead of a string reference.
		const codes = new Int32Array(n);
		const dict: string[] = [];
		const index = new Map<string, number>();
		const codeOf = (s: string): number => {
			if (isMissing(s)) return -1;
			const t = s.trim();
			let c = index.get(t);
			if (c === undefined) {
				c = dict.length;
				index.set(t, c);
				dict.push(t);
			}
			return c;
		};
		if (raw instanceof DictRaw) {
			const map = raw.dict.map(codeOf);
			for (let i = 0; i < n; i++) codes[i] = map[raw.codes[i]];
		} else {
			for (let i = 0; i < n; i++) codes[i] = codeOf(raw.get(i));
		}
		return { values: new DictValues(codes, dict), invalid: 0, invalidSamples: [] };
	}

	// text / id: read on demand from the raw text (no copy).
	return { values: new LazyValues(raw, isMissing), invalid: 0, invalidSamples: [] };
}

/** Turn row-major cells into compact columns. Rows are released as they are consumed. */
function columnsFromRows(rows: string[][], width: number): RawColumn[] {
	const builders = Array.from({ length: width }, () => new RawColumnBuilder());
	for (let r = 0; r < rows.length; r++) {
		const row = rows[r];
		for (let c = 0; c < width; c++) builders[c].push(row[c] ?? '');
	}
	return builders.map((b) => b.build());
}

export function buildTable(rawTable: RawTable, hints: ProfileHints, onColumn?: (fraction: number) => void): Table {
	const names = cleanHeaders(rawTable.headers);
	const rawColumns = rawTable.columns ?? columnsFromRows(rawTable.rows ?? [], names.length);
	const rowCount = rawColumns[0]?.length ?? 0;
	const columns: Column[] = names.map((name, ci) => {
		onColumn?.(ci / names.length);
		const raw = rawColumns[ci];
		const profile = profileColumn(name, raw, hints);
		const settings = defaultSettings(profile);
		const m = materialize(raw, settings, profile.yearLike);
		return {
			key: `c${ci}`,
			name,
			originalName: rawTable.headers[ci] ?? '',
			raw,
			profile,
			settings,
			overridden: false,
			...m,
		};
	});
	const warnings = [...rawTable.warnings];
	const renamed = names.filter((n, i) => n !== (rawTable.headers[i] ?? '').trim()).length;
	if (renamed && rawTable.source.hasHeader) {
		warnings.push({
			code: 'headers-renamed',
			message: `${renamed} column name${renamed === 1 ? ' was' : 's were'} empty or repeated and ${renamed === 1 ? 'has' : 'have'} been renamed (e.g. "Column 3", "Value (2)").`,
		});
	}
	return {
		name: rawTable.source.fileName,
		rowCount,
		columns,
		warnings,
		source: rawTable.source,
	};
}

/** Return a copy of the column with new settings applied (type override etc.). */
export function applySettings(column: Column, patch: Partial<ColumnSettings>): Column {
	const settings: ColumnSettings = { ...column.settings, ...patch };
	if (patch.type && patch.type !== 'date') settings.epoch = undefined;
	if (patch.type === 'date' && column.profile.epoch) settings.epoch = column.profile.epoch;
	const inferred = defaultSettings(column.profile);
	const overridden =
		settings.type !== inferred.type ||
		settings.decimal !== inferred.decimal ||
		settings.dateOrder !== inferred.dateOrder;
	return {
		...column,
		settings,
		overridden,
		...materialize(column.raw, settings, column.profile.yearLike && settings.type === 'date'),
	};
}
