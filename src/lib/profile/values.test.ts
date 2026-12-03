import { describe, expect, it } from 'vitest';
import { dateOrderEvidence, isMissing, parseBoolean, parseCore, parseDate, parseDateGeneral, parseNumber, separatorEvidence, splitNumber } from './values';

describe('isMissing', () => {
	it.each(['', '  ', 'NA', 'n/a', 'N/A', 'null', 'NULL', 'None', '-', '--', '#N/A', 'NaN', '#DIV/0!', 'missing'])('%j is missing', (s) => {
		expect(isMissing(s)).toBe(true);
	});
	it.each(['0', 'no', 'Nancy', 'N', 'none of these'])('%j is a value', (s) => {
		expect(isMissing(s)).toBe(false);
	});
});

describe('parseNumber', () => {
	it.each([
		['42', 42],
		['-3.5', -3.5],
		['+90', 90],
		['1,234', 1234],
		['1,234.56', 1234.56],
		['1,234,567.8', 1234567.8],
		['$1,234.50', 1234.5],
		['-$75', -75],
		['$-75', -75],
		['(200)', -200],
		['(1,050)', -1050],
		['12.5%', 12.5],
		['1 200', 1200],
		['1 200,5', null], // nbsp thousands with comma decimal needs ',' style
		['€ 5', 5],
		['5 €', 5],
		['GH₵ 1,000', 1000],
		['USD 99.99', 99.99],
		['1e3', 1000],
		['2.5E-2', 0.025],
		['.5', 0.5],
		['12,34,567', 1234567], // Indian grouping
		['125-', -125],
		['−4', -4], // unicode minus
	])('%j -> %j', (s, expected) => {
		expect(parseNumber(s, '.')).toBe(expected);
	});

	it.each([
		['1.234,56', 1234.56],
		['1.234', 1234],
		['3,5', 3.5],
		['-1,5', -1.5],
		['12,5%', 12.5],
		['1 200,5', 1200.5],
		["1'234,5", 1234.5],
	])('comma decimal: %j -> %j', (s, expected) => {
		expect(parseNumber(s, ',')).toBe(expected);
	});

	it.each(['abc', 'approx 10', '1,2,3', '12-34', '1.2.3', '$', '%', '', 'A123', '2024-01-05', '1,23'])('%j is not a number', (s) => {
		expect(parseNumber(s, '.')).toBeNull();
	});

	it('flags leading zeros', () => {
		expect(splitNumber('00501')?.leadingZero).toBe(true);
		expect(splitNumber('0.5')?.leadingZero).toBe(false);
	});
});

describe('separatorEvidence', () => {
	it.each([
		['1,234.5', 'dot'],
		['1.234,5', 'comma'],
		['3,5', 'comma'],
		['3.25', 'dot'],
		['1,234,567', 'dot'],
		['1.234.567', 'comma'],
		['0,123', 'comma'],
		['1,234', null],
		['1.234', null],
		['42', null],
	])('%j -> %j', (s, e) => {
		expect(separatorEvidence(s)).toBe(e);
	});
});

