/**
 * RawTable (strings from any parser) -> Table (named, profiled, typed columns).
 */

import { defaultSettings, profileColumn, type ProfileHints } from '@/lib/profile/profile';
import { isMissing, parseBoolean, parseDate, parseNumber } from '@/lib/profile/values';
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

/** Parse every raw cell of a column into values for the given settings. */
export function materialize(raw: string[], settings: ColumnSettings, yearLike = false): Materialized {
	const n = raw.length;
	let invalid = 0;
	const invalidSamples: string[] = [];
	const bad = (v: string) => {
		invalid++;
		if (invalidSamples.length < INVALID_SAMPLE_LIMIT && !invalidSamples.includes(v.trim())) invalidSamples.push(v.trim());
	};

	switch (settings.type) {
		case 'number': {
			const out = new Float64Array(n);
			for (let i = 0; i < n; i++) {
				const v = raw[i];
				if (isMissing(v)) {
					out[i] = NaN;
					continue;
				}
				const x = parseNumber(v, settings.decimal);
				if (x === null) {
					out[i] = NaN;
					bad(v);
				} else out[i] = x;
			}
			return { values: out, invalid, invalidSamples };
		}
		case 'date': {
			const out = new Float64Array(n);
			const opts = { order: settings.dateOrder, allowYearOnly: true };
			for (let i = 0; i < n; i++) {
				const v = raw[i];
				if (isMissing(v)) {
					out[i] = NaN;
					continue;
				}
				let t: number | null = null;
				if (settings.epoch) {
					const x = parseNumber(v, '.');
					if (x !== null) t = settings.epoch === 's' ? x * 1000 : x;
				} else {
					t = parseDate(v, opts);
					if (t === null && yearLike) {
						const x = parseNumber(v, '.');
						if (x !== null && Number.isInteger(x)) t = Date.UTC(x, 0, 1);
					}
				}
				if (t === null) {
					out[i] = NaN;
					bad(v);
				} else out[i] = t;
			}
			return { values: out, invalid, invalidSamples };
		}
		case 'boolean': {
			const out = new Float64Array(n);
			for (let i = 0; i < n; i++) {
				const v = raw[i];
				if (isMissing(v)) {
					out[i] = NaN;
					continue;
				}
				const b = parseBoolean(v, true);
				if (b === null) {
					out[i] = NaN;
					bad(v);
				} else out[i] = b;
			}
			return { values: out, invalid, invalidSamples };
		}
		default: {
			const out: (string | null)[] = new Array(n);
			for (let i = 0; i < n; i++) {
				const v = raw[i];
				out[i] = isMissing(v) ? null : v.trim();
			}
			return { values: out, invalid: 0, invalidSamples: [] };
		}
	}
}

export function buildTable(rawTable: RawTable, hints: ProfileHints): Table {
	const names = cleanHeaders(rawTable.headers);
	const rowCount = rawTable.rows.length;
	const columns: Column[] = names.map((name, ci) => {
		const raw: string[] = new Array(rowCount);
		for (let r = 0; r < rowCount; r++) raw[r] = rawTable.rows[r][ci] ?? '';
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
