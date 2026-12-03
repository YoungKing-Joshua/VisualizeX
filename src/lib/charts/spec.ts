/**
 * Chart specs: what the user asked for, independent of any rendering library.
 * Each chart kind declares its roles and the column types each role accepts;
 * the UI only offers valid columns and validation re-checks (types can change).
 */

import type { Column, ColumnType } from '@/lib/table/types';

export type ChartKind = 'bar' | 'line' | 'scatter' | 'pie' | 'histogram';
export type Aggregation = 'sum' | 'mean' | 'median' | 'min' | 'max' | 'count' | 'none';
export type TimeUnit = 'auto' | 'none' | 'day' | 'week' | 'month' | 'quarter' | 'year';
export type RoleKey = 'x' | 'y' | 'color';

export interface ChartSpec {
	kind: ChartKind;
	x: string | null;
	y: string[];
	color: string | null;
	agg: Aggregation;
	timeUnit: TimeUnit;
	/** Histogram bin count; null = automatic. */
	bins: number | null;
	/** Bar ordering for category axes. */
	sort: 'value' | 'label';
}

export interface RoleDef {
	key: RoleKey;
	label: string;
	accepts: ColumnType[];
	required: boolean;
	multiple?: boolean;
	help: string;
}

export interface ChartDef {
	label: string;
	description: string;
	roles: RoleDef[];
	aggs: Aggregation[];
}

const ROLE_COLOR: RoleDef = {
	key: 'color',
	label: 'Split by (optional)',
	accepts: ['category', 'boolean'],
	required: false,
	help: 'Draw a separate series for each value of a category.',
};

export const CHARTS: Record<ChartKind, ChartDef> = {
	bar: {
		label: 'Bar',
		description: 'Compare values across categories or time periods.',
		roles: [
			{ key: 'x', label: 'Categories (x-axis)', accepts: ['category', 'boolean', 'date'], required: true, help: 'One bar per category or time period.' },
			{ key: 'y', label: 'Values (y-axis)', accepts: ['number'], required: false, multiple: true, help: 'Leave empty to count rows.' },
			ROLE_COLOR,
		],
		aggs: ['sum', 'mean', 'median', 'min', 'max', 'count'],
	},
	line: {
		label: 'Line',
		description: 'Show how values change over time or along a numeric scale.',
		roles: [
			{ key: 'x', label: 'Along (x-axis)', accepts: ['date', 'number'], required: true, help: 'Usually a date or time column.' },
			{ key: 'y', label: 'Values (y-axis)', accepts: ['number'], required: true, multiple: true, help: 'One line per column.' },
			ROLE_COLOR,
		],
		aggs: ['none', 'sum', 'mean', 'median', 'min', 'max', 'count'],
	},
	scatter: {
		label: 'Scatter',
		description: 'See the relationship between two numeric columns.',
		roles: [
			{ key: 'x', label: 'X-axis', accepts: ['number', 'date'], required: true, help: 'A numeric or date column.' },
			{ key: 'y', label: 'Y-axis', accepts: ['number'], required: true, help: 'A numeric column.' },
			ROLE_COLOR,
		],
		aggs: ['none'],
	},
	pie: {
		label: 'Pie',
		description: 'Show parts of a whole for a few categories.',
		roles: [
			{ key: 'x', label: 'Slices', accepts: ['category', 'boolean'], required: true, help: 'One slice per category.' },
			{ key: 'y', label: 'Slice size (optional)', accepts: ['number'], required: false, help: 'Leave empty to count rows.' },
		],
		aggs: ['sum', 'count'],
	},
	histogram: {
		label: 'Histogram',
		description: 'Show how the values of one numeric column are distributed.',
		roles: [{ key: 'x', label: 'Values', accepts: ['number'], required: true, help: 'A numeric column.' }],
		aggs: ['count'],
	},
};

export const AGG_LABELS: Record<Aggregation, string> = {
	sum: 'Sum',
	mean: 'Average',
	median: 'Median',
	min: 'Minimum',
	max: 'Maximum',
	count: 'Count',
	none: 'No aggregation (every row)',
};

export const TIME_UNIT_LABELS: Record<TimeUnit, string> = {
	auto: 'Automatic',
	none: 'Exact dates',
	day: 'Day',
	week: 'Week',
	month: 'Month',
	quarter: 'Quarter',
	year: 'Year',
};

export function roleOf(kind: ChartKind, key: RoleKey): RoleDef | undefined {
	return CHARTS[kind].roles.find((r) => r.key === key);
}

export function columnFits(column: Pick<Column, 'settings'>, role: RoleDef): boolean {
	return role.accepts.includes(column.settings.type);
}

/** Works on the full Table (worker) and on TableMeta / TableShape (page). */
export function findColumn<C extends { key: string }>(table: { columns: C[] }, key: string | null): C | undefined {
	return key ? table.columns.find((c) => c.key === key) : undefined;
}

export function emptySpec(kind: ChartKind): ChartSpec {
	return { kind, x: null, y: [], color: null, agg: CHARTS[kind].aggs[0], timeUnit: 'auto', bins: null, sort: 'value' };
}
