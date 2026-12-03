import { describe, expect, it } from 'vitest';
import { TableLoadError } from '@/lib/table/errors';
import { rawToArray, type StringValues } from '@/lib/table/store';
import { loadFixture } from '@/lib/testing/fixtures';
import { decodeBytes, parseCsvText, sniffDelimiter } from './csv';

const types = (t: ReturnType<typeof loadFixture>) => Object.fromEntries(t.columns.map((c) => [c.name, c.settings.type]));
const num = (t: ReturnType<typeof loadFixture>, name: string) => Array.from(t.columns.find((c) => c.name === name)!.values as Float64Array);

function expectLoadError(name: string, code: string) {
	try {
		loadFixture(name);
	} catch (e) {
		expect(e).toBeInstanceOf(TableLoadError);
		expect((e as TableLoadError).code).toBe(code);
		expect((e as TableLoadError).hint.length).toBeGreaterThan(10);
		return;
	}
	throw new Error(`expected ${name} to fail with ${code}`);
}

describe('sniffDelimiter', () => {
	it('picks the consistent delimiter', () => {
		expect(sniffDelimiter('a,b,c\n1,2,3\n4,5,6')).toBe(',');
		expect(sniffDelimiter('a;b\n1,5;2,3\n4,1;5,0')).toBe(';');
		expect(sniffDelimiter('a\tb\n1\t2')).toBe('\t');
		expect(sniffDelimiter('a|b|c\n1|2|3')).toBe('|');
		expect(sniffDelimiter('"x, y";b\n"1,2";3')).toBe(';');
	});
});

describe('decodeBytes', () => {
	it('falls back to Windows-1252 for invalid UTF-8', () => {
		const r = decodeBytes(new Uint8Array([0x43, 0x61, 0x66, 0xe9])); // "Café" in cp1252
		expect(r.text).toBe('Café');
		expect(r.encoding).toBe('Windows-1252');
		expect(r.warnings[0].code).toBe('encoding-fallback');
	});
});

