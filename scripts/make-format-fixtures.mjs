// Generates Phase 3 fixtures (spreadsheets, JSON, TSV) in test-data/fixtures/{excel,json,text}/.
//   node scripts/make-format-fixtures.mjs
// Workbooks are written with SheetJS, so they exercise the same reader we ship. Real
// Excel files can differ in detail (styles, shared formulas), which is why the owner's
// real files in /test-data remain the final check.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as XLSX from 'xlsx';

const root = join(import.meta.dirname, '..', 'test-data', 'fixtures');
const dirs = { excel: join(root, 'excel'), json: join(root, 'json'), text: join(root, 'text') };
Object.values(dirs).forEach((d) => mkdirSync(d, { recursive: true }));
const out = (dir, name, data) => writeFileSync(join(dirs[dir], name), data);

const serial = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
const num = (v, z) => ({ t: 'n', v, ...(z ? { z } : {}) });
const str = (v) => ({ t: 's', v });

/** Build a sheet from rows of cells (strings/numbers/cell objects/null). */
function sheet(rows) {
	const ws = {};
	let maxC = 0;
	rows.forEach((row, r) => {
		row.forEach((v, c) => {
			if (v === null || v === undefined) return;
			const cell = typeof v === 'object' ? v : typeof v === 'number' ? num(v) : str(v);
			ws[XLSX.utils.encode_cell({ r, c })] = cell;
			maxC = Math.max(maxC, c);
		});
	});
	ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: maxC } });
	return ws;
}

// ---------------------------------------------------------------- the "messy" sales sheet
const salesRows = [
	['Regional Sales Report', null, null, null, null, null, null], // title banner, merged across
	['Prepared by Finance, Q1 2024'],
	[],
	['Date', 'Region', 'Product', 'Units', 'Unit price', 'Revenue', 'Margin'],
	[num(serial(2024, 1, 15), 'yyyy-mm-dd'), 'North', 'Widget', 12, num(4.5, '"GH₵"#,##0.00'), { t: 'n', v: 54, f: 'D5*E5' }, num(0.125, '0.0%')],
	[num(serial(2024, 1, 22), 'yyyy-mm-dd'), null, 'Gadget', 7, num(9.25, '"GH₵"#,##0.00'), { t: 'n', v: 64.75, f: 'D6*E6' }, num(0.2, '0.0%')],
	[num(serial(2024, 2, 3), 'yyyy-mm-dd'), null, 'Gizmo', 20, num(3, '"GH₵"#,##0.00'), { t: 'n', v: 60, f: 'D7*E7' }, num(0.08, '0.0%')],
	[],
	[num(serial(2024, 2, 10), 'd mmm yyyy'), 'South', 'Widget', 15, num(4.5, '"GH₵"#,##0.00'), { t: 'n', v: 67.5, f: 'D9*E9' }, num(0.125, '0.0%')],
	[num(serial(2024, 2, 18, 0), 'd mmm yyyy'), 'South', 'Gadget', 3, num(9.25, '"GH₵"#,##0.00'), { t: 'n', f: 'D10*E10' }, { t: 'e', v: 0x07, w: '#DIV/0!' }],
	[num(serial(2024, 3, 2) + 0.5, 'yyyy-mm-dd hh:mm'), 'East', 'Gizmo', 9, num(3, '"GH₵"#,##0.00'), { t: 'n', v: 27, f: 'D11*E11' }, num(0.1, '0.0%')],
	[num(serial(2024, 3, 9), 'yyyy-mm-dd'), 'West', 'Widget', 11, num(4.5, '"GH₵"#,##0.00'), { t: 'n', v: 49.5, f: 'D12*E12' }, num(0.15, '0.0%')],
	['Total', null, null, { t: 'n', v: 77, f: 'SUM(D5:D12)' }, null, { t: 'n', v: 322.75, f: 'SUM(F5:F12)' }, null],
];
function salesSheet() {
	const ws = sheet(salesRows);
	ws['!merges'] = [
		{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }, // title banner
		{ s: { r: 4, c: 1 }, e: { r: 6, c: 1 } }, // "North" spans three rows
	];
	return ws;
}

