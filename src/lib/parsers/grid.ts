/**
 * Shared "grid of cell strings -> RawTable body" stage, used by every format that
 * produces rows of cells (CSV/TSV, Excel/ODS sheets, JSON arrays of arrays).
 * Handles blank rows, title lines above the header, footer notes, header detection,
 * a trailing Total row, ragged rows and empty columns.
 */

import { TableLoadError } from '@/lib/table/errors';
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
	rows: string[][];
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

export function shapeGrid(rows: string[][], opts: GridOptions): ShapedGrid {
	const warnings: TableWarning[] = [];
	const { unit, container } = opts;

	// Drop fully blank rows, remembering how many.
	let blankRows = 0;
	const nonBlank: string[][] = [];
	for (const r of rows) {
		if (nonEmptyCount(r) === 0) blankRows++;
		else nonBlank.push(r);
	}
	if (nonBlank.length === 0) {
		throw new TableLoadError(
			`The ${container} is empty`,
			`The ${container} only contains blank ${unit}s.`,
			container === 'sheet' ? 'Pick another sheet, or check that the data was saved in this workbook.' : 'Check that you picked the right file.',
			'empty-file',
		);
	}

	// Typical row width from the first 1000 rows.
	const probe = nonBlank.slice(0, 1000);
	const width = mode(probe.map((r) => r.length)).value;

	// Title / note lines above the header ("Sales report 2023", "Generated on ...").
	let start = 0;
	if (width >= 2) {
		const needed = Math.max(2, Math.ceil(width * 0.5));
		while (start < Math.min(nonBlank.length - 1, 30) && nonEmptyCount(nonBlank[start]) < needed) start++;
		if (start >= 30 || start >= nonBlank.length - 1) start = 0;
	}
	const leading = nonBlank.slice(0, start);
	let dataRows = nonBlank.slice(start);
	if (start > 0) {
		warnings.push({
			code: 'preamble-skipped',
			message: `Skipped ${plural(start, unit)} above the column headers (${leading
				.map((r) => `"${r.filter((c) => c.trim()).join(' ').slice(0, 40)}"`)
				.join(', ')}).`,
		});
	}

	// Footer notes: trailing rows with a single non-numeric cell in a multi-column table.
	if (width >= 3) {
		let end = dataRows.length;
		while (end > 1) {
			const r = dataRows[end - 1];
			const filled = r.filter((c) => c.trim() !== '');
			if (filled.length === 1 && parseNumber(filled[0]) === null && dataRows.length - end < 5) end--;
			else break;
		}
		if (end < dataRows.length) {
			const removed = dataRows.length - end;
			warnings.push({
				code: 'footer-skipped',
				message: `Skipped ${removed} note ${unit}${removed === 1 ? '' : 's'} at the end of the ${container} (e.g. "${dataRows[end]
					.filter((c) => c.trim())
					.join(' ')
					.slice(0, 40)}").`,
			});
			dataRows = dataRows.slice(0, end);
		}
	}

	const hasHeader = opts.hasHeader ?? !firstRowIsData(dataRows[0], dataRows.slice(1));
	let headers = hasHeader ? dataRows[0].map((h) => h.trim()) : [];
	const body = hasHeader ? dataRows.slice(1) : dataRows;
	if (body.length === 0) {
		throw new TableLoadError(
			`The ${container} has column names but no data`,
			`Found the columns ${headers
				.filter((h) => h)
				.slice(0, 5)
				.map((h) => `"${h}"`)
				.join(', ')}${headers.length > 5 ? ', ...' : ''}, but no rows of data underneath.`,
			`Check that the ${container} was exported completely. If the first row is actually data, turn off "First row contains column names".`,
			'no-rows',
		);
	}

	// A "Total" row at the bottom would double-count in charts.
	const lastRow = body[body.length - 1];
	const firstCell = lastRow.find((c) => c.trim() !== '')?.trim() ?? '';
	if (body.length > 2 && /^(grand\s+)?totals?:?$/i.test(firstCell)) {
		body.pop();
		warnings.push({
			code: 'total-row-skipped',
			message: `Skipped the "${firstCell}" row at the end so it isn't counted twice in charts.`,
		});
	}

	// Normalise row widths.
	let cols = Math.max(hasHeader ? headers.length : 0, width);
	if (hasHeader) {
		while (headers.length < cols) headers.push('');
	}
	let short = 0;
	let long = 0;
	const longExamples: number[] = [];
	for (let i = 0; i < body.length; i++) {
		const r = body[i];
		if (r.length < cols) {
			short++;
			while (r.length < cols) r.push('');
		} else if (r.length > cols) {
			// extra cells: drop if empty, otherwise widen the table
			let last = r.length;
			while (last > cols && r[last - 1].trim() === '') last--;
			r.length = last;
			if (last > cols) {
				long++;
				if (longExamples.length < 3) longExamples.push(i + 1);
				cols = last;
			}
		}
	}
	if (long) {
		for (const r of body) while (r.length < cols) r.push('');
		while (headers.length < cols) headers.push('');
		warnings.push({
			code: 'ragged-long',
			message: `${long} row${long === 1 ? ' has' : 's have'} more values than there are column names (e.g. data row ${longExamples.join(', ')}). Extra columns were added; check the delimiter if this looks wrong.`,
		});
	}
	// Spreadsheet rows routinely end early (trailing empty cells aren't stored), so this is only news for text files.
	if (short && unit === 'line') {
		warnings.push({
			code: 'ragged-short',
			message: `${short} row${short === 1 ? ' has' : 's have'} fewer values than there are columns; the missing cells were left blank.`,
		});
	}

	// Drop columns with no header and no data at all (trailing delimiters, empty spreadsheet columns).
	const keep: number[] = [];
	for (let c = 0; c < cols; c++) {
		const named = hasHeader && (headers[c] ?? '').trim() !== '';
		if (named || body.some((r) => (r[c] ?? '').trim() !== '')) keep.push(c);
	}
	if (keep.length < cols) {
		headers = keep.map((c) => headers[c] ?? '');
		for (let i = 0; i < body.length; i++) body[i] = keep.map((c) => body[i][c]);
		cols = keep.length;
	}
	if (!hasHeader) headers = Array.from({ length: cols }, () => '');

	if (blankRows) {
		warnings.push({ code: 'blank-rows', message: `Ignored ${plural(blankRows, `blank ${unit}`)}.` });
	}
	if (!hasHeader) {
		warnings.push({
			code: 'no-header',
			message: 'The first row looks like data, so columns were named "Column 1", "Column 2", ... You can change this under file settings.',
		});
	}

	return { headers, rows: body, warnings, hasHeader, skippedLeading: start };
}
