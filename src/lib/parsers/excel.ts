/**
 * Spreadsheets (Excel .xlsx/.xlsm/.xlsb/.xls, OpenDocument .ods) -> RawTable.
 *
 * SheetJS CE 0.20.3 (vendored from the SheetJS CDN, see docs/decisions.md) reads the
 * workbook. We then turn one sheet into a grid of strings and reuse the same grid
 * stage as CSV (title rows above the header, blank rows, footers, header detection).
 *
 * - Formulas: the value Excel last calculated is used. Cells whose formula has no
 *   saved result are left blank and reported.
 * - Merged cells: the value is copied into every cell of the merge, except wide
 *   single-row title banners (copying those would make a title look like data).
 * - Dates: number cells with a date format become ISO text, so the profiler reads
 *   them exactly as it reads dates in CSV files (no time-zone shifts).
 * - Macros (VBA) are never read or run. We only note that the workbook had them.
 */

import * as XLSX from 'xlsx';
import * as cptable from 'xlsx/dist/cpexcel.full';
import { TableLoadError } from '@/lib/table/errors';
import type { RawTable, SheetInfo, TableWarning } from '@/lib/table/types';
import { nonEmptyCount, shapeGrid } from './grid';
import { hasMacros, readZipInfo } from './zipinfo';

// Code pages for legacy .xls files written in non-Western encodings.
XLSX.set_cptable(cptable);

export interface ExcelOptions {
	fileName: string;
	/** Sheet name to load; omit to use the first sheet that has data. */
	sheet?: string;
	hasHeader?: boolean;
}

/** Largest workbook (unpacked) we will try to read in the browser. */
export const MAX_UNPACKED_BYTES = 1.5 * 1024 ** 3;
/** Largest sheet (rows x columns) we will turn into a table in this version. */
export const MAX_CELLS = 20_000_000;

const PREVIEW_ROWS = 5;
const PREVIEW_COLS = 8;

type Cell = XLSX.CellObject & { z?: string | number };

const SSF = XLSX.SSF as {
	is_date: (fmt: string | number) => boolean;
	parse_date_code: (v: number, opts?: { date1904?: boolean }) => { y: number; m: number; d: number; H: number; M: number; S: number } | null;
	format: (fmt: string | number, v: unknown) => string;
};

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Excel error codes as stored in cells. */
const ERRORS: Record<number, string> = { 0x00: '#NULL!', 0x07: '#DIV/0!', 0x0f: '#VALUE!', 0x17: '#REF!', 0x1d: '#NAME?', 0x24: '#NUM!', 0x2a: '#N/A', 0x2b: '#GETTING_DATA' };

/** Currency symbols the profiler understands, found in a number format such as "GH₵"#,##0.00 or [$€-x-euro]. */
const KNOWN_CURRENCY = ['GH₵', 'GH¢', 'US$', 'R$', 'C$', 'A$', 'NZ$', 'HK$', 'S$', '$', '€', '£', '¥', '₹', '₦', '₵', '¢', '₩', '₽', '₺', '₪', '฿', '₱'];

function currencyOf(fmt: string): string | null {
	const firstSection = fmt.split(';')[0];
	const candidates: string[] = [];
	for (const m of firstSection.matchAll(/"([^"]+)"/g)) candidates.push(m[1].trim());
	for (const m of firstSection.matchAll(/\[\$([^\]-]+)/g)) candidates.push(m[1].trim());
	const bare = firstSection.replace(/"[^"]*"|\[[^\]]*\]/g, '');
	for (const sym of KNOWN_CURRENCY) if (bare.includes(sym)) candidates.push(sym);
	return candidates.find((c) => KNOWN_CURRENCY.includes(c)) ?? null;
}

function kindLabel(bytes: Uint8Array, fileName: string): string {
	const ext = fileName.toLowerCase().split('.').pop() ?? '';
	if (ext === 'ods') return 'OpenDocument spreadsheet (.ods)';
	if (ext === 'xls') return 'Excel 97-2003 (.xls)';
	if (ext === 'xlsb') return 'Excel binary (.xlsb)';
	if (ext === 'xlsm') return 'Excel with macros (.xlsm)';
	if (ext === 'numbers') return 'Apple Numbers';
	return bytes[0] === 0xd0 ? 'Excel 97-2003 (.xls)' : 'Excel (.xlsx)';
}

