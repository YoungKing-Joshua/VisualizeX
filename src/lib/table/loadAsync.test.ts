import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bytesSource } from '@/lib/parsers/csv';
import { parseJsonBytes, parseJsonStream } from '@/lib/parsers/json';
import { TEST_DATA } from '@/lib/testing/fixtures';
import type { MemoryBudget } from './budget';
import { TableLoadError } from './errors';
import { loadBlob, type LoadProgress } from './loadAsync';
import { rawToArray, type StringValues } from './store';
import type { RawTable, Table } from './types';

const fixture = (...p: string[]) => new Uint8Array(readFileSync(join(TEST_DATA, 'fixtures', ...p)));
const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);
const load = async (bytes: Uint8Array, fileName: string, extra = {}) => {
	const r = await loadBlob(blob(bytes), { fileName, hints: { dateOrder: 'dmy' }, ...extra });
	if (r.kind !== 'table') throw new Error('expected a table');
	return r.table;
};
const types = (t: Table) => Object.fromEntries(t.columns.map((c) => [c.name, c.settings.type]));
async function errorCode(p: Promise<unknown>): Promise<string> {
	try {
		await p;
	} catch (e) {
		return e instanceof TableLoadError ? e.code : `not a TableLoadError: ${String(e)}`;
	}
	return 'no error';
}

describe('Parquet', () => {
	it('reads typed columns: timestamps, numbers with gaps, big integers, booleans', async () => {
		const t = await load(fixture('parquet', '70-sensors.parquet'), '70-sensors.parquet');
		expect(t.rowCount).toBe(500);
		expect(t.source.formatLabel).toBe('Parquet');
		expect(types(t)).toEqual({ reading_time: 'date', region: 'category', temperature: 'number', count: 'number', humidity: 'number', device_id: 'id', ok: 'boolean' });
		const time = t.columns.find((c) => c.name === 'reading_time')!;
		expect((time.values as Float64Array)[1]).toBe(Date.UTC(2024, 0, 1, 1));
		expect(t.columns.find((c) => c.name === 'humidity')!.profile.missing).toBe(50);
		expect(t.warnings.map((w) => w.code)).toContain('parquet-bigint');
	});
	it('column chunks that arrive out of order are assembled in row order', async () => {
		const { ColumnAcc } = await import('@/lib/parsers/parquet');
		const acc = new ColumnAcc();
		acc.put(4, [5, 6]);
		acc.put(0, [1, 2]);
		acc.put(2, [3, null]);
		expect(acc.count).toBe(6);
		expect(rawToArray(acc.build(6))).toEqual(['1', '2', '3', '', '5', '6']);
		const text = new ColumnAcc();
		text.put(2, ['c']);
		text.put(0, ['a', 'b']);
		expect(rawToArray(text.build(3))).toEqual(['a', 'b', 'c']);
	});
	it('damaged and fake Parquet files fail clearly', async () => {
		expect(await errorCode(load(fixture('parquet', '71-truncated.parquet'), '71-truncated.parquet'))).toBe('parquet-unreadable');
		expect(await errorCode(load(fixture('parquet', '72-not-parquet.parquet'), '72-not-parquet.parquet'))).toBe('parquet-unreadable');
	});
});

describe('loadBlob routes every format and reports progress', () => {
	it('CSV streams with increasing progress, then profiles', async () => {
		const seen: LoadProgress[] = [];
		await load(fixture('01-clean-sales.csv'), '01-clean-sales.csv', { onProgress: (p: LoadProgress) => seen.push(p) });
		expect(seen[0].stage).toBe('reading');
		expect(seen.some((p) => p.stage === 'parsing')).toBe(true);
		expect(seen[seen.length - 1]).toEqual({ stage: 'profiling', fraction: 1 });
	});
	it('Excel asks for a sheet, then loads it with an estimate (no fake percentage)', async () => {
		const bytes = fixture('excel', '30-multi-sheet.xlsx');
		const first = await loadBlob(blob(bytes), { fileName: 'w.xlsx' });
		expect(first.kind).toBe('choose-sheet');
		const seen: LoadProgress[] = [];
		const t = await load(bytes, 'w.xlsx', { sheet: 'Sales', onProgress: (p: LoadProgress) => seen.push(p) });
		expect(t.rowCount).toBe(7);
		const parse = seen.find((p) => p.stage === 'parsing')!;
		expect(parse.fraction).toBeNull();
		expect(parse.estimateMs).toBeGreaterThan(0);
	});
	it('small JSON uses the whole-document reader (all shapes)', async () => {
		const t = await load(fixture('json', '51-wrapped.json'), '51-wrapped.json');
		expect(t.source.jsonPath).toBe('data.items');
	});
});

