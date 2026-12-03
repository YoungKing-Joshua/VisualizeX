import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TableLoadError } from '@/lib/table/errors';
import { rawToArray } from '@/lib/table/store';
import type { RawTable } from '@/lib/table/types';
import { TEST_DATA } from '@/lib/testing/fixtures';
import { bytesSource, parseCsvBytes, parseCsvStream } from './csv';

const enc = new TextEncoder();

function snapshot(raw: RawTable) {
	return {
		headers: raw.headers,
		columns: raw.columns!.map((c) => rawToArray(c)),
		warnings: raw.warnings.map((w) => w.message),
		source: raw.source,
	};
}

async function both(bytes: Uint8Array, fileName: string, chunk: number) {
	const run = async <T,>(fn: () => T | Promise<T>) => {
		try {
			return { ok: snapshot((await fn()) as RawTable) };
		} catch (e) {
			return { error: e instanceof TableLoadError ? e.code : String(e) };
		}
	};
	return [await run(() => parseCsvBytes(bytes, { fileName })), await run(() => parseCsvStream(bytesSource(bytes, chunk), { fileName }))];
}

describe('streaming CSV gives exactly the in-memory result', () => {
	const dirs = [join(TEST_DATA, 'fixtures'), join(TEST_DATA, 'fixtures', 'text')];
	const files = dirs.flatMap((d) => readdirSync(d, { withFileTypes: true }).filter((f) => f.isFile() && /\.(csv|txt|tsv)$/.test(f.name)).map((f) => join(d, f.name)));
	for (const file of files) {
		const name = file.split(/[\\/]/).pop()!;
		if (name === '15-excel-renamed.csv') continue; // a zip: routed to the spreadsheet reader, not CSV
		it(name, async () => {
			const bytes = new Uint8Array(readFileSync(file));
			for (const chunk of [7, 64, 4096]) {
				const [mem, stream] = await both(bytes, name, chunk);
				expect(stream, `${name} @ ${chunk}-byte chunks`).toEqual(mem);
			}
		});
	}
});

describe('streaming beyond the detection window', () => {
	// 5,000 rows: title lines, blank lines, a column that appears at row 3000, notes and a Total row at the end.
	const lines = ['Sensor export', 'Generated 2024-05-01', '', 'id,zone,value'];
	for (let i = 1; i <= 5000; i++) {
		if (i % 1000 === 0) lines.push('');
		lines.push(i === 3000 ? `${i},Z${i % 4},${i / 10},late extra` : `${i},Z${i % 4},${i / 10}`);
	}
	lines.push('Total,,250250', 'Source: plant historian');
	const csv = lines.join('\n') + '\n';

	it('handles layout, a late extra column, footers and the Total row the same in both readers', async () => {
		const bytes = enc.encode(csv);
		const mem = parseCsvBytes(bytes, { fileName: 'x.csv' });
		const stream = await parseCsvStream(bytesSource(bytes, 1000), { fileName: 'x.csv' });
		expect(snapshot(stream)).toEqual(snapshot(mem));

		expect(stream.headers).toEqual(['id', 'zone', 'value', '']);
		const cols = stream.columns!.map((c) => rawToArray(c));
		expect(cols[0].length).toBe(5000);
		expect(cols[3][2999]).toBe('late extra');
		expect(cols[3][0]).toBe('');
		expect(cols[0][4999]).toBe('5000');
		const codes = stream.warnings.map((w) => w.code);
		expect(codes).toEqual(expect.arrayContaining(['preamble-skipped', 'blank-rows', 'ragged-long', 'footer-skipped', 'total-row-skipped']));
	});

	it('reports progress per chunk', async () => {
		// ~600 KB, well past the 64 KB read up front for encoding/delimiter detection
		const big = 'a,b,c\n' + Array.from({ length: 40000 }, (_, i) => `${i},x${i % 7},${i * 3}`).join('\n') + '\n';
		const seen: number[] = [];
		await parseCsvStream(bytesSource(enc.encode(big), 32768), { fileName: 'x.csv', onProgress: (f) => seen.push(f) });
		expect(seen.length).toBeGreaterThan(5);
		expect(seen[seen.length - 1]).toBe(1);
		expect([...seen].sort((a, b) => a - b)).toEqual(seen);
	});

	it('multi-byte characters split across chunk boundaries survive', async () => {
		const text = 'city,note\n' + Array.from({ length: 300 }, (_, i) => `Besançon ${i},café — “ok” ✓`).join('\n') + '\n';
		const stream = await parseCsvStream(bytesSource(enc.encode(text), 5), { fileName: 'x.csv' });
		expect(rawToArray(stream.columns![1]).every((s) => s === 'café — “ok” ✓')).toBe(true);
		expect(stream.warnings.map((w) => w.code)).not.toContain('encoding-replaced');
	});
});
