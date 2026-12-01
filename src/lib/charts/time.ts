/** UTC date bucketing and labels for time axes. */

import type { TimeUnit } from './spec';

export type ConcreteUnit = Exclude<TimeUnit, 'auto'>;

const DAY = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function truncate(t: number, unit: ConcreteUnit): number {
	if (unit === 'none') return t;
	const d = new Date(t);
	const y = d.getUTCFullYear();
	const m = d.getUTCMonth();
	switch (unit) {
		case 'day':
			return Date.UTC(y, m, d.getUTCDate());
		case 'week': {
			const day = Date.UTC(y, m, d.getUTCDate());
			const dow = (new Date(day).getUTCDay() + 6) % 7; // Monday = 0
			return day - dow * DAY;
		}
		case 'month':
			return Date.UTC(y, m, 1);
		case 'quarter':
			return Date.UTC(y, m - (m % 3), 1);
		case 'year':
			return Date.UTC(y, 0, 1);
	}
}

/** Pick the finest unit that yields at most `target` buckets. */
export function autoUnit(times: Float64Array | number[], target: number): ConcreteUnit {
	const distinct = new Set<number>();
	for (const t of times) {
		if (Number.isNaN(t)) continue;
		distinct.add(t);
		if (distinct.size > target) break;
	}
	if (distinct.size <= target) return 'none';
	for (const unit of ['day', 'week', 'month', 'quarter', 'year'] as const) {
		const buckets = new Set<number>();
		let over = false;
		for (const t of times) {
			if (Number.isNaN(t)) continue;
			buckets.add(truncate(t, unit));
			if (buckets.size > target) {
				over = true;
				break;
			}
		}
		if (!over) return unit;
	}
	return 'year';
}

export function hasTimeOfDay(times: Float64Array | number[]): boolean {
	for (const t of times) if (!Number.isNaN(t) && t % DAY !== 0) return true;
	return false;
}

export function formatTime(t: number, unit: ConcreteUnit, withTime = false): string {
	const d = new Date(t);
	const y = d.getUTCFullYear();
	const m = d.getUTCMonth();
	switch (unit) {
		case 'year':
			return String(y);
		case 'quarter':
			return `${y} Q${Math.floor(m / 3) + 1}`;
		case 'month':
			return `${MONTHS[m]} ${y}`;
		case 'week':
			return `Week of ${d.getUTCDate()} ${MONTHS[m]} ${y}`;
		default: {
			const base = `${d.getUTCDate()} ${MONTHS[m]} ${y}`;
			if (!withTime) return base;
			const hh = String(d.getUTCHours()).padStart(2, '0');
			const mm = String(d.getUTCMinutes()).padStart(2, '0');
			return `${base} ${hh}:${mm}`;
		}
	}
}
