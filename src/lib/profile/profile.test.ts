import { describe, expect, it } from 'vitest';
import { profileColumn } from './profile';

const dmy = { decimal: '.' as const, dateOrder: 'dmy' as const };

describe('profileColumn', () => {
	it('numbers with currency and junk', () => {
		const p = profileColumn('Revenue', ['$1,234.50', '$2,050.00', '$980.25', '$12,400', 'n/a', '$3,310.10', '$0.99'], dmy);
		expect(p.inferredType).toBe('number');
		expect(p.unit).toBe('$');
		expect(p.missing).toBe(1);
	});

	it('mostly numbers with a stray word is still a number', () => {
		const vals = Array.from({ length: 20 }, (_, i) => String(i * 3));
		vals.push('approx 10');
		expect(profileColumn('Staff', vals, dmy).inferredType).toBe('number');
	});

	it('half numbers is not a number, with a note', () => {
		const p = profileColumn('Mixed', ['1', '2', 'three', 'four', 'five', '6'], dmy);
		expect(p.inferredType).not.toBe('number');
		expect(p.notes.join(' ')).toMatch(/look like numbers/);
	});

	it('detects comma decimals from evidence', () => {
		const p = profileColumn('Temp', ['3,5', '6,25', '11,0', '-1,5'], dmy);
		expect(p.inferredType).toBe('number');
		expect(p.numberStyle.decimal).toBe(',');
	});

	it('ambiguous 1,234 falls back to the hint', () => {
		expect(profileColumn('x', ['1,234', '2,500'], dmy).numberStyle).toEqual({ decimal: '.', ambiguous: true });
		expect(profileColumn('x', ['1,234', '2,500'], { ...dmy, decimal: ',' }).numberStyle.decimal).toBe(',');
	});

	it('dates with day-first evidence', () => {
		const p = profileColumn('when', ['01/02/2024', '15/02/2024', '03/03/2024'], { ...dmy, dateOrder: 'mdy' });
		expect(p.inferredType).toBe('date');
		expect(p.dateOrder).toEqual({ order: 'dmy', ambiguous: false });
	});

	it('ambiguous dates use the hint and say so', () => {
		const p = profileColumn('when', ['01/02/2024', '03/04/2024'], { ...dmy, dateOrder: 'mdy' });
		expect(p.dateOrder).toEqual({ order: 'mdy', ambiguous: true });
	});

	it('mixed date formats', () => {
		const p = profileColumn('when', ['2024-01-05', 'Jan 12, 2024', '15/01/2024', '20 Feb 2024', '2024-03-01T09:30:00Z'], dmy);
		expect(p.inferredType).toBe('date');
		expect(p.fit.date).toBe(1);
	});

	it('booleans', () => {
		expect(profileColumn('active', ['Yes', 'No', 'yes', 'no', 'Yes'], dmy).inferredType).toBe('boolean');
	});

	it('0/1 stays numeric', () => {
		expect(profileColumn('flag', ['0', '1', '1', '0'], dmy).inferredType).toBe('number');
	});

	it('leading-zero codes are ids', () => {
		expect(profileColumn('zip', ['00501', '02134', '10001', '07030'], dmy).inferredType).toBe('id');
	});

	it('unique integers named like ids are ids', () => {
		expect(profileColumn('customer_id', ['1001', '1002', '1003', '1004'], dmy).inferredType).toBe('id');
		expect(profileColumn('customerId', ['1001', '1002', '1003', '1004'], dmy).inferredType).toBe('id');
	});

	it('"paid" is not an id column', () => {
		expect(profileColumn('paid', ['10', '20', '30', '40'], dmy).inferredType).toBe('number');
	});

	it('year columns become dates', () => {
		const p = profileColumn('Year', ['2019', '2020', '2021'], dmy);
		expect(p.inferredType).toBe('date');
		expect(p.yearLike).toBe(true);
	});

	it('epoch milliseconds in a time column', () => {
		const p = profileColumn('day_time', ['1685577600000', '1685581200000'], dmy);
		expect(p.inferredType).toBe('date');
		expect(p.epoch).toBe('ms');
	});

	it('big integers elsewhere stay numbers', () => {
		expect(profileColumn('population', ['33475870', '223804632'], dmy).inferredType).toBe('number');
	});

	it('short repeated labels are categories', () => {
		expect(profileColumn('region', ['North', 'South', 'North', 'East'], dmy).inferredType).toBe('category');
	});

	it('small unique label sets are categories, not ids', () => {
		expect(profileColumn('region', ['North', 'South', 'East', 'West'], dmy).inferredType).toBe('category');
	});

	it('long free text', () => {
		const v = Array.from({ length: 10 }, (_, i) => `This is a long free text comment number ${i} with plenty of words in it`);
		expect(profileColumn('comment', v, dmy).inferredType).toBe('text');
	});

	it('unique codes with digits are ids', () => {
		const v = Array.from({ length: 12 }, (_, i) => `T-${1000 + i}`);
		expect(profileColumn('ticket', v, dmy).inferredType).toBe('id');
	});

	it('empty column', () => {
		const p = profileColumn('blank', ['', 'NA', ''], dmy);
		expect(p.inferredType).toBe('text');
		expect(p.confidence).toBe(0);
		expect(p.reason).toMatch(/empty/);
	});
});
