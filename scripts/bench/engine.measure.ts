/**
 * Engine benchmarks on a large file (BENCH_FILE). Each test is selected with -t:
 *   baseline  - load time per stage, heap retained, worker->page copy cost
 *   profile   - per-column profiling / materializing cost
 *   charts    - chart preparation (aggregation, binning) times
 */
import { readFileSync, statSync } from 'node:fs';
import { serialize } from 'node:v8';
import { it } from 'vitest';
import { prepareChart } from '@/lib/charts/prepare';
import { emptySpec, type ChartSpec } from '@/lib/charts/spec';
import { parseCsvBytes } from '@/lib/parsers/csv';
import { defaultSettings, profileColumn } from '@/lib/profile/profile';
import { materialize } from '@/lib/table/build';
import { loadTable } from '@/lib/table/load';

const FILE = process.env.BENCH_FILE ?? 'test-data/generated/big-1m.csv';
const gc = (globalThis as { gc?: () => void }).gc ?? (() => undefined);
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(0)} MB`;
const heap = () => {
	gc();
	const m = process.memoryUsage();
	return m.heapUsed + m.arrayBuffers;
};
const log = (...a: unknown[]) => console.log('[bench]', ...a);

it('baseline', () => {
	const before = heap();
	const bytes = new Uint8Array(readFileSync(FILE));
	const t0 = performance.now();
	const marks: Record<string, number> = {};
	const table = loadTable(bytes, {
		fileName: FILE,
		hints: { dateOrder: 'dmy' },
		onProgress: (stage, f) => {
			if (f === 0 || f === 1) marks[`${stage}:${f}`] = Math.round(performance.now() - t0);
		},
	});
	const total = performance.now() - t0;
	const retained = heap() - before - bytes.byteLength;
	const t1 = performance.now();
	const cloned = serialize(table);
	log(`${FILE} (${mb(statSync(FILE).size)}): ${table.rowCount} rows x ${table.columns.length} cols`);
	log(`total ${Math.round(total)} ms`, marks);
	log(`retained by Table (excl. file bytes): ${mb(retained)}; structured clone ${Math.round(performance.now() - t1)} ms, ${mb(cloned.byteLength)}`);
});

it('profile', () => {
	const raw = parseCsvBytes(new Uint8Array(readFileSync(FILE)), { fileName: 'x.csv' });
	for (let c = 0; c < raw.headers.length; c++) {
		const col = raw.rows!.map((r) => r[c]);
		const t0 = performance.now();
		const p = profileColumn(raw.headers[c], col, { decimal: '.', dateOrder: 'dmy' });
		const t1 = performance.now();
		materialize(col, defaultSettings(p), p.yearLike);
		log(`${raw.headers[c].padEnd(10)} ${p.inferredType.padEnd(9)} profile ${Math.round(t1 - t0)} ms  materialize ${Math.round(performance.now() - t1)} ms`);
	}
});

it('stream', async () => {
	// Streaming CSV from disk into a Table: time and peak heap (sampled between chunks).
	const { createReadStream } = await import('node:fs');
	const { parseCsvStream } = await import('@/lib/parsers/csv');
	const { buildTable } = await import('@/lib/table/build');
	const before = heap();
	let peak = 0;
	const sample = () => {
		const m = process.memoryUsage();
		peak = Math.max(peak, m.heapUsed + m.arrayBuffers - before);
	};
	const timer = setInterval(sample, 20);
	const size = statSync(FILE).size;
	const src = {
		size,
		async *chunks() {
			for await (const b of createReadStream(FILE, { highWaterMark: 4 * 1024 * 1024 })) {
				sample();
				yield new Uint8Array(b as Buffer);
			}
		},
	};
	const t0 = performance.now();
	const raw = await parseCsvStream(src, { fileName: FILE });
	const t1 = performance.now();
	sample();
	const table = buildTable(raw, { decimal: '.', dateOrder: 'dmy' });
	const t2 = performance.now();
	clearInterval(timer);
	sample();
	log(`stream ${FILE} (${mb(size)}): parse ${Math.round(t1 - t0)} ms + profile ${Math.round(t2 - t1)} ms = ${Math.round(t2 - t0)} ms; peak heap ~${mb(peak)}; retained ${mb(heap() - before)} (${table.rowCount} rows)`);
});

it('parquet-order', async () => {
	// How hyparquet delivers chunks: order and coverage per column.
	const { parquetRead } = await import('hyparquet');
	const { compressors } = await import('hyparquet-compressors');
	const buf = readFileSync(process.env.BENCH_PARQUET ?? 'test-data/generated/big-1m.parquet');
	const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
	const seen: string[] = [];
	await parquetRead({
		file: ab,
		compressors,
		onChunk: ({ columnName, rowStart, rowEnd, columnData }) => {
			if (columnName === 'reading') seen.push(`${rowStart}-${rowEnd}(${columnData.length})`);
		},
	});
	log('reading chunks:', seen.join(' '));
	const { parseParquet, bytesAsyncBuffer, blobAsyncBuffer } = await import('@/lib/parsers/parquet');
	const raw = await parseParquet(bytesAsyncBuffer(new Uint8Array(buf)), { fileName: 'x', bytes: buf.length });
	log('parseParquet rows (in-memory buffer):', raw.columns![0].length);
	const order: string[] = [];
	await parquetRead({
		file: blobAsyncBuffer(new Blob([buf])),
		compressors,
		onChunk: ({ columnName, rowStart }) => {
			if (columnName === 'reading') order.push(String(rowStart));
		},
	});
	log('chunk order via Blob slices:', order.join(' '));
	try {
		const raw2 = await parseParquet(blobAsyncBuffer(new Blob([buf])), { fileName: 'x', bytes: buf.length });
		log('parseParquet rows (Blob):', raw2.columns![0].length);
	} catch (e) {
		log('parseParquet (Blob) failed:', (e as Error).message);
	}
});

it('peak', async () => {
	// Peak process memory to load BENCH_FILE through the worker's loader (run one file per process).
	const { loadBlob } = await import('@/lib/table/loadAsync');
	const { openAsBlob } = await import('node:fs');
	gc();
	const rss0 = process.resourceUsage().maxRSS * 1024;
	const blob = await openAsBlob(FILE); // disk-backed, like a browser File
	const t0 = performance.now();
	let parseEnd = 0;
	const r = await loadBlob(blob, {
		fileName: FILE,
		hints: { dateOrder: 'dmy' },
		onProgress: (p) => {
			if (p.stage === 'profiling' && p.fraction === 0) parseEnd = performance.now();
		},
	});
	const t1 = performance.now();
	const peak = process.resourceUsage().maxRSS * 1024 - rss0;
	gc();
	const m = process.memoryUsage();
	const rows = r.kind === 'table' ? r.table.rowCount : 0;
	log(
		`PEAK ${FILE} size=${mb(statSync(FILE).size)} rows=${rows} parse=${Math.round(parseEnd - t0)}ms profile=${Math.round(t1 - parseEnd)}ms total=${Math.round(t1 - t0)}ms peakRSS+=${mb(peak)} heldAfterGC=${mb(m.heapUsed + m.arrayBuffers)}`,
	);
});

it('memory', () => {
	// Where does a large Table's memory go, and what would compact storage save?
	const base = heap();
	let raw: ReturnType<typeof parseCsvBytes> | null = parseCsvBytes(new Uint8Array(readFileSync(FILE)), { fileName: 'x.csv' });
	const n = raw.rows!.length;
	const ncol = raw.headers.length;
	const rowsOnly = heap() - base;
	// (a) columns of separate strings, as today (raw only); the row arrays are dropped
	let cols: string[][] | null = Array.from({ length: ncol }, (_, c) => raw!.rows!.map((r) => r[c]));
	raw = null;
	const a = heap() - base;
	log(`parsed rows (string[][]) ${mb(rowsOnly)}`);
	// (b) interned (dictionary) strings for low-cardinality columns
	const interned = cols.map((col) => {
		const dict = new Map<string, string>();
		for (const v of col) if (!dict.has(v)) dict.set(v, v);
		return dict.size <= 65536 ? col.map((v) => dict.get(v)!) : col;
	});
	cols = null;
	const b = heap() - base;
	// (c) dictionary codes for low-cardinality columns, UTF-8 bytes + offsets for the rest
	const enc = new TextEncoder();
	const compact = interned.map((col) => {
		const dict = new Map<string, number>();
		for (const v of col) if (!dict.has(v)) dict.set(v, dict.size);
		if (dict.size <= 65536) {
			const codes = new Uint16Array(n);
			col.forEach((v, i) => (codes[i] = dict.get(v)!));
			return { codes, dict: [...dict.keys()] };
		}
		const bytes = enc.encode(col.join(''));
		const offsets = new Uint32Array(n + 1);
		let o = 0;
		col.forEach((v, i) => {
			offsets[i] = o;
			o += enc.encode(v).length;
		});
		offsets[n] = o;
		return { bytes, offsets };
	});
	interned.length = 0;
	const c = heap() - base;
	log(`${n} rows x ${ncol} cols raw strings: separate ${mb(a)} | interned ${mb(b)} | dict codes + utf8 ${mb(c)} (${compact.length} cols)`);
	// values: Float64Array per numeric/date column = 8 bytes/row
	log(`numeric values (Float64Array): ${mb(n * 8)} per column`);
});

it('hyparquet', async () => {
	const { parquetRead, parquetMetadata } = await import('hyparquet');
	const { compressors } = await import('hyparquet-compressors');
	const path = process.env.BENCH_PARQUET ?? 'test-data/generated/big-1m.parquet';
	const buf = readFileSync(path);
	const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
	const before = heap();
	const t0 = performance.now();
	const meta = parquetMetadata(ab);
	const cols: Record<string, unknown[]> = {};
	let chunks = 0;
	await parquetRead({
		file: ab,
		compressors,
		onChunk: ({ columnName, columnData, rowStart }) => {
			chunks++;
			const arr = (cols[columnName] ??= new Array(Number(meta.num_rows)));
			for (let i = 0; i < columnData.length; i++) arr[rowStart + i] = columnData[i];
		},
	});
	log(`hyparquet ${path} (${mb(buf.byteLength)}): ${meta.num_rows} rows, ${Object.keys(cols).length} cols, ${chunks} chunks in ${Math.round(performance.now() - t0)} ms; retained ${mb(heap() - before)}`);
	log('first row', Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v[0]])));
});

it('charts', () => {
	const t = loadTable(new Uint8Array(readFileSync(FILE)), { fileName: FILE, hints: { dateOrder: 'dmy' } });
	const key = (n: string) => t.columns.find((c) => c.name === n)!.key;
	const specs: [string, ChartSpec][] = [
		['bar: sum reading by sensor (40)', { ...emptySpec('bar'), x: key('sensor'), y: [key('reading')], agg: 'sum' }],
		['bar: mean reading by region, split by status', { ...emptySpec('bar'), x: key('region'), y: [key('reading')], color: key('status'), agg: 'mean' }],
		['bar: median reading by sensor', { ...emptySpec('bar'), x: key('sensor'), y: [key('reading')], agg: 'median' }],
		['line: reading per day (sum)', { ...emptySpec('line'), x: key('timestamp'), y: [key('reading')], agg: 'sum', timeUnit: 'day' }],
		['line: every row (no aggregation)', { ...emptySpec('line'), x: key('timestamp'), y: [key('reading')], agg: 'none', timeUnit: 'none' }],
		['scatter: count vs reading (every row)', { ...emptySpec('scatter'), x: key('count'), y: [key('reading')], agg: 'none' }],
		['histogram: reading', { ...emptySpec('histogram'), x: key('reading'), agg: 'count' }],
		['pie: rows by region', { ...emptySpec('pie'), x: key('region'), agg: 'count' }],
	];
	for (const [label, spec] of specs) {
		const t0 = performance.now();
		const r = prepareChart(t, spec);
		const ms = performance.now() - t0;
		const pts = r.ok ? (r.data.kind === 'cartesian' ? r.data.pointCount : r.data.kind === 'pie' ? r.data.slices.length : r.data.bins.length) : 'ERR';
		log(`${label.padEnd(48)} ${String(Math.round(ms)).padStart(6)} ms   output points: ${pts}`);
	}
});
