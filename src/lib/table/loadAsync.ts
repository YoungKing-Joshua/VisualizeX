/**
 * Loading a file from disk (File/Blob) in the worker, with streaming where the
 * format allows it, a memory check before reading, and honest progress.
 *
 * Format code is loaded on demand: a CSV never downloads the Excel, JSON or
 * Parquet readers.
 */

import { blobSource, parseCsvStream } from '@/lib/parsers/csv';
import type { ProfileHints } from '@/lib/profile/profile';
import { assertFits, type MemoryBudget } from './budget';
import { buildTable } from './build';
import { detectKind } from './detect';
import { TableLoadError } from './errors';
import type { RawTable, SheetInfo, Table } from './types';

export type LoadStage = 'reading' | 'parsing' | 'profiling';

export interface LoadProgress {
	stage: LoadStage;
	/** 0-1, or null when this step cannot report progress (Excel parsing). */
	fraction: number | null;
	/** For steps without progress: estimated duration on a typical computer. */
	estimateMs?: number;
}

export interface BlobLoadOptions {
	fileName: string;
	delimiter?: string;
	hasHeader?: boolean;
	sheet?: string;
	hints?: Partial<ProfileHints>;
	budget?: MemoryBudget;
	onProgress?: (p: LoadProgress) => void;
}

export type BlobLoadResult = { kind: 'table'; table: Table } | { kind: 'choose-sheet'; sheets: SheetInfo[] };

/** Files up to this size are read whole (every JSON shape supported); larger ones are streamed. */
const JSON_WHOLE_LIMIT = 16 * 1024 * 1024;
/** Above this, whole-document JSON cannot be held as one string by browsers. */
const JSON_STRING_LIMIT = 400 * 1024 * 1024;
/**
 * Measured SheetJS throughput on sheet XML (bytes per ms) on the reference laptop
 * (docs/decisions.md). Used only to show an estimate while Excel parsing runs.
 */
export const EXCEL_XML_BYTES_PER_MS = 2_300; // 40 MB of sheet XML parsed in ~17.7 s

async function readAll(blob: Blob): Promise<Uint8Array> {
	return new Uint8Array(await blob.arrayBuffer());
}

export async function loadBlob(blob: Blob, opts: BlobLoadOptions): Promise<BlobLoadResult> {
	const progress = opts.onProgress ?? (() => undefined);
	progress({ stage: 'reading', fraction: 0 });
	if (blob.size === 0) {
		throw new TableLoadError('The file is empty', 'The file has 0 bytes.', 'Check that you picked the right file and that it was saved with its contents.', 'empty-file');
	}
	const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
	const kind = detectKind(head, opts.fileName);
	const parsing = (f: number | null, estimateMs?: number) => progress({ stage: 'parsing', fraction: f, estimateMs });

	let raw: RawTable;
	switch (kind) {
		case 'csv': {
			assertFits('csv', blob.size, opts.budget);
			raw = await parseCsvStream(blobSource(blob), { fileName: opts.fileName, delimiter: opts.delimiter, hasHeader: opts.hasHeader, onProgress: parsing });
			break;
		}
		case 'json': {
			const json = await import('@/lib/parsers/json');
			if (blob.size <= JSON_WHOLE_LIMIT) {
				assertFits('json', blob.size, opts.budget);
				raw = json.parseJsonBytes(await readAll(blob), { fileName: opts.fileName, hasHeader: opts.hasHeader, onProgress: parsing });
				break;
			}
			assertFits('ndjson', blob.size, opts.budget);
			const streamed = await json.parseJsonStream(blobSource(blob), { fileName: opts.fileName, hasHeader: opts.hasHeader, onProgress: parsing });
			if (streamed) {
				raw = streamed;
				break;
			}
			// Records nested in a wrapper object: the whole document is needed.
			if (blob.size > JSON_STRING_LIMIT) {
				throw new TableLoadError(
					'This JSON file is too large to read in one piece',
					'Its records are nested inside an object, which can only be read by loading the whole document, and browsers cannot hold a text this large.',
					'Export it as a top-level array of records or as JSON Lines (one record per line); VisualizeX reads those in pieces. CSV or Parquet also work.',
					'json-too-large',
				);
			}
			assertFits('json', blob.size, opts.budget);
			raw = json.parseJsonBytes(await readAll(blob), { fileName: opts.fileName, hasHeader: opts.hasHeader, onProgress: parsing });
			break;
		}
		case 'excel': {
			const [{ readZipInfoFromBlob, sheetBytes }, excel] = await Promise.all([import('@/lib/parsers/zipinfo'), import('@/lib/parsers/excel')]);
			const isZip = head[0] === 0x50 && head[1] === 0x4b;
			const info = isZip ? await readZipInfoFromBlob(blob) : null;
			const unpacked = info ? sheetBytes(info) : undefined;
			assertFits('excel', blob.size, opts.budget, { unpacked });
			const bytes = await readAll(blob);
			if (opts.sheet === undefined && excel.sheetNames(bytes).length > 1) {
				const sheets = excel.inspectWorkbook(bytes);
				if (sheets.filter((s) => s.rows > 0).length > 1) return { kind: 'choose-sheet', sheets };
			}
			// SheetJS parses in one synchronous step with no callbacks: report an estimate instead of a fraction.
			const xmlBytes = unpacked ?? blob.size * 6;
			parsing(null, Math.max(500, xmlBytes / EXCEL_XML_BYTES_PER_MS));
			raw = excel.parseExcelBytes(bytes, { fileName: opts.fileName, sheet: opts.sheet, hasHeader: opts.hasHeader });
			break;
		}
		case 'parquet': {
			const pq = await import('@/lib/parsers/parquet');
			const file = pq.blobAsyncBuffer(blob);
			const info = await pq.parquetInfo(file);
			assertFits('parquet', blob.size, opts.budget, { cells: info.rows * info.columns.length });
			raw = await pq.parseParquet(file, { fileName: opts.fileName, bytes: blob.size, onProgress: parsing });
			break;
		}
	}

	progress({ stage: 'profiling', fraction: 0 });
	const hints: ProfileHints = { decimal: raw.source.delimiter === ';' ? ',' : '.', dateOrder: 'dmy', ...opts.hints };
	const table = buildTable(raw, hints, (f) => progress({ stage: 'profiling', fraction: f }));
	progress({ stage: 'profiling', fraction: 1 });
	return { kind: 'table', table };
}