/** Safety checks that don't require reading the workbook. Returns warnings to show. */
function preflight(bytes: Uint8Array): TableWarning[] {
	const warnings: TableWarning[] = [];
	const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
	if (!isZip) return warnings;
	const info = readZipInfo(bytes);
	if (!info) {
		throw new TableLoadError(
			'This workbook is damaged',
			'The file looks like an Excel or OpenDocument workbook, but its contents are incomplete or corrupted (it may have been cut off while downloading).',
			'Download or export the file again. If it opens in Excel, use "Save as" to make a fresh copy, or save it as CSV.',
			'spreadsheet-corrupt',
		);
	}
	if (info.zip64 || info.totalUncompressed > MAX_UNPACKED_BYTES) {
		throw new TableLoadError(
			'This workbook is too large to open here',
			`Unpacked, the workbook would take up ${info.zip64 ? 'more than 4 GB' : `${(info.totalUncompressed / 1024 ** 3).toFixed(1)} GB`}, which is more than a browser tab can safely handle.`,
			'Save just the sheet you need as CSV, or remove unused sheets and columns. Support for very large files is planned.',
			'spreadsheet-too-large',
		);
	}
	if (hasMacros(info)) {
		warnings.push({ code: 'macros-ignored', message: 'This workbook contains macros. They were ignored and never run; only the cell values are read.' });
	}
	return warnings;
}

function readWorkbook(bytes: Uint8Array, extra: XLSX.ParsingOptions = {}): XLSX.WorkBook {
	try {
		return XLSX.read(bytes, {
			type: 'array',
			dense: true,
			cellFormula: true,
			cellNF: true,
			cellText: false,
			cellDates: false,
			cellStyles: false,
			bookVBA: false,
			WTF: false,
			...extra,
		});
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		if (/password|encrypt/i.test(msg)) {
			throw new TableLoadError(
				'This workbook is password-protected',
				'The file is encrypted, so its contents cannot be read without the password.',
				'Open it in Excel with the password, then save an unprotected copy (or save it as CSV) and upload that.',
				'spreadsheet-encrypted',
			);
		}
		if (e instanceof RangeError) throw e; // out of memory: reported by the caller
		throw new TableLoadError(
			'This workbook could not be read',
			`The file looks like a spreadsheet, but it could not be opened (${msg.slice(0, 120)}).`,
			'It may be damaged or in an unusual format. Open it in Excel, Google Sheets or LibreOffice and save it again as .xlsx or CSV.',
			'spreadsheet-unreadable',
		);
	}
}

