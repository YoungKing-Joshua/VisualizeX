import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TableLoadError } from '@/lib/table/errors';
import { rawToArray, type StringValues } from '@/lib/table/store';
import { loadFile, loadTable } from '@/lib/table/load';
import type { Table } from '@/lib/table/types';
import { TEST_DATA } from '@/lib/testing/fixtures';
import { hasMacros, readZipInfo } from './zipinfo';

const bytes = (name: string) => new Uint8Array(readFileSync(join(TEST_DATA, 'fixtures', 'excel', name)));
const load = (name: string, sheet?: string) => loadTable(bytes(name), { fileName: name, sheet, hints: { dateOrder: 'dmy' } });
const types = (t: Table) => Object.fromEntries(t.columns.map((c) => [c.name, c.settings.type]));
const col = (t: Table, name: string) => t.columns.find((c) => c.name === name)!;
const nums = (t: Table, name: string) => Array.from(col(t, name).values as Float64Array);

function expectError(name: string, code: string) {
	try {
		load(name);
	} catch (e) {
		expect(e).toBeInstanceOf(TableLoadError);
		expect((e as TableLoadError).code).toBe(code);
		expect((e as TableLoadError).hint.length).toBeGreaterThan(10);
		return (e as TableLoadError).message;
	}
	throw new Error(`expected ${name} to fail with ${code}`);
}

describe('workbooks with several sheets', () => {
	it('ask which sheet to use, listing sizes, hidden and empty sheets', () => {
		const r = loadFile(bytes('30-multi-sheet.xlsx'), { fileName: '30-multi-sheet.xlsx' });
		expect(r.kind).toBe('choose-sheet');
		if (r.kind !== 'choose-sheet') return;
		expect(r.sheets.map((s) => s.name)).toEqual(['Read me', 'Sales', 'Targets', 'Lookup', 'Empty']);
		expect(r.sheets.find((s) => s.name === 'Lookup')!.hidden).toBe(true);
		expect(r.sheets.find((s) => s.name === 'Empty')!.rows).toBe(0);
		expect(r.sheets.find((s) => s.name === 'Sales')!.preview[0][0]).toBe('Regional Sales Report');
	});

	it('loadTable without a sheet uses the largest visible sheet', () => {
		expect(load('30-multi-sheet.xlsx').source.sheet!.name).toBe('Sales');
	});

	it('an unknown sheet name is a clear error', () => {
		expect(() => load('30-multi-sheet.xlsx', 'Nope')).toThrow(/no sheet called "Nope"/);
	});
});

describe('the messy Sales sheet (.xlsx)', () => {
	const t = load('30-multi-sheet.xlsx', 'Sales');

	it('finds the header on row 4 and skips the title rows, blank rows and the Total row', () => {
		expect(t.columns.map((c) => c.name)).toEqual(['Date', 'Region', 'Product', 'Units', 'Unit price', 'Revenue', 'Margin']);
		expect(t.rowCount).toBe(7);
		expect(t.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['preamble-skipped', 'blank-rows', 'total-row-skipped']));
	});

	it('types every column', () => {
		expect(types(t)).toEqual({ Date: 'date', Region: 'category', Product: 'category', Units: 'number', 'Unit price': 'number', Revenue: 'number', Margin: 'number' });
	});

	it('fills merged cells (but not the title banner)', () => {
		expect(rawToArray(col(t, 'Region').raw, 3)).toEqual(['North', 'North', 'North']);
		expect(t.warnings.find((w) => w.code === 'merged-cells')!.message).toMatch(/^1 merged/);
	});

	it('uses saved formula results and reports formulas without one', () => {
		expect(nums(t, 'Revenue').slice(0, 3)).toEqual([54, 64.75, 60]);
		expect(Number.isNaN(nums(t, 'Revenue')[4])).toBe(true);
		expect(t.warnings.find((w) => w.code === 'formulas-no-value')!.message).toMatch(/^1 formula cell/);
	});

	it('reads date cells as dates, in any display format, without time-zone shifts', () => {
		const d = nums(t, 'Date');
		expect(d[0]).toBe(Date.UTC(2024, 0, 15));
		expect(d[3]).toBe(Date.UTC(2024, 1, 10)); // shown as "10 Feb 2024" in Excel
		expect(d[5]).toBe(Date.UTC(2024, 2, 2, 12)); // date + time
	});

	it('keeps percentages and currency as the profiler expects', () => {
		expect(col(t, 'Margin').profile.unit).toBe('%');
		expect(nums(t, 'Margin')[0]).toBe(12.5);
		expect(col(t, 'Unit price').profile.unit).toBe('GH₵');
		expect(nums(t, 'Unit price')[1]).toBe(9.25);
	});

	it('treats Excel error values as missing', () => {
		expect(col(t, 'Margin').raw.get(4)).toBe('#DIV/0!');
		expect(Number.isNaN(nums(t, 'Margin')[4])).toBe(true);
		expect(col(t, 'Margin').invalid).toBe(0);
	});
});

