/**
 * Parquet -> RawTable, with hyparquet (pure JavaScript, no dependencies beyond its
 * optional decompressors; chosen over DuckDB-WASM on measurements, see
 * docs/decisions.md).
 *
 * The file is read through an AsyncBuffer, so only the parts needed are read from
 * disk: the footer first (row/column counts, for the size check), then column
 * chunks. Number columns go straight into numeric storage; timestamps become ISO
 * text so the profiler treats them exactly like dates in a CSV; nested values
 * (lists, structs) become JSON text.
 */

import type { AsyncBuffer } from 'hyparquet';
import { TableLoadError } from '@/lib/table/errors';
import { NumberRaw, RawColumnBuilder, type RawColumn } from '@/lib/table/store';
import type { RawTable, TableWarning } from '@/lib/table/types';

export interface ParquetOptions {
	fileName: string;
	bytes: number;
	onProgress?: (fraction: number) => void;
}

export function blobAsyncBuffer(blob: Blob): AsyncBuffer {
	return { byteLength: blob.size, slice: (start, end) => blob.slice(start, end).arrayBuffer() };
}

export function bytesAsyncBuffer(bytes: Uint8Array): AsyncBuffer {
	const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
	return { byteLength: ab.byteLength, slice: (s, e) => ab.slice(s, e) };
}

export interface ParquetInfo {
	rows: number;
	columns: string[];
}

function unreadable(e: unknown): TableLoadError {
	const msg = e instanceof Error ? e.message : String(e);
	return new TableLoadError(
		'This Parquet file could not be read',
		`The file looks like Parquet, but it could not be opened (${msg.slice(0, 120)}).`,
		'It may be damaged or cut off, or use a feature this reader does not support. Export it again, or save it as CSV.',
		'parquet-unreadable',
	);
}

/** Row and column counts from the footer, without reading the data. */
export async function parquetInfo(file: AsyncBuffer): Promise<ParquetInfo> {
	try {
		const { parquetMetadataAsync, parquetSchema } = await import('hyparquet');
		const meta = await parquetMetadataAsync(file);
		const schema = parquetSchema(meta);
		return { rows: Number(meta.num_rows), columns: schema.children.map((c) => c.element.name) };
	} catch (e) {
		throw unreadable(e);
	}
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function isoOf(d: Date): string {
	if (Number.isNaN(d.getTime())) return '';
	const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
	const h = d.getUTCHours();
	const m = d.getUTCMinutes();
	const s = d.getUTCSeconds();
	const ms = d.getUTCMilliseconds();
	if (!h && !m && !s && !ms) return date;
	return `${date}T${pad(h)}:${pad(m)}:${pad(s)}${ms ? `.${pad(ms, 3)}` : ''}Z`;
}

const jsonSafe = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x instanceof Date ? isoOf(x) : x));

/**
 * One column being assembled. Chunks may arrive in any order (hyparquet reads row
 * groups concurrently when the file is read asynchronously), so they are stored
 * by position and assembled in row order at the end. The column is numeric unless
 * a value that is not a number (or not exactly representable) appears.
 */
export class ColumnAcc {
	private chunks: { rowStart: number; data: ArrayLike<unknown> }[] = [];
	private received = 0;
	bigIntText = false;

	put(rowStart: number, data: ArrayLike<unknown>) {
		this.chunks.push({ rowStart, data });
		this.received += data.length;
	}

	/** Rows received so far (counted across chunks). */
	get count() {
		return this.received;
	}

	private numeric(): boolean {
		for (const { data } of this.chunks) {
			for (let i = 0; i < data.length; i++) {
				const v = data[i];
				if (v === null || v === undefined || typeof v === 'number') continue;
				if (typeof v === 'bigint') {
					if (Number.isSafeInteger(Number(v))) continue;
					this.bigIntText = true; // e.g. 64-bit IDs: keep the exact digits as text
				}
				return false;
			}
		}
		return true;
	}

