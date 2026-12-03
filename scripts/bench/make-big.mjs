// Generates large benchmark files in test-data/generated/ (git-ignored).
//   node scripts/bench/make-big.mjs [rows=1000000] [formats=csv,ndjson,json,parquet,xlsx]
// The same synthetic sensor table in each format, so timings are comparable.
import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { once } from 'node:events';

const rows = Number(process.argv[2] ?? 1_000_000);
const formats = (process.argv[3] ?? 'csv,ndjson,json,parquet').split(',');
const dir = join(import.meta.dirname, '..', '..', 'test-data', 'generated');
mkdirSync(dir, { recursive: true });
const tag = rows >= 1e6 ? `${rows / 1e6}m` : `${rows / 1e3}k`;

const SENSORS = Array.from({ length: 40 }, (_, i) => `S${String(i).padStart(2, '0')}`);
const REGIONS = ['Greater Accra', 'Ashanti', 'Northern', 'Volta', 'Western'];
const T0 = Date.UTC(2024, 0, 1);

function row(i) {
	const t = new Date(T0 + i * 30000).toISOString().replace('.000Z', 'Z');
	const reading = Math.round((50 + 12 * Math.sin(i / 900) + ((i * 7919) % 97) / 10) * 100) / 100;
	return {
		timestamp: t,
		sensor: SENSORS[i % 40],
		region: REGIONS[(i >> 3) % 5],
		reading,
		count: (i * 31) % 500,
		status: i % 53 === 0 ? 'ALERT' : 'OK',
		note: i % 997 === 0 ? `check unit ${i % 40} after spike` : '',
	};
}
const COLS = ['timestamp', 'sensor', 'region', 'reading', 'count', 'status', 'note'];

async function writeLines(file, header, lineFn, footer = '') {
	const ws = createWriteStream(join(dir, file));
	if (header) ws.write(header);
	for (let i = 0; i < rows; i++) {
		if (!ws.write(lineFn(i))) await once(ws, 'drain');
	}
	ws.end(footer);
	await once(ws, 'finish');
	console.log('wrote', file);
}

if (formats.includes('csv')) {
	await writeLines(`big-${tag}.csv`, COLS.join(',') + '\n', (i) => {
		const r = row(i);
		return `${r.timestamp},${r.sensor},${r.region},${r.reading},${r.count},${r.status},${r.note}\n`;
	});
}
if (formats.includes('ndjson')) {
	await writeLines(`big-${tag}.ndjson`, '', (i) => JSON.stringify(row(i)) + '\n');
}
if (formats.includes('json')) {
	await writeLines(`big-${tag}.json`, '[\n', (i) => (i ? ',\n' : '') + JSON.stringify(row(i)), '\n]\n');
}
if (formats.includes('parquet')) {
	const { parquetWriteFile } = await import('hyparquet-writer');
	const cols = Object.fromEntries(COLS.map((c) => [c, new Array(rows)]));
	for (let i = 0; i < rows; i++) {
		const r = row(i);
		for (const c of COLS) cols[c][i] = r[c];
	}
	cols.timestamp = cols.timestamp.map((s) => new Date(s));
	parquetWriteFile({
		filename: join(dir, `big-${tag}.parquet`),
		columnData: [
			{ name: 'timestamp', data: cols.timestamp, type: 'TIMESTAMP' },
			{ name: 'sensor', data: cols.sensor, type: 'STRING' },
			{ name: 'region', data: cols.region, type: 'STRING' },
			{ name: 'reading', data: Float64Array.from(cols.reading), type: 'DOUBLE' },
			{ name: 'count', data: Int32Array.from(cols.count), type: 'INT32' },
			{ name: 'status', data: cols.status, type: 'STRING' },
			{ name: 'note', data: cols.note.map((s) => s || null), type: 'STRING' },
		],
	});
	console.log('wrote', `big-${tag}.parquet`);
}
if (formats.includes('xlsx')) {
	const XLSX = await import('xlsx');
	const aoa = [COLS];
	for (let i = 0; i < rows; i++) {
		const r = row(i);
		aoa.push(COLS.map((c) => r[c]));
	}
	const wb = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa, { dense: true }), 'Readings');
	XLSX.writeFile(wb, join(dir, `big-${tag}.xlsx`), { compression: true });
	console.log('wrote', `big-${tag}.xlsx`);
}
