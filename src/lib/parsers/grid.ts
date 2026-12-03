/**
 * Shared "rows of cell strings -> compact columns" stage, used by every format that
 * produces rows (CSV/TSV, Excel/ODS sheets, JSON arrays of arrays).
 *
 * Handles blank rows, title lines above the header, footer notes, header detection,
 * a trailing Total row, ragged rows and empty columns.
 *
 * It works incrementally (GridBuilder) so large files stream straight into compact
 * columns: the first rows are buffered to detect the layout, the last few are held
 * back so footers and a Total row can still be dropped, and everything in between
 * goes directly into the column stores. shapeGrid() is the same thing for an array.
 */

import { TableLoadError } from '@/lib/table/errors';
import { RawColumnBuilder, type RawColumn } from '@/lib/table/store';
import type { TableWarning } from '@/lib/table/types';
import { isMissing, parseDate, parseNumber } from '@/lib/profile/values';

export interface GridOptions {
	/** Force header on/off; omit to detect. */
	hasHeader?: boolean;
	/** How rows are called in messages: "line" for text files, "row" for spreadsheets. */
	unit: 'line' | 'row';
	/** What to call the container in messages, e.g. "file" or "sheet". */
	container: 'file' | 'sheet';
}

export interface ShapedGrid {
	headers: string[];
	columns: RawColumn[];
	rowCount: number;
	warnings: TableWarning[];
	hasHeader: boolean;
	/** Number of non-blank rows skipped above the header. */
	skippedLeading: number;
}

export function nonEmptyCount(row: string[]): number {
	let n = 0;
	for (const c of row) if (c.trim() !== '') n++;
	return n;
}

export function mode(nums: number[]): { value: number; share: number } {
	const counts = new Map<number, number>();
	for (const n of nums) counts.set(n, (counts.get(n) ?? 0) + 1);
	let best = 0;
	let bestCount = 0;
	for (const [v, c] of counts) {
		if (c > bestCount || (c === bestCount && v > best)) {
			best = v;
			bestCount = c;
		}
	}
	return { value: best, share: nums.length ? bestCount / nums.length : 0 };
}

function looksLikeDataValue(cell: string): boolean {
	if (isMissing(cell)) return false;
	return parseNumber(cell, '.') !== null || parseNumber(cell, ',') !== null || parseDate(cell, { order: 'dmy' }) !== null;
}