	build(rows: number): RawColumn {
		const ordered = [...this.chunks].sort((a, b) => a.rowStart - b.rowStart);
		this.chunks = [];
		if (this.numericOf(ordered)) {
			const nums = new Float64Array(rows).fill(NaN);
			for (const { rowStart, data } of ordered) {
				for (let i = 0; i < data.length; i++) {
					const v = data[i];
					nums[rowStart + i] = v === null || v === undefined ? NaN : Number(v as number | bigint);
				}
			}
			return new NumberRaw(nums);
		}
		const b = new RawColumnBuilder();
		for (const { rowStart, data } of ordered) {
			b.padTo(rowStart);
			for (let i = 0; i < data.length; i++) b.push(cellText(data[i]));
		}
		b.padTo(rows);
		return b.build();
	}

	private numericOf(ordered: { rowStart: number; data: ArrayLike<unknown> }[]): boolean {
		this.chunks = ordered;
		const r = this.numeric();
		this.chunks = [];
		return r;
	}
}

function cellText(v: unknown): string {
	if (v === null || v === undefined) return '';
	if (typeof v === 'string') return v;
	if (v instanceof Date) return isoOf(v);
	if (typeof v === 'boolean') return v ? 'true' : 'false';
	if (typeof v === 'number' || typeof v === 'bigint') return String(v);
	if (v instanceof Uint8Array) return `(${v.length} bytes)`;
	return jsonSafe(v);
}

export async function parseParquet(file: AsyncBuffer, opts: ParquetOptions): Promise<RawTable> {
	const info = await parquetInfo(file);
	if (info.rows === 0 || info.columns.length === 0) {
		throw new TableLoadError('This Parquet file has no rows', 'The file contains a schema but no data.', 'Check that the export included its data.', 'no-rows');
	}
	const { parquetRead } = await import('hyparquet');
	const { compressors } = await import('hyparquet-compressors');
	const accs = new Map(info.columns.map((c) => [c, new ColumnAcc()]));
	const totalCells = info.rows * info.columns.length;
	let doneCells = 0;
	try {
		await parquetRead({
			file,
			compressors,
			onChunk: ({ columnName, columnData, rowStart }) => {
				accs.get(columnName)?.put(rowStart, columnData);
				doneCells += columnData.length;
				opts.onProgress?.(Math.min(0.99, doneCells / totalCells));
			},
		});
	} catch (e) {
		if (e instanceof RangeError) throw e;
		throw unreadable(e);
	}
	// Integrity: every column must have every row the footer promised.
	const short = info.columns.filter((c) => accs.get(c)!.count !== info.rows);
	if (short.length) {
		throw new TableLoadError(
			'This Parquet file could not be read completely',
			`The file says it has ${info.rows.toLocaleString('en-US')} rows, but only part of it could be read (${short
				.map((c) => `"${c}": ${accs.get(c)!.count.toLocaleString('en-US')}`)
				.join(', ')}).`,
			'The file may be damaged, or use a layout this reader does not support. Export it again, or save it as CSV.',
			'parquet-incomplete',
		);
	}
	const columns = info.columns.map((c) => accs.get(c)!.build(info.rows));
	const warnings: TableWarning[] = [];
	const big = info.columns.filter((c) => accs.get(c)!.bigIntText);
	if (big.length) {
		warnings.push({
			code: 'parquet-bigint',
			message: `${big.map((c) => `"${c}"`).join(', ')} hold${big.length === 1 ? 's' : ''} whole numbers longer than 15 digits; their exact digits are kept as text. If you chart them as numbers they are rounded.`,
		});
	}
	opts.onProgress?.(1);
	return {
		headers: info.columns,
		columns,
		warnings,
		source: {
			fileName: opts.fileName,
			format: 'parquet',
			formatLabel: 'Parquet',
			bytes: opts.bytes,
			encoding: '',
			delimiter: '',
			hasHeader: true,
			headerLine: 1,
			skippedLeadingLines: 0,
		},
	};
}
