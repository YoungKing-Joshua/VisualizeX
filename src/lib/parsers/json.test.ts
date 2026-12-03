import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TableLoadError } from '@/lib/table/errors';
import { rawToArray } from '@/lib/table/store';
import { describeJsonError } from './json';
import { loadTable } from '@/lib/table/load';
import type { Table } from '@/lib/table/types';
import { TEST_DATA } from '@/lib/testing/fixtures';

const load = (name: string) =>
	loadTable(new Uint8Array(readFileSync(join(TEST_DATA, 'fixtures', 'json', name))), { fileName: name, hints: { dateOrder: 'dmy' } });
const fromText = (text: string, fileName = 'x.json') => loadTable(new TextEncoder().encode(text), { fileName, hints: { dateOrder: 'dmy' } });
const names = (t: Table) => t.columns.map((c) => c.name);
const types = (t: Table) => Object.fromEntries(t.columns.map((c) => [c.name, c.settings.type]));
const raw = (t: Table, name: string) => rawToArray(t.columns.find((c) => c.name === name)!.raw);

function expectError(fn: () => unknown, code: string): string {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(TableLoadError);
		expect((e as TableLoadError).code).toBe(code);
		return (e as TableLoadError).message;
	}
	throw new Error(`expected ${code}`);
}

describe('JSON', () => {
	it('array of objects: nested objects flatten to dotted columns, lists join', () => {
		const t = load('50-array-of-objects.json');
		expect(names(t)).toEqual(['id', 'name', 'joined', 'active', 'score', 'address.city', 'address.region', 'tags', 'nickname']);
		expect(types(t)).toMatchObject({ id: 'id', joined: 'date', active: 'boolean', score: 'number', 'address.city': 'category' });
		expect(raw(t, 'tags')).toEqual(['admin; beta', '', 'beta', '', 'admin']);
		expect(raw(t, 'address.region')[3]).toBe('');
		expect(t.warnings.map((w) => w.code)).toContain('json-missing-fields');
		expect(t.source.formatLabel).toBe('JSON');
	});

	it('finds records nested inside a wrapper object and says where', () => {
		const t = load('51-wrapped.json');
		expect(t.rowCount).toBe(5);
		expect(t.source.jsonPath).toBe('data.items');
		expect(t.warnings[0].message).toMatch(/data\.items/);
	});

	it('NDJSON: one record per line; a broken line is skipped and reported', () => {
		const t = load('52-records.ndjson');
		expect(t.source.formatLabel).toBe('JSON Lines');
		expect(t.rowCount).toBe(5);
		expect(t.warnings.find((w) => w.code === 'json-bad-lines')!.message).toMatch(/line 4/);
	});

	it('NDJSON is recognised by content too', () => {
		const t = fromText('{"a":1,"b":"x"}\n{"a":2,"b":"y"}\n{"a":3,"b":"z"}\n');
		expect(t.rowCount).toBe(3);
		expect(t.source.formatLabel).toBe('JSON Lines');
	});

	it('columns stored as arrays', () => {
		const t = load('53-columnar.json');
		expect(names(t)).toEqual(['month', 'sales', 'target']);
		expect(t.rowCount).toBe(4);
	});

	it('records keyed by id get a "key" column', () => {
		const t = load('54-keyed.json');
		expect(names(t)).toEqual(['key', 'name', 'population']);
		expect(raw(t, 'key')).toEqual(['GH', 'NG', 'TG']);
	});

	it('array of arrays uses the first row as the header', () => {
		const t = load('55-array-of-arrays.json');
		expect(names(t)).toEqual(['year', 'rainfall_mm']);
		expect(t.rowCount).toBe(4);
	});

	it('a single object becomes field / value rows', () => {
		const t = load('57-single-object.json');
		expect(names(t)).toEqual(['field', 'value']);
		expect(raw(t, 'field')).toContain('sensors.temp');
	});

	it('an array of plain values becomes one column', () => {
		const t = load('58-primitives.json');
		expect(names(t)).toEqual(['value']);
		expect(types(t).value).toBe('number');
	});

	it('lists of records and very deep nesting are kept as text, with a note', () => {
		const t = load('60-orders-nested.json');
		expect(types(t).lines).toBe('text');
		expect(raw(t, 'lines')[0]).toContain('"sku"');
		expect(t.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['json-nested-lists', 'json-deep']));
		expect(types(t).placed).toBe('date');
	});

	it('syntax errors name the line and the likely cause', () => {
		const msg = expectError(() => load('56-syntax-error.json'), 'json-syntax');
		expect(msg).toMatch(/line 3/);
		expect(msg).toMatch(/comma just before a closing bracket/);
		expect(msg).not.toMatch(/\n/);
	});

	it('engine error texts are reduced to their description (Chrome, Firefox and Node wordings)', () => {
		expect(describeJsonError(`Unexpected token ']', ..." "b": 4},\n]\n" is not valid JSON`)).toBe("Unexpected token ']'");
		expect(describeJsonError(`Unexpected token ']', "[1,]" is not valid JSON`)).toBe("Unexpected token ']'");
		expect(describeJsonError('Unexpected end of JSON input')).toBe('Unexpected end of JSON input');
		expect(describeJsonError('Expected double-quoted property name in JSON at position 25 (line 3 column 1)')).toBe('Expected double-quoted property name');
		expect(describeJsonError('JSON.parse: unexpected character at line 3 column 1 of the JSON data')).toBe('unexpected character at line 3 column 1 of the JSON data');
	});

	it('empty array', () => {
		expectError(() => load('59-empty-array.json'), 'no-rows');
	});

	it('"__proto__" keys are just data', () => {
		const t = fromText('[{"__proto__": {"x": 1}, "a": 1}, {"__proto__": {"x": 2}, "a": 2}]');
		expect(names(t)).toEqual(['__proto__.x', 'a']);
		expect(({} as Record<string, unknown>).x).toBeUndefined();
	});

	it('UTF-8 BOM and non-ASCII keys', () => {
		const t = fromText('﻿[{"région":"Volta","valeur":1},{"région":"Ashanti","valeur":2}]');
		expect(names(t)).toEqual(['région', 'valeur']);
	});
});

describe('TSV', () => {
	it('tab-separated files load with a clear label', () => {
		const t = loadTable(new Uint8Array(readFileSync(join(TEST_DATA, 'fixtures', 'text', '61-report.tsv'))), { fileName: '61-report.tsv' });
		expect(t.source.delimiter).toBe('\t');
		expect(t.source.formatLabel).toBe('Tab-separated text');
		expect(types(t)).toEqual({ region: 'category', quarter: 'category', revenue: 'number' });
	});
});

describe('format routing', () => {
	it('unsupported formats explain what to do', () => {
		expectError(() => loadTable(new Uint8Array([1, 2, 3]), { fileName: 'data.parquet' }), 'unsupported-format');
		expectError(() => loadTable(new Uint8Array([1, 2, 3]), { fileName: 'survey.sav' }), 'unsupported-format');
	});
	it('.txt, .dat and extension-less files are sniffed', () => {
		expect(fromText('[{"a":1},{"a":2}]', 'export.dat').source.format).toBe('json');
		expect(fromText('[{"a":1},{"a":2}]', 'export').source.format).toBe('json');
		expect(fromText('a,b\n1,2\n3,4\n', 'export.txt').source.format).toBe('csv');
	});
	it('a CSV saved with an .xls name is read as CSV', () => {
		const t = fromText('a,b\n1,2\n3,4\n', 'report.xls');
		expect(t.source.format).toBe('csv');
		expect(t.rowCount).toBe(2);
	});
});