describe('parseDate', () => {
	const utc = (y: number, m: number, d: number, h = 0, mi = 0, s = 0) => Date.UTC(y, m - 1, d, h, mi, s);
	it.each([
		['2024-01-05', utc(2024, 1, 5)],
		['2024/1/5', utc(2024, 1, 5)],
		['2024-03-01T09:30:00Z', utc(2024, 3, 1, 9, 30)],
		['2024-03-01 09:30', utc(2024, 3, 1, 9, 30)],
		['2024-03-01T09:30:00+02:00', utc(2024, 3, 1, 7, 30)],
		['2024-03-01T09:30:00.250Z', utc(2024, 3, 1, 9, 30) + 250],
		['Jan 12, 2024', utc(2024, 1, 12)],
		['January 12 2024', utc(2024, 1, 12)],
		['20 Feb 2024', utc(2024, 2, 20)],
		['20-Feb-24', utc(2024, 2, 20)],
		['1st March 2024', utc(2024, 3, 1)],
		['Mon, 5 Feb 2024', utc(2024, 2, 5)],
		['Mar 2024', utc(2024, 3, 1)],
		['2024-03', utc(2024, 3, 1)],
		['03/2024', utc(2024, 3, 1)],
		['15/01/2024', utc(2024, 1, 15)],
		['15.01.2024', utc(2024, 1, 15)],
		['05/01/24', utc(2024, 1, 5)],
		['5/1/2024 2:30 PM', utc(2024, 1, 5, 14, 30)],
	])('%j (day-first)', (s, expected) => {
		expect(parseDate(s, { order: 'dmy' })).toBe(expected);
	});

	it('honours month-first order', () => {
		expect(parseDate('01/05/2024', { order: 'mdy' })).toBe(utc(2024, 1, 5));
		expect(parseDate('01/05/2024', { order: 'dmy' })).toBe(utc(2024, 5, 1));
	});

	it.each(['2024-02-30', '31/04/2024', '13/13/2024', 'hello', '12', '1.5', 'Foo 12, 2024', '25:00 2024-01-01'])('%j is not a date', (s) => {
		expect(parseDate(s, { order: 'dmy' })).toBeNull();
	});

	it('bare years only when allowed', () => {
		expect(parseDate('2021', { order: 'dmy' })).toBeNull();
		expect(parseDate('2021', { order: 'dmy', allowYearOnly: true })).toBe(utc(2021, 1, 1));
	});

	it('day/month evidence', () => {
		expect(dateOrderEvidence('15/01/2024')).toBe('dmy');
		expect(dateOrderEvidence('01/15/2024')).toBe('mdy');
		expect(dateOrderEvidence('01/02/2024')).toBeNull();
		expect(dateOrderEvidence('2024-01-15')).toBeNull();
	});
});

describe('fast paths give identical results to the general parsers', () => {
	// deterministic pseudo-random generator
	let seed = 42;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
	const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
	const pad = (n: number, w = 2) => String(n).padStart(w, '0');

	it('ISO dates and date-times', () => {
		for (let i = 0; i < 5000; i++) {
			const y = pick([999, 1000, 1999, 2024, 2025, 9999]);
			const date = `${pad(y, 4)}-${pad(pick([0, 1, 2, 9, 12, 13]))}-${pad(pick([0, 1, 15, 28, 29, 30, 31, 32]))}`;
			const time = pick(['', 'T12:34', ' 09:05:07', 'T23:59:60', 'T24:00', 'T12:34:56.5', 'T12:34:56.123456Z', 'T01:02:03+02:00', 'T01:02:03-0530', 'T01:02Z', 'T1:02', ' 12:34 PM', 'TZ']);
			const s = date + time;
			expect(parseDate(s, { order: 'dmy' }), s).toBe(parseDateGeneral(s, { order: 'dmy' }));
		}
	});

	it('plain numbers', () => {
		const slow = (s: string, d: '.' | ',') => {
			const p = splitNumber(s);
			if (!p) return null;
			const n = parseCore(p.core, d);
			return n === null ? null : p.negative ? -n : n;
		};
		const cases = ['0', '-0', '007', '42', '-3.5', '1.25', '1,5', '-1,25', '1,234', '12,345', '123,4567', '0,001', '99999999999999999999', '1.', '.5', '-'];
		for (let i = 0; i < 2000; i++) cases.push(`${pick(['', '-'])}${Math.floor(rnd() * 1e6)}${pick(['', `.${Math.floor(rnd() * 1000)}`, `,${Math.floor(rnd() * 1000)}`])}`);
		for (const s of cases) {
			for (const d of ['.', ','] as const) expect(parseNumber(s, d), `${s} (${d})`).toBe(slow(s, d));
		}
	});
});

describe('parseBoolean', () => {
	it('reads yes/no styles', () => {
		expect(parseBoolean('Yes')).toBe(1);
		expect(parseBoolean('FALSE')).toBe(0);
		expect(parseBoolean('y')).toBe(1);
		expect(parseBoolean('1')).toBeNull();
		expect(parseBoolean('1', true)).toBe(1);
		expect(parseBoolean('maybe')).toBeNull();
	});
});