function workbook(sheets, props = {}) {
	const wb = XLSX.utils.book_new();
	for (const [name, ws] of sheets) XLSX.utils.book_append_sheet(wb, ws, name);
	wb.Workbook = { Sheets: sheets.map(([, , hidden]) => ({ Hidden: hidden ? 1 : 0 })), WBProps: props };
	return wb;
}

const multi = () =>
	workbook([
		['Read me', sheet([['This workbook holds Q1 sales.'], ['See the Sales sheet.']])],
		['Sales', salesSheet()],
		['Targets', sheet([['Region', 'Target'], ['North', 150], ['South', 120], ['East', 90], ['West', 100]])],
		['Lookup', sheet([['code', 'label'], ['N', 'North'], ['S', 'South']]), true],
		['Empty', sheet([[]])],
	]);

out('excel', '30-multi-sheet.xlsx', XLSX.write(multi(), { type: 'buffer', bookType: 'xlsx' }));
out('excel', '32-legacy.xls', XLSX.write(multi(), { type: 'buffer', bookType: 'biff8' }));
out('excel', '33-opendocument.ods', XLSX.write(multi(), { type: 'buffer', bookType: 'ods' }));

// Single sheet: no picker. Zip codes formatted "00000", booleans, a date column.
const single = workbook([
	[
		'Customers',
		sheet([
			['customer_id', 'zip', 'joined', 'active', 'spend'],
			[1001, num(501, '00000'), num(serial(2023, 5, 1), 'dd/mm/yyyy'), { t: 'b', v: true }, 120.5],
			[1002, num(2134, '00000'), num(serial(2023, 6, 12), 'dd/mm/yyyy'), { t: 'b', v: false }, 340],
			[1003, num(10001, '00000'), num(serial(2023, 7, 30), 'dd/mm/yyyy'), { t: 'b', v: true }, 295.75],
			[1004, num(7030, '00000'), num(serial(2023, 9, 2), 'dd/mm/yyyy'), { t: 'b', v: true }, 80],
		]),
	],
]);
const singleBuf = XLSX.write(single, { type: 'buffer', bookType: 'xlsx' });
out('excel', '31-single-sheet.xlsx', singleBuf);

// Damaged: cut in half.
out('excel', '34-truncated.xlsx', singleBuf.subarray(0, Math.floor(singleBuf.length / 2)));

// Macros: same workbook with a vbaProject.bin entry.
{
	const vba = XLSX.CFB.utils.cfb_new();
	XLSX.CFB.utils.cfb_add(vba, 'VBA/dir', Buffer.from('fake macro storage'));
	const wb = workbook([['Customers', single.Sheets.Customers]]);
	wb.vbaraw = XLSX.CFB.write(vba, { type: 'buffer' });
	out('excel', '35-macros.xlsm', XLSX.write(wb, { type: 'buffer', bookType: 'xlsm', bookVBA: true }));
}

// Password-protected: an OLE container holding an encrypted package (what Excel writes).
{
	const cfb = XLSX.CFB.utils.cfb_new();
	XLSX.CFB.utils.cfb_add(cfb, 'EncryptionInfo', Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]));
	XLSX.CFB.utils.cfb_add(cfb, 'EncryptedPackage', Buffer.alloc(256, 7));
	out('excel', '36-password.xlsx', XLSX.CFB.write(cfb, { type: 'buffer' }));
}

// 1904 date system (old Mac Excel).
out(
	'excel',
	'37-dates-1904.xlsx',
	XLSX.write(
		workbook(
			[
				[
					'Log',
					sheet([
						['day', 'value'],
						[num(serial(2024, 1, 1) - 1462, 'yyyy-mm-dd'), 10],
						[num(serial(2024, 1, 2) - 1462, 'yyyy-mm-dd'), 12],
						[num(serial(2024, 1, 3) - 1462, 'yyyy-mm-dd'), 9],
					]),
				],
			],
			{ date1904: true },
		),
		{ type: 'buffer', bookType: 'xlsx' },
	),
);