describe('CSV fixtures', () => {
	it('01 clean sales', () => {
		const t = loadFixture('01-clean-sales.csv');
		expect(t.rowCount).toBe(180);
		expect(types(t)).toEqual({ date: 'date', region: 'category', product: 'category', units: 'number', revenue: 'number' });
		expect(t.warnings).toEqual([]);
	});

	it('02 messy numbers', () => {
		const t = loadFixture('02-messy-numbers.csv');
		expect(types(t)).toMatchObject({ Store: 'category', Revenue: 'number', Change: 'number', 'Margin %': 'number', Staff: 'number' });
		expect(num(t, 'Revenue').slice(0, 4)).toEqual([1234.5, 2050, 980.25, 12400]);
		expect(num(t, 'Change')).toEqual([-200, 350, -75, 1200, -1050, 90, 0]);
		const staff = t.columns.find((c) => c.name === 'Staff')!;
		expect(staff.invalid).toBe(1);
		expect(staff.invalidSamples).toEqual(['approx 10']);
	});

	it('03 European semicolon, Windows-1252', () => {
		const t = loadFixture('03-european-semicolon-cp1252.csv');
		expect(t.source.delimiter).toBe(';');
		expect(t.source.encoding).toBe('Windows-1252');
		expect(t.columns.map((c) => c.name)).toEqual(['Ville', 'Date', 'Température', 'Ventes €', 'Part']);
		expect(types(t)).toMatchObject({ Date: 'date', Température: 'number', 'Ventes €': 'number', Part: 'number' });
		expect(num(t, 'Ventes €')).toEqual([1234.5, 980, 2410.75, 450.1, 12000, 7500.4]);
		expect(num(t, 'Température')[4]).toBe(-1.5);
		expect(num(t, 'Date')[2]).toBe(Date.UTC(2024, 1, 29));
		expect(rawToArray(t.columns[0].raw)).toContain('Besançon');
	});

	it('04 UTF-8 BOM + CRLF', () => {
		const t = loadFixture('04-utf8-bom-crlf.csv');
		expect(t.columns[0].name).toBe('id');
		expect(t.rowCount).toBe(4);
		expect(num(t, 'score')).toEqual([88, 92.5, 79, 85]);
	});

	it('05 UTF-16 LE tab-delimited', () => {
		const t = loadFixture('05-utf16le-tabs.txt');
		expect(t.source.delimiter).toBe('\t');
		expect(t.columns.map((c) => c.name)).toEqual(['Country', 'Population', 'Area km²']);
		expect(t.columns[0].raw.get(2)).toBe('Côte d’Ivoire');
		expect(types(t).Population).toBe('number');
	});

	it('06 mixed dates', () => {
		const t = loadFixture('06-mixed-dates.csv');
		expect(types(t)).toMatchObject({ when: 'date', us_style: 'date', amount: 'number' });
		const when = num(t, 'when');
		expect(when[0]).toBe(Date.UTC(2024, 0, 5));
		expect(when[2]).toBe(Date.UTC(2024, 0, 15));
		const us = t.columns.find((c) => c.name === 'us_style')!;
		expect(us.profile.dateOrder.order).toBe('mdy');
		expect((us.values as Float64Array)[0]).toBe(Date.UTC(2024, 0, 5));
	});

	it('07 duplicate and empty headers', () => {
		const t = loadFixture('07-duplicate-empty-headers.csv');
		expect(t.columns.map((c) => c.name)).toEqual(['Name', 'Column 2', 'Value', 'Value (2)', 'value (3)', 'Notes']);
		expect(t.warnings.some((w) => w.code === 'headers-renamed')).toBe(true);
	});

	it('08 ragged rows and quotes', () => {
		const t = loadFixture('08-ragged-quoted.csv');
		expect(t.rowCount).toBe(6);
		expect(t.columns.length).toBe(5);
		expect(t.columns[3].raw.get(2)).toBe('Said "thanks"\nand left early');
		expect(t.columns[3].raw.get(0)).toBe('Paid, on time');
		const codes = t.warnings.map((w) => w.code);
		expect(codes).toEqual(expect.arrayContaining(['ragged-long', 'ragged-short', 'blank-rows']));
	});

	it('09 no header', () => {
		const t = loadFixture('09-no-header.csv');
		expect(t.source.hasHeader).toBe(false);
		expect(t.rowCount).toBe(6);
		expect(t.columns.map((c) => c.name)).toEqual(['Column 1', 'Column 2', 'Column 3']);
		const forced = loadFixture('09-no-header.csv', { hasHeader: true });
		expect(forced.rowCount).toBe(5);
	});

	it('10 preamble, total row and footer notes', () => {
		const t = loadFixture('10-preamble-footer.csv');
		expect(t.columns.map((c) => c.name)).toEqual(['Quarter', 'Region', 'Sales', 'Target']);
		expect(t.rowCount).toBe(4);
		expect(t.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['preamble-skipped', 'footer-skipped', 'total-row-skipped']));
	});

	it('11 text only', () => {
		expect(types(loadFixture('11-text-only.csv'))).toEqual({ ticket: 'id', comment: 'text' });
	});

	it('12/13 empty and header-only fail clearly', () => {
		expectLoadError('12-empty.csv', 'empty-file');
		expectLoadError('13-header-only.csv', 'no-rows');
	});

	it('15 a zip header with nothing behind it (named .csv) is reported as a damaged workbook', () => {
		// Files are routed by content, so this reaches the spreadsheet reader. A real workbook
		// named .csv opens normally (see excel/42-excel-named.csv).
		expectLoadError('15-excel-renamed.csv', 'spreadsheet-corrupt');
	});

	it('16 ids, codes and booleans', () => {
		const t = loadFixture('16-ids-codes-booleans.csv');
		expect(types(t)).toEqual({ customer_id: 'id', zip: 'id', phone: 'id', active: 'boolean', plan: 'category', spend: 'number' });
		expect((t.columns[1].values as StringValues).get(0)).toBe('00501');
	});

	it('17 epoch ms', () => {
		const t = loadFixture('17-epoch-ms.csv');
		expect(types(t).day_time).toBe('date');
		expect(num(t, 'day_time')[0]).toBe(Date.UTC(2023, 5, 1));
	});

	it('18 years, pipes', () => {
		const t = loadFixture('18-years-pipe-many-categories.csv');
		expect(t.source.delimiter).toBe('|');
		expect(types(t)).toEqual({ year: 'date', country: 'category', value: 'number' });
	});

	it('20 sep= hint', () => {
		const t = loadFixture('20-sep-hint.csv');
		expect(t.source.delimiter).toBe(';');
		expect(num(t, 'price')).toEqual([1.5, 12.99, 45]);
	});

	it('reports progress', () => {
		const seen: number[] = [];
		const text = 'a,b\n' + Array.from({ length: 50000 }, (_, i) => `${i},${i * 2}`).join('\n');
		parseCsvText(text, { fileName: 'x.csv', onProgress: (f) => seen.push(f) });
		expect(seen.length).toBeGreaterThan(1);
		expect(seen[seen.length - 1]).toBe(1);
	});
});
