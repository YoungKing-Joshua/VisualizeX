/**
 * The normalized table: every file format is parsed into this shape, and
 * everything downstream (profiling, suggestions, validation, rendering) only
 * ever sees this shape. A new format = a new parser that produces a RawTable.
 */

export type ColumnType = 'number' | 'date' | 'category' | 'text' | 'boolean' | 'id';

export const COLUMN_TYPES: ColumnType[] = ['number', 'date', 'category', 'text', 'boolean', 'id'];

export const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
	number: 'Number',
	date: 'Date / time',
	category: 'Category',
	text: 'Text',
	boolean: 'True / false',
	id: 'ID / code',
};

import type { RawColumn, StringValues } from './store';

/** Day/month order for numeric dates such as 03/04/2023. */
export type DateOrder = 'dmy' | 'mdy' | 'ymd';

/** How numbers are written: which character is the decimal separator. */
export type DecimalSeparator = '.' | ',';

/**
 * Output of a format parser, before any type inference. Small/array-based parsers
 * give `rows`; streaming parsers give compact `columns` directly (never both).
 */
export interface RawTable {
	/** Header names exactly as they appeared (may be empty or duplicated). */
	headers: string[];
	/** Cell strings, row-major. Every row has headers.length cells. */
	rows?: string[][];
	/** Column-major compact storage, one per header. */
	columns?: RawColumn[];
	warnings: TableWarning[];
	source: SourceInfo;
}

export type SourceFormat = 'csv' | 'excel' | 'json' | 'parquet';

export interface SheetInfo {
	name: string;
	index: number;
	hidden: boolean;
	/** Used range size (rows x columns), before header detection. */
	rows: number;
	cols: number;
	/** First few non-blank rows, for the sheet picker. */
	preview: string[][];
}

export interface SourceInfo {
	fileName: string;
	format: SourceFormat;
	/** Human label of the concrete format, e.g. "CSV", "Excel (.xlsx)", "JSON lines". */
	formatLabel?: string;
	bytes: number;
	encoding: string;
	/** Delimiter for text formats; '' when not applicable. */
	delimiter: string;
	/** Spreadsheets: the sheet this table came from, and the workbook's other sheets. */
	sheet?: { name: string; index: number; all: SheetInfo[] };
	/** JSON: where the records were found, e.g. "data.items" ("" = the top level). */
	jsonPath?: string;
	hasHeader: boolean;
	/** 1-based line number of the header row in the original file. */
	headerLine: number;
	skippedLeadingLines: number;
}

export interface TableWarning {
	code: string;
	message: string;
}

export interface ColumnProfile {
	inferredType: ColumnType;
	/** Share (0-1) of non-missing values that fit the inferred type. */
	confidence: number;
	/** Plain-language reason for the inferred type. */
	reason: string;
	/** Share (0-1) of non-missing values that would parse as each type. */
	fit: Record<'number' | 'date' | 'boolean', number>;
	rows: number;
	missing: number;
	distinct: number;
	/** Distinct count is a lower bound when this is true (capped for memory). */
	distinctCapped: boolean;
	samples: string[];
	numberStyle: { decimal: DecimalSeparator; ambiguous: boolean };
	dateOrder: { order: DateOrder; ambiguous: boolean };
	/** Unit symbol seen on numbers, e.g. "%" or "$". */
	unit?: string;
	/** Number columns that look like years (e.g. 1990-2030 integers). */
	yearLike: boolean;
	/** Epoch timestamps: unit of numeric date values. */
	epoch?: 'ms' | 's';
	notes: string[];
}

export interface ColumnSettings {
	type: ColumnType;
	decimal: DecimalSeparator;
	dateOrder: DateOrder;
	epoch?: 'ms' | 's';
}

export interface Column {
	/** Stable key, unique within the table. */
	key: string;
	/** Display name: trimmed, filled if empty, de-duplicated. */
	name: string;
	originalName: string;
	/** Original cell text, kept (compactly) so the column can be re-typed at any time. */
	raw: RawColumn;
	profile: ColumnProfile;
	settings: ColumnSettings;
	/** True when the user changed the type or format away from the inferred one. */
	overridden: boolean;
	/**
	 * Parsed values for the effective type.
	 * number/date/boolean: Float64Array (date = epoch ms UTC, boolean = 1/0), NaN = missing/invalid.
	 * category/text/id: StringValues (get(i) gives the label or null when missing).
	 */
	values: Float64Array | StringValues;
	/** Non-missing raw cells that could not be read as the effective type. */
	invalid: number;
	invalidSamples: string[];
}

export interface Table {
	name: string;
	rowCount: number;
	columns: Column[];
	warnings: TableWarning[];
	source: SourceInfo;
}

/**
 * What the page holds about a column. The data itself stays in the worker; the
 * page gets the profile, settings and the first rows for previews.
 */
export type ColumnMeta = Omit<Column, 'raw' | 'values'> & {
	/** First rows of original text, for the Rows preview. */
	preview: string[];
	/** Smallest and largest parsed value (number/date columns), for suggestions. */
	min?: number;
	max?: number;
};

export interface TableMeta {
	name: string;
	rowCount: number;
	columns: ColumnMeta[];
	warnings: TableWarning[];
	source: SourceInfo;
}

/** The parts of a column that chart specs and suggestions need (both Column and ColumnMeta have them). */
export type ColumnShape = Pick<Column, 'key' | 'name' | 'profile' | 'settings' | 'invalid'> & { min?: number };
export interface TableShape {
	rowCount: number;
	columns: ColumnShape[];
}

export function isNumericValues(values: Column['values']): values is Float64Array {
	return values instanceof Float64Array;
}