describe('memory check refuses before reading', () => {
	const tiny: MemoryBudget = { bytes: 64 * 1024 * 1024, basis: 'a test budget', mobile: true };
	it('a file that would not fit is refused with sizes and a suggestion', async () => {
		const big = new Uint8Array(30 * 1024 * 1024).fill(0x61); // 30 MB of text
		try {
			await loadBlob(blob(big), { fileName: 'big.csv', budget: tiny });
			throw new Error('expected refusal');
		} catch (e) {
			expect(e).toBeInstanceOf(TableLoadError);
			const err = e as TableLoadError;
			expect(err.code).toBe('too-large-for-device');
			expect(err.message).toMatch(/30 MB file would need about \d+ MB/);
			expect(err.message).toMatch(/nothing crashed/);
			expect(err.hint.length).toBeGreaterThan(20);
		}
	});
	it('small files load under the same budget', async () => {
		const t = await load(fixture('01-clean-sales.csv'), 'a.csv', { budget: tiny });
		expect(t.rowCount).toBe(180);
	});
});

function snap(raw: RawTable) {
	return { headers: raw.headers, columns: raw.columns!.map((c) => rawToArray(c)), warnings: raw.warnings.map((w) => w.code), label: raw.source.formatLabel };
}

describe('streaming JSON gives exactly the in-memory result', () => {
	for (const name of ['50-array-of-objects.json', '52-records.ndjson', '55-array-of-arrays.json', '58-primitives.json', '60-orders-nested.json']) {
		it(name, async () => {
			const bytes = fixture('json', name);
			const mem = snap(parseJsonBytes(bytes, { fileName: name }));
			for (const chunk of [5, 64, 4096]) {
				const s = await parseJsonStream(bytesSource(bytes, chunk), { fileName: name });
				expect(s, `${name} @ ${chunk}`).not.toBeNull();
				expect(snap(s!), `${name} @ ${chunk}`).toEqual(mem);
			}
		});
	}
	it('a wrapper object needs the whole document (returns null)', async () => {
		expect(await parseJsonStream(bytesSource(fixture('json', '51-wrapped.json'), 64), { fileName: '51-wrapped.json' })).toBeNull();
	});
	it('syntax errors, cut-off files and trailing text', async () => {
		expect(await errorCode(parseJsonStream(bytesSource(fixture('json', '56-syntax-error.json'), 8), { fileName: 'x.json' }))).toBe('json-syntax');
		expect(await errorCode(parseJsonStream(bytesSource(new TextEncoder().encode('[{"a":1},{"a":2}'), 4), { fileName: 'x.json' }))).toBe('json-syntax');
		expect(await errorCode(parseJsonStream(bytesSource(new TextEncoder().encode('[{"a":1}] junk'), 4), { fileName: 'x.json' }))).toBe('json-syntax');
		expect(await errorCode(parseJsonStream(bytesSource(new TextEncoder().encode('[]'), 4), { fileName: 'x.json' }))).toBe('no-rows');
	});
	it('brackets and commas inside strings do not split records', async () => {
		const text = JSON.stringify([{ note: 'a, [b] {c} "d"' }, { note: 'e\\"]f' }]);
		const s = await parseJsonStream(bytesSource(new TextEncoder().encode(text), 3), { fileName: 'x.json' });
		expect(rawToArray(s!.columns![0])).toEqual(['a, [b] {c} "d"', 'e\\"]f']);
	});
});

describe('compact storage keeps values correct', () => {
	it('category values come back as labels', async () => {
		const t = await load(fixture('01-clean-sales.csv'), 'a.csv');
		const region = t.columns.find((c) => c.name === 'region')!;
		expect(['North', 'South', 'East', 'West']).toContain((region.values as StringValues).get(0));
	});
});
