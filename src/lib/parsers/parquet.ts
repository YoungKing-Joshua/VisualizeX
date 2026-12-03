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

/** One column being assembled: numeric until a non-number appears, then text. */
class ColumnAcc {
	private nums: Float64Array | null;
	private text: RawColumnBuilder | null = null;
	private filled = 0;
	bigIntText = false;

	constructor(private readonly rows: number) {
		this.nums = new Float64Array(rows).fill(NaN);
	}

	private toText() {
		const b = new RawColumnBuilder();
		const nums = this.nums!;
		for (let i = 0; i < this.filled; i++) b.push(Number.isNaN(nums[i]) ? '' : String(nums[i]));
		this.text = b;
		this.nums = null;
	}

	put(rowStart: number, data: ArrayLike<unknown>) {
		if (rowStart !== this.filled) throw new Error(`column chunks out of order (${rowStart} after ${this.filled})`);
		for (let i = 0; i < data.length; i++) {
			const v = data[i];
			if (this.nums) {
				if (v === null || v === undefined) {
					this.nums[this.filled++] = NaN;
					continue;
				}
				if (typeof v === 'number') {
					this.nums[this.filled++] = v;
					continue;
				}
				if (typeof v === 'bigint') {
					const n = Number(v);
					if (Number.isSafeInteger(n)) {
						this.nums[this.filled++] = n;
						continue;
					}
					// Too large to hold exactly as a number (e.g. 64-bit IDs): keep the exact digits as text.
					this.bigIntText = true;
				}
				this.toText();
			}
			const s =
				v === null || v === undefined
					? ''
					: typeof v === 'string'
						? v
						: v instanceof Date
							? isoOf(v)
							: typeof v === 'boolean'
								? v
									? 'true'
									: 'false'
								: typeof v === 'number' || typeof v === 'bigint'
									? String(v)
									: v instanceof Uint8Array
										? `(${v.length} bytes)`
										: jsonSafe(v);
			this.text!.push(s);
			this.filled++;
		}
	}

	build(): RawColumn {
		if (this.nums) return new NumberRaw(this.filled === this.rows ? this.nums : this.nums.slice(0, this.filled));
		return this.text!.build();
	}
}

export async function parseParquet(file: AsyncBuffer, opts: ParquetOptions): Promise<RawTable> {
	const info = await parquetInfo(file);
	if (info.rows === 0 || info.columns.length === 0) {
		throw new TableLoadError('This Parquet file has no rows', 'The file contains a schema but no data.', 'Check that the export included its data.', 'no-rows');
	}
	const { parquetRead } = await import('hyparquet');
	const { compressors } = await import('hyparquet-compressors');
	const accs = new Map(info.columns.map((c) => [c, new ColumnAcc(info.rows)]));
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
		columns: info.columns.map((c) => accs.get(c)!.build()),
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