/** True when the first row looks like data rather than column names. */
export function firstRowIsData(first: string[], rest: string[][]): boolean {
	const filled = first.filter((c) => c.trim() !== '');
	if (filled.length === 0) return false;
	if (!filled.every(looksLikeDataValue)) return false;
	// Year-style headers ("2019", "2020") over numeric data are rare; if there's
	// no following data we can't tell, so assume a header.
	return rest.length > 0;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Rows buffered to detect width, title lines and the header. */
const DETECT_ROWS = 1000;
/** Rows held back at the end for footer-note / Total-row detection. */
const TAIL_ROWS = 6;

export class GridBuilder {
	private readonly opts: GridOptions;
	private blankRows = 0;
	/** Non-blank rows seen before the layout is decided. */
	private head: string[][] = [];
	private decided = false;
	// decided layout
	private width = 0;
	private start = 0;
	private hasHeader = true;
	private headers: string[] = [];
	private cols = 0;
	private builders: RawColumnBuilder[] = [];
	private nonEmpty: number[] = [];
	private tail: string[][] = [];
	private committed = 0;
	private short = 0;
	private long = 0;
	private longExamples: number[] = [];
	private dataIndex = 0;
	private readonly warnings: TableWarning[] = [];

	constructor(opts: GridOptions) {
		this.opts = opts;
	}

	push(row: string[]) {
		if (nonEmptyCount(row) === 0) {
			this.blankRows++;
			return;
		}
		if (!this.decided) {
			this.head.push(row);
			if (this.head.length >= DETECT_ROWS) this.decide();
			return;
		}
		this.accept(row);
	}

	/** Decide width, title lines and header from the buffered rows, then stream them in. */
	private decide() {
		this.decided = true;
		const { unit, container } = this.opts;
		const nonBlank = this.head;
		this.head = [];
		if (nonBlank.length === 0) {
			throw new TableLoadError(
				`The ${container} is empty`,
				`The ${container} only contains blank ${unit}s.`,
				container === 'sheet' ? 'Pick another sheet, or check that the data was saved in this workbook.' : 'Check that you picked the right file.',
				'empty-file',
			);
		}
		this.width = mode(nonBlank.map((r) => r.length)).value;
		let start = 0;
		if (this.width >= 2) {
			const needed = Math.max(2, Math.ceil(this.width * 0.5));
			while (start < Math.min(nonBlank.length - 1, 30) && nonEmptyCount(nonBlank[start]) < needed) start++;
			if (start >= 30 || start >= nonBlank.length - 1) start = 0;
		}
		this.start = start;
		if (start > 0) {
			this.warnings.push({
				code: 'preamble-skipped',
				message: `Skipped ${plural(start, unit)} above the column headers (${nonBlank
					.slice(0, start)
					.map((r) => `"${r.filter((c) => c.trim()).join(' ').slice(0, 40)}"`)
					.join(', ')}).`,
			});
		}
		const dataRows = nonBlank.slice(start);
		// With the whole input buffered, header detection sees the same rows as before streaming.
		this.hasHeader = this.opts.hasHeader ?? !firstRowIsData(dataRows[0], dataRows.slice(1));
		this.headers = this.hasHeader ? dataRows[0].map((h) => h.trim()) : [];
		this.cols = Math.max(this.hasHeader ? this.headers.length : 0, this.width);
		if (this.hasHeader) while (this.headers.length < this.cols) this.headers.push('');
		this.builders = Array.from({ length: this.cols }, () => new RawColumnBuilder());
		this.nonEmpty = new Array(this.cols).fill(0);
		for (const r of this.hasHeader ? dataRows.slice(1) : dataRows) this.accept(r);
	}

	private accept(row: string[]) {
		this.tail.push(row);
		if (this.tail.length > TAIL_ROWS) this.commit(this.tail.shift()!);
	}

	private commit(input: string[]) {
		const r = input;
		const i = this.dataIndex++;
		if (r.length < this.cols) {
			this.short++;
		} else if (r.length > this.cols) {
			// extra cells: drop if empty, otherwise widen the table
			let last = r.length;
			while (last > this.cols && r[last - 1].trim() === '') last--;
			if (last > this.cols) {
				this.long++;
				if (this.longExamples.length < 3) this.longExamples.push(i + 1);
				for (let c = this.cols; c < last; c++) {
					const b = new RawColumnBuilder();
					b.padTo(this.committed);
					this.builders.push(b);
					this.nonEmpty.push(0);
					if (this.hasHeader) this.headers.push('');
				}
				this.cols = last;
			}
		}
		for (let c = 0; c < this.cols; c++) {
			const v = r[c] ?? '';
			if (v.trim() !== '') this.nonEmpty[c]++;
			this.builders[c].push(v);
		}
		this.committed++;
	}

	finish(): ShapedGrid {
		if (!this.decided) this.decide();
		const { unit, container } = this.opts;

		// Footer notes: trailing rows with a single non-numeric cell in a multi-column table.
		const tail = this.tail;
		if (this.width >= 3) {
			// Same rule as before streaming: at most 5 trailing rows, never the first row (the header).
			const headerRows = this.hasHeader ? 1 : 0;
			let end = tail.length;
			while (end > 0 && this.committed + end + headerRows > 1 && tail.length - end < 5) {
				const filled = tail[end - 1].filter((c) => c.trim() !== '');
				if (filled.length === 1 && parseNumber(filled[0]) === null) end--;
				else break;
			}
			if (end < tail.length) {
				const removed = tail.length - end;
				this.warnings.push({
					code: 'footer-skipped',
					message: `Skipped ${removed} note ${unit}${removed === 1 ? '' : 's'} at the end of the ${container} (e.g. "${tail[end]
						.filter((c) => c.trim())
						.join(' ')
						.slice(0, 40)}").`,
				});
				tail.length = end;
			}
		}

		const bodyCount = this.committed + tail.length;
		if (bodyCount === 0) {
			throw new TableLoadError(
				`The ${container} has column names but no data`,
				`Found the columns ${this.headers
					.filter((h) => h)
					.slice(0, 5)
					.map((h) => `"${h}"`)
					.join(', ')}${this.headers.length > 5 ? ', ...' : ''}, but no rows of data underneath.`,
				`Check that the ${container} was exported completely. If the first row is actually data, turn off "First row contains column names".`,
				'no-rows',
			);
		}

		// A "Total" row at the bottom would double-count in charts.
		const lastRow = tail[tail.length - 1];
		if (lastRow && bodyCount > 2) {
			const firstCell = lastRow.find((c) => c.trim() !== '')?.trim() ?? '';
			if (/^(grand\s+)?totals?:?$/i.test(firstCell)) {
				tail.pop();
				this.warnings.push({ code: 'total-row-skipped', message: `Skipped the "${firstCell}" row at the end so it isn't counted twice in charts.` });
			}
		}
		for (const r of tail) this.commit(r);
		this.tail = [];

		if (this.long) {
			this.warnings.push({
				code: 'ragged-long',
				message: `${this.long} row${this.long === 1 ? ' has' : 's have'} more values than there are column names (e.g. data row ${this.longExamples.join(', ')}). Extra columns were added; check the delimiter if this looks wrong.`,
			});
		}
		// Spreadsheet rows routinely end early (trailing empty cells aren't stored), so this is only news for text files.
		if (this.short && unit === 'line') {
			this.warnings.push({
				code: 'ragged-short',
				message: `${this.short} row${this.short === 1 ? ' has' : 's have'} fewer values than there are columns; the missing cells were left blank.`,
			});
		}

		// Drop columns with no header and no data at all (trailing delimiters, empty spreadsheet columns).
		const keep: number[] = [];
		for (let c = 0; c < this.cols; c++) {
			const named = this.hasHeader && (this.headers[c] ?? '').trim() !== '';
			if (named || this.nonEmpty[c] > 0) keep.push(c);
		}
		const headers = this.hasHeader ? keep.map((c) => this.headers[c] ?? '') : keep.map(() => '');
		const columns = keep.map((c) => this.builders[c].build());

		if (this.blankRows) this.warnings.push({ code: 'blank-rows', message: `Ignored ${plural(this.blankRows, `blank ${unit}`)}.` });
		if (!this.hasHeader) {
			this.warnings.push({
				code: 'no-header',
				message: 'The first row looks like data, so columns were named "Column 1", "Column 2", ... You can change this under file settings.',
			});
		}
		return { headers, columns, rowCount: this.committed, warnings: this.warnings, hasHeader: this.hasHeader, skippedLeading: this.start };
	}
}

/** The grid stage for rows already in memory. */
export function shapeGrid(rows: string[][], opts: GridOptions): ShapedGrid {
	const g = new GridBuilder(opts);
	for (const r of rows) g.push(r);
	return g.finish();
}