out('excel', '38-header-only.xlsx', XLSX.write(workbook([['Data', sheet([['a', 'b', 'c']])]]), { type: 'buffer', bookType: 'xlsx' }));
out('excel', '39-all-empty.xlsx', XLSX.write(workbook([['Sheet1', sheet([[]])], ['Sheet2', sheet([[]])]]), { type: 'buffer', bookType: 'xlsx' }));

// A zip that is not a spreadsheet.
{
	const z = XLSX.CFB.utils.cfb_new();
	XLSX.CFB.utils.cfb_add(z, 'readme.txt', Buffer.from('hello'));
	out('excel', '40-not-a-workbook.xlsx', XLSX.CFB.write(z, { type: 'buffer', fileType: 'zip' }));
}

// Zip bomb header: the directory claims entries unpack to ~4 GB.
{
	const b = Buffer.from(singleBuf);
	for (let i = 0; i < b.length - 4; i++) {
		if (b.readUInt32LE(i) === 0x02014b50) b.writeUInt32LE(0x7ffffff0, i + 24);
	}
	out('excel', '41-zip-bomb-header.xlsx', b);
}

// An Excel workbook saved with a .csv name (content wins over extension).
out('excel', '42-excel-named.csv', singleBuf);

// ---------------------------------------------------------------- JSON
const people = [
	{ id: 1, name: 'Ama', joined: '2023-04-01', active: true, score: 88.5, address: { city: 'Accra', region: 'Greater Accra' }, tags: ['admin', 'beta'] },
	{ id: 2, name: 'Kofi', joined: '2023-05-12', active: false, score: 92, address: { city: 'Kumasi', region: 'Ashanti' }, tags: [] },
	{ id: 3, name: 'Esi', joined: '2023-06-30', active: true, score: null, address: { city: 'Cape Coast', region: 'Central' }, tags: ['beta'] },
	{ id: 4, name: 'Yaw', joined: '2023-08-02', active: true, score: 79.25, address: { city: 'Tamale' } },
	{ id: 5, name: 'Abena', joined: '2023-09-15', active: false, score: 85, address: { city: 'Ho', region: 'Volta' }, tags: ['admin'], nickname: 'Abby' },
];
out('json', '50-array-of-objects.json', JSON.stringify(people, null, 2));
out('json', '51-wrapped.json', JSON.stringify({ meta: { source: 'api', page: 1 }, data: { items: people, count: people.length } }, null, 2));
out(
	'json',
	'52-records.ndjson',
	people.map((p) => JSON.stringify(p)).slice(0, 3).join('\n') + '\n{"id": 99, "name": "broken"\n' + people.map((p) => JSON.stringify(p)).slice(3).join('\n') + '\n',
);
out('json', '53-columnar.json', JSON.stringify({ month: ['Jan', 'Feb', 'Mar', 'Apr'], sales: [120, 135, 128, 150], target: [100, 130, 130, 140] }));
out('json', '54-keyed.json', JSON.stringify({ GH: { name: 'Ghana', population: 33475870 }, NG: { name: 'Nigeria', population: 223804632 }, TG: { name: 'Togo', population: 9053799 } }));
out('json', '55-array-of-arrays.json', JSON.stringify([['year', 'rainfall_mm'], [2019, 812], [2020, 905], [2021, 778], [2022, 860]]));
out('json', '56-syntax-error.json', '[\n  {"a": 1, "b": 2},\n  {"a": 3, "b": 4},\n]\n');
out('json', '57-single-object.json', JSON.stringify({ name: 'Station 7', lat: 5.6, lon: -0.2, sensors: { temp: true, humidity: false } }));
out('json', '58-primitives.json', JSON.stringify([3.2, 4.1, 5.0, 4.4, 3.9, 6.1, 5.5]));
out('json', '59-empty-array.json', '[]');
out(
	'json',
	'60-orders-nested.json',
	JSON.stringify(
		Array.from({ length: 12 }, (_, i) => ({
			order: `O-${100 + i}`,
			placed: `2024-0${1 + (i % 9)}-1${i % 9}T10:00:00Z`,
			customer: { name: `C${i}`, contact: { email_domain: i % 2 ? 'example.org' : 'example.com', meta: { a: { b: { c: { d: 'deep' } } } } } },
			lines: [{ sku: 'A', qty: 1 + (i % 3) }, { sku: 'B', qty: 2 }],
			total: 10 + i * 3.5,
		})),
	),
);