describe('other spreadsheet formats', () => {
	it('legacy .xls gives the same Sales table', () => {
		const xls = load('32-legacy.xls', 'Sales');
		const xlsx = load('30-multi-sheet.xlsx', 'Sales');
		expect(xls.source.formatLabel).toBe('Excel 97-2003 (.xls)');
		expect(xls.columns.map((c) => c.name)).toEqual(xlsx.columns.map((c) => c.name));
		expect(xls.rowCount).toBe(7);
		expect(nums(xls, 'Units')).toEqual(nums(xlsx, 'Units'));
		expect(types(xls).Date).toBe('date');
	});

	it('OpenDocument .ods reads the same rows', () => {
		const ods = load('33-opendocument.ods', 'Sales');
		expect(ods.source.formatLabel).toBe('OpenDocument spreadsheet (.ods)');
		expect(ods.rowCount).toBe(7);
		expect(nums(ods, 'Units')).toEqual([12, 7, 20, 15, 3, 9, 11]);
		expect(rawToArray(col(ods, 'Region').raw, 3)).toEqual(['North', 'North', 'North']);
	});

	it('single-sheet workbooks skip the picker; zero-padded codes keep their zeros', () => {
		const r = loadFile(bytes('31-single-sheet.xlsx'), { fileName: '31-single-sheet.xlsx' });
		expect(r.kind).toBe('table');
		if (r.kind !== 'table') return;
		expect(types(r.table)).toEqual({ customer_id: 'id', zip: 'id', joined: 'date', active: 'boolean', spend: 'number' });
		expect((col(r.table, 'zip').values as StringValues).get(0)).toBe('00501');
	});

	it('1904 date system', () => {
		const t = load('37-dates-1904.xlsx');
		expect(nums(t, 'day')).toEqual([Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 2), Date.UTC(2024, 0, 3)]);
	});

	it('content wins over the file name: an Excel file called .csv opens as Excel', () => {
		const t = load('42-excel-named.csv');
		expect(t.source.format).toBe('excel');
		expect(t.rowCount).toBe(4);
	});
});

describe('macros, damaged and hostile files', () => {
	it('macros are ignored, and the user is told', () => {
		const t = load('35-macros.xlsm');
		expect(t.rowCount).toBe(4);
		expect(t.warnings.map((w) => w.code)).toContain('macros-ignored');
	});

	it('truncated workbook', () => expectError('34-truncated.xlsx', 'spreadsheet-corrupt'));
	it('password-protected workbook', () => expectError('36-password.xlsx', 'spreadsheet-encrypted'));
	it('header only', () => expectError('38-header-only.xlsx', 'no-rows'));
	it('every sheet empty', () => expectError('39-all-empty.xlsx', 'empty-file'));
	it('a zip that is not a workbook', () => expectError('40-not-a-workbook.xlsx', 'spreadsheet-unreadable'));
	it('zip bomb: refused before unpacking', () => {
		expect(expectError('41-zip-bomb-header.xlsx', 'spreadsheet-too-large')).toMatch(/GB/);
	});

	it('random bytes with an Excel extension do not crash', () => {
		const junk = new Uint8Array(4096).map((_, i) => (i * 7919) % 251);
		expect(() => loadTable(junk, { fileName: 'junk.xlsx' })).toThrow(TableLoadError);
	});
});

describe('scale (needs node scripts/make-format-fixtures.mjs --large)', () => {
	for (const name of ['large-200k.xlsx', 'large-200k.json']) {
		const path = join(TEST_DATA, 'generated', name);
		it.skipIf(!existsSync(path))(`${name} loads in reasonable time`, () => {
			const t0 = performance.now();
			const t = loadTable(new Uint8Array(readFileSync(path)), { fileName: name, hints: { dateOrder: 'dmy' } });
			const ms = performance.now() - t0;
			console.log(`${name}: ${t.rowCount} rows x ${t.columns.length} cols in ${Math.round(ms)} ms`);
			expect(t.rowCount).toBe(200000);
			expect(ms).toBeLessThan(60000);
		}, 120000);
	}
});

describe('zipinfo', () => {
	it('reads the central directory and spots macros', () => {
		const info = readZipInfo(bytes('35-macros.xlsm'))!;
		expect(info.entries.some((e) => e.name === 'xl/workbook.xml')).toBe(true);
		expect(hasMacros(info)).toBe(true);
		expect(hasMacros(readZipInfo(bytes('31-single-sheet.xlsx'))!)).toBe(false);
	});
	it('returns null for a damaged zip', () => {
		expect(readZipInfo(bytes('34-truncated.xlsx'))).toBeNull();
	});
});