function cellText(cell: Cell | undefined, date1904: boolean): { text: string; formulaNoValue: boolean } {
	if (!cell) return { text: '', formulaNoValue: false };
	if (cell.v === undefined || cell.v === null) return { text: '', formulaNoValue: !!cell.f };
	switch (cell.t) {
		case 's':
		case 'str' as XLSX.ExcelDataType:
			return { text: String(cell.v), formulaNoValue: false };
		case 'b':
			return { text: cell.v ? 'TRUE' : 'FALSE', formulaNoValue: false };
		case 'e':
			// Excel error values (#DIV/0!, #N/A, ...): the profiler treats these as missing.
			return { text: cell.w ?? ERRORS[cell.v as number] ?? '#N/A', formulaNoValue: false };
		case 'd':
			return { text: (cell.v as Date).toISOString(), formulaNoValue: false };
		case 'n': {
			const v = cell.v as number;
			const z = cell.z ?? 'General';
			if (z !== 'General' && SSF.is_date(z)) {
				const p = SSF.parse_date_code(v, { date1904 });
				if (p) {
					const hasDate = /[dy]/i.test(String(z).replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, ''));
					const time = `${pad(p.H)}:${pad(p.M)}:${pad(p.S)}`;
					if (!hasDate) return { text: time, formulaNoValue: false };
					const date = `${p.y}-${pad(p.m)}-${pad(p.d)}`;
					return { text: p.H || p.M || p.S ? `${date} ${time}` : date, formulaNoValue: false };
				}
			}
			const fmt = String(z);
			// Zero-padded codes (zip codes, IDs formatted "00000") and text format keep their look.
			if (/^0+$/.test(fmt) || fmt === '@') return { text: SSF.format(fmt, v), formulaNoValue: false };
			// Percentages: keep the number as shown (12.5%) so the profiler reads a percent column.
			if (/%/.test(fmt.replace(/"[^"]*"/g, ''))) return { text: `${Number((v * 100).toPrecision(12))}%`, formulaNoValue: false };
			// Currency formats: keep the symbol so axes and tooltips show it (the value is unchanged).
			const cur = fmt === 'General' ? null : currencyOf(fmt);
			if (cur) return { text: v < 0 ? `-${cur}${-v}` : `${cur}${v}`, formulaNoValue: false };
			return { text: String(v), formulaNoValue: false };
		}
		default:
			return { text: cell.v === undefined ? '' : String(cell.v), formulaNoValue: false };
	}
}

interface SheetGrid {
	grid: string[][];
	formulasNoValue: number;
	mergesFilled: number;
	rows: number;
	cols: number;
}

function sheetToGrid(ws: XLSX.WorkSheet, date1904: boolean, limitCells: boolean): SheetGrid {
	const data = (ws['!data'] ?? []) as (Cell[] | undefined)[];
	// Real used area: Excel's own range is often inflated by formatting far beyond the data.
	let lastRow = -1;
	let maxCol = -1;
	let minCol = Infinity;
	for (let r = 0; r < data.length; r++) {
		const row = data[r];
		if (!row) continue;
		for (let c = 0; c < row.length; c++) {
			const cell = row[c];
			if (cell && cell.v !== undefined && cell.v !== null && cell.v !== '') {
				lastRow = r;
				if (c > maxCol) maxCol = c;
				if (c < minCol) minCol = c;
			}
		}
	}
	if (lastRow < 0) return { grid: [], formulasNoValue: 0, mergesFilled: 0, rows: 0, cols: 0 };
	const rows = lastRow + 1;
	const cols = maxCol - minCol + 1;
	if (limitCells && rows * cols > MAX_CELLS) {
		throw new TableLoadError(
			'This sheet is too large to open here',
			`The sheet has about ${rows.toLocaleString('en-US')} rows and ${cols.toLocaleString('en-US')} columns (${(rows * cols).toLocaleString('en-US')} cells), more than this version can hold in a browser tab.`,
			'Save the sheet as CSV (VisualizeX streams CSV more efficiently), or remove columns you do not need. Support for very large files is planned.',
			'spreadsheet-too-large',
		);
	}

	let formulasNoValue = 0;
	const grid: string[][] = new Array(rows);
	for (let r = 0; r < rows; r++) {
		const src = data[r];
		const out = new Array<string>(cols).fill('');
		if (src) {
			for (let c = minCol; c <= maxCol; c++) {
				const { text, formulaNoValue } = cellText(src[c], date1904);
				out[c - minCol] = text;
				if (formulaNoValue) formulasNoValue++;
			}
		}
		grid[r] = out;
	}

	// Merged cells: copy the top-left value into the whole merged area.
	let mergesFilled = 0;
	for (const m of ws['!merges'] ?? []) {
		const r0 = m.s.r;
		const c0 = m.s.c - minCol;
		if (r0 >= rows || c0 < 0 || c0 >= cols) continue;
		const value = grid[r0][c0];
		if (!value) continue;
		const singleRow = m.s.r === m.e.r;
		const span = m.e.c - m.s.c + 1;
		if (singleRow && span >= Math.max(2, Math.ceil(cols * 0.8))) continue; // title banner
		for (let r = r0; r <= Math.min(m.e.r, rows - 1); r++) {
			for (let c = Math.max(0, c0); c <= Math.min(m.e.c - minCol, cols - 1); c++) {
				if (!grid[r][c]) grid[r][c] = value;
			}
		}
		mergesFilled++;
	}
	return { grid, formulasNoValue, mergesFilled, rows, cols };
}

function sheetHidden(wb: XLSX.WorkBook, index: number): boolean {
	return (wb.Workbook?.Sheets?.[index]?.Hidden ?? 0) !== 0;
}

/** Sheet names only (reads the workbook index, not the sheets). */
export function sheetNames(bytes: Uint8Array): string[] {
	preflight(bytes);
	return readWorkbook(bytes, { bookSheets: true }).SheetNames;
}

/**
 * List the sheets of a workbook with a small preview each, reading only the first
 * rows of every sheet. Used for the sheet picker.
 */
export function inspectWorkbook(bytes: Uint8Array): SheetInfo[] {
	preflight(bytes);
	// Enough rows to find data that starts below a long title block, without reading whole sheets.
	const wb = readWorkbook(bytes, { sheetRows: 200 });
	const date1904 = !!wb.Workbook?.WBProps?.date1904;
	return wb.SheetNames.map((name, index) => {
		const ws = wb.Sheets[name];
		const { grid } = sheetToGrid(ws, date1904, false);
		const full = ws['!fullref'] ?? ws['!ref'];
		const range = full ? XLSX.utils.decode_range(full) : null;
		const preview = grid
			.filter((r) => nonEmptyCount(r) > 0)
			.slice(0, PREVIEW_ROWS)
			.map((r) => r.slice(0, PREVIEW_COLS).map((c) => c.slice(0, 40)));
		return {
			name,
			index,
			hidden: sheetHidden(wb, index),
			rows: grid.length === 0 ? 0 : range ? range.e.r - range.s.r + 1 : grid.length,
			cols: grid.length === 0 ? 0 : range ? range.e.c - range.s.c + 1 : (grid[0]?.length ?? 0),
			preview,
		};
	});
}

/** The sheet to use when none was chosen: the largest visible sheet with data. */
export function defaultSheet(all: SheetInfo[]): SheetInfo | undefined {
	const size = (s: SheetInfo) => s.rows * s.cols;
	const withData = all.filter((s) => s.rows > 0);
	const visible = withData.filter((s) => !s.hidden);
	return (visible.length ? visible : withData).reduce<SheetInfo | undefined>((best, s) => (!best || size(s) > size(best) ? s : best), undefined);
}

export function parseExcelBytes(bytes: Uint8Array, opts: ExcelOptions, sheets?: SheetInfo[]): RawTable {
	if (bytes.length === 0) {
		throw new TableLoadError('The file is empty', 'The file has 0 bytes.', 'Check that you picked the right file.', 'empty-file');
	}
	const warnings = preflight(bytes);
	// A one-sheet workbook needs no inspection pass: read it once.
	const names = sheets ? null : sheetNames(bytes);
	const all = sheets ?? (names!.length === 1 ? [{ name: names![0], index: 0, hidden: false, rows: 1, cols: 1, preview: [] }] : inspectWorkbook(bytes));
	if (all.length === 0) {
		throw new TableLoadError('The workbook has no sheets', 'No worksheets were found in this file.', 'Check that you picked the right file.', 'empty-file');
	}
	const target = opts.sheet !== undefined ? all.find((s) => s.name === opts.sheet) : defaultSheet(all);
	if (!target) {
		if (opts.sheet !== undefined) {
			throw new TableLoadError('That sheet was not found', `The workbook has no sheet called "${opts.sheet}".`, 'Pick one of the sheets listed.', 'sheet-missing');
		}
		throw new TableLoadError('Every sheet in this workbook is empty', 'None of the sheets contain any data.', 'Check that you picked the right file, and that the data was saved.', 'empty-file');
	}

	const wb = readWorkbook(bytes, { sheets: target.name });
	const ws = wb.Sheets[target.name];
	if (!ws) throw new TableLoadError('That sheet could not be read', `The sheet "${target.name}" could not be opened.`, 'Pick another sheet, or save the workbook again and retry.', 'sheet-missing');
	const date1904 = !!wb.Workbook?.WBProps?.date1904;
	const { grid, formulasNoValue, mergesFilled, rows: usedRows, cols: usedCols } = sheetToGrid(ws, date1904, true);
	if (target.preview.length === 0 && all.length === 1) {
		// Single-sheet shortcut: fill in the real size now that the sheet has been read.
		target.rows = usedRows;
		target.cols = usedCols;
	}
	if (grid.length === 0) {
		throw new TableLoadError(`The sheet "${target.name}" is empty`, 'This sheet has no data in it.', all.length > 1 ? 'Pick another sheet.' : 'Check that you picked the right file.', 'empty-file');
	}

	const shaped = shapeGrid(grid, { hasHeader: opts.hasHeader, unit: 'row', container: 'sheet' });
	warnings.push(...shaped.warnings);
	if (mergesFilled) {
		warnings.push({
			code: 'merged-cells',
			message: `${mergesFilled} merged cell range${mergesFilled === 1 ? ' was' : 's were'} filled with ${mergesFilled === 1 ? 'its' : 'their'} value so every row has it.`,
		});
	}
	if (formulasNoValue) {
		warnings.push({
			code: 'formulas-no-value',
			message: `${formulasNoValue} formula cell${formulasNoValue === 1 ? ' has' : 's have'} no saved result and ${formulasNoValue === 1 ? 'was' : 'were'} left blank. Open the file in Excel and save it to store the results.`,
		});
	}
	if (target.hidden) warnings.push({ code: 'hidden-sheet', message: `"${target.name}" is a hidden sheet in the workbook.` });

	return {
		headers: shaped.headers,
		columns: shaped.columns,
		warnings,
		source: {
			fileName: opts.fileName,
			format: 'excel',
			formatLabel: kindLabel(bytes, opts.fileName),
			bytes: bytes.length,
			encoding: '',
			delimiter: '',
			sheet: { name: target.name, index: target.index, all },
			hasHeader: shaped.hasHeader,
			headerLine: shaped.skippedLeading + 1,
			skippedLeadingLines: shaped.skippedLeading,
		},
	};
}