// ---------------------------------------------------------------- TSV
out('text', '61-report.tsv', ['region\tquarter\trevenue', 'North\tQ1\t1200.50', 'South\tQ1\t950', 'North\tQ2\t1300', 'South\tQ2\t1010.25'].join('\n') + '\n');

// ---------------------------------------------------------------- Parquet
{
	const { parquetWriteBuffer } = await import('hyparquet-writer');
	const pq = join(root, 'parquet');
	mkdirSync(pq, { recursive: true });
	const n = 500;
	const regions = ['North', 'South', 'East', 'West'];
	const buf = parquetWriteBuffer({
		rowGroupSize: 100, // several row groups, so chunked reading is exercised
		columnData: [
			{ name: 'reading_time', data: Array.from({ length: n }, (_, i) => new Date(Date.UTC(2024, 0, 1) + i * 3600000)), type: 'TIMESTAMP' },
			{ name: 'region', data: Array.from({ length: n }, (_, i) => regions[i % 4]), type: 'STRING' },
			{ name: 'temperature', data: Float64Array.from({ length: n }, (_, i) => 20 + 5 * Math.sin(i / 24)), type: 'DOUBLE' },
			{ name: 'count', data: Int32Array.from({ length: n }, (_, i) => (i * 7) % 50), type: 'INT32' },
			{ name: 'humidity', data: Array.from({ length: n }, (_, i) => (i % 10 === 0 ? null : 40 + (i % 30))), type: 'DOUBLE' },
			{ name: 'device_id', data: Array.from({ length: n }, (_, i) => BigInt(9007199254740993n + BigInt(i))), type: 'INT64' },
			{ name: 'ok', data: Array.from({ length: n }, (_, i) => i % 13 !== 0), type: 'BOOLEAN' },
		],
	});
	writeFileSync(join(pq, '70-sensors.parquet'), Buffer.from(buf));
	writeFileSync(join(pq, '71-truncated.parquet'), Buffer.from(buf).subarray(0, Math.floor(buf.byteLength / 2)));
	writeFileSync(join(pq, '72-not-parquet.parquet'), Buffer.from('this is not a parquet file at all'));
}

console.log('format fixtures written');

// Optional large workbook for scale checks (git-ignored): node scripts/make-format-fixtures.mjs --large
if (process.argv.includes('--large')) {
	const gdir = join(import.meta.dirname, '..', 'test-data', 'generated');
	mkdirSync(gdir, { recursive: true });
	const n = 200000;
	const rows = [['timestamp', 'sensor', 'reading', 'status', 'batch', 'note']];
	for (let i = 0; i < n; i++) {
		rows.push([num(serial(2024, 1, 1) + i / 1440, 'yyyy-mm-dd hh:mm'), `S${i % 20}`, 50 + 10 * Math.sin(i / 500) + (i % 7), i % 97 ? 'OK' : 'ALERT', i % 50, i % 1000 ? null : 'check']);
	}
	const wb = workbook([['Readings', sheet(rows)]]);
	writeFileSync(join(gdir, 'large-200k.xlsx'), XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true }));
	const json = Array.from({ length: n }, (_, i) => ({ t: new Date(Date.UTC(2024, 0, 1) + i * 60000).toISOString(), sensor: { id: `S${i % 20}`, zone: i % 3 }, reading: 50 + (i % 7) }));
	writeFileSync(join(gdir, 'large-200k.json'), JSON.stringify(json));
	console.log('large workbook and JSON written');
}
