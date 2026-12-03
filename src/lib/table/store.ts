/**
 * Compact column storage (Phase 4).
 *
 * The original text of every cell is kept, so a user can re-type a column at any
 * time, but in a compact form instead of one JS string per cell (measured on
 * 1M rows x 7 columns: 218 MB as separate strings, about 80 MB like this):
 *
 * - DictRaw: few distinct values (categories, status flags, small integers):
 *   one Uint32 code per row + a dictionary of the distinct strings.
 * - Utf8Raw: mostly-unique values (timestamps, IDs, measurements): all text in
 *   one UTF-8 byte array + a Uint32 offset per row.
 * - NumberRaw: typed sources (Parquet, JSON numbers): the numbers themselves;
 *   text is produced on demand.
 *
 * Builders start in dictionary mode and switch to UTF-8 once a column proves to
 * be high-cardinality.
 */

export interface RawColumn {
	readonly length: number;
	get(i: number): string;
}

/** Parsed text values (category/text/id columns): null = missing. */
export interface StringValues {
	readonly length: number;
	get(i: number): string | null;
}

// ------------------------------------------------------------------ raw stores

export class ArrayRaw implements RawColumn {
	constructor(private readonly arr: string[]) {}
	get length() {
		return this.arr.length;
	}
	get(i: number) {
		return this.arr[i] ?? '';
	}
}

export class DictRaw implements RawColumn {
	constructor(
		readonly codes: Uint32Array,
		readonly dict: string[],
	) {}
	get length() {
		return this.codes.length;
	}
	get(i: number) {
		return this.dict[this.codes[i]];
	}
}

const decoder = new TextDecoder();

export class Utf8Raw implements RawColumn {
	constructor(
		readonly bytes: Uint8Array,
		readonly offsets: Uint32Array,
		/** True when every byte is ASCII (then decoding can skip TextDecoder). */
		readonly ascii: boolean,
	) {}
	get length() {
		return this.offsets.length - 1;
	}
	get(i: number) {
		const s = this.offsets[i];
		const e = this.offsets[i + 1];
		if (e === s) return '';
		if (this.ascii && e - s < 256) return String.fromCharCode.apply(null, this.bytes.subarray(s, e) as unknown as number[]);
		return decoder.decode(this.bytes.subarray(s, e));
	}
}

export class NumberRaw implements RawColumn {
	constructor(readonly nums: Float64Array) {}
	get length() {
		return this.nums.length;
	}
	get(i: number) {
		const v = this.nums[i];
		return Number.isNaN(v) ? '' : String(v);
	}
}

// ------------------------------------------------------------------ builder

/** Above this many distinct values a column is stored as UTF-8 instead of a dictionary. */
const DICT_MAX = 65536;
/** After this many rows, a column with more than half its values distinct switches to UTF-8. */
const DICT_PROBE_ROWS = 4096;

const encoder = new TextEncoder();

export class RawColumnBuilder {
	private n = 0;
	// dictionary mode
	private dict: Map<string, number> | null = new Map();
	private dictList: string[] = [];
	private codes: Uint32Array = new Uint32Array(1024);
	// utf-8 mode
	private bytes: Uint8Array | null = null;
	private byteLen = 0;
	private offsets: Uint32Array | null = null;
	private ascii = true;

	get length() {
		return this.n;
	}

	push(s: string) {
		if (this.dict) {
			let code = this.dict.get(s);
			if (code === undefined) {
				code = this.dictList.length;
				this.dict.set(s, code);
				this.dictList.push(s);
			}
			if (this.n === this.codes.length) this.codes = grow32(this.codes);
			this.codes[this.n++] = code;
			if (this.dictList.length > DICT_MAX || (this.n === DICT_PROBE_ROWS && this.dictList.length > this.n / 2)) this.toUtf8();
			return;
		}
		this.pushUtf8(s);
	}

	/** Pad with empty strings up to `length` (used when a column appears mid-file). */
	padTo(length: number) {
		while (this.n < length) this.push('');
	}

	private pushUtf8(s: string) {
		if (this.n + 1 >= this.offsets!.length) this.offsets = grow32(this.offsets!);
		// worst case 3 bytes per UTF-16 unit
		const need = this.byteLen + s.length * 3;
		if (need > this.bytes!.length) {
			const next = new Uint8Array(Math.max(need, this.bytes!.length * 2));
			next.set(this.bytes!.subarray(0, this.byteLen));
			this.bytes = next;
		}
		const { written } = encoder.encodeInto(s, this.bytes!.subarray(this.byteLen));
		if (this.ascii && written !== s.length) this.ascii = false;
		this.byteLen += written;
		this.offsets![++this.n] = this.byteLen;
	}

	private toUtf8() {
		const values = this.dictList;
		const codes = this.codes;
		const count = this.n;
		this.dict = null;
		this.dictList = [];
		this.codes = new Uint32Array(0);
		this.n = 0;
		this.bytes = new Uint8Array(Math.max(1024, count * 16));
		this.offsets = new Uint32Array(Math.max(1024, count * 2));
		this.offsets[0] = 0;
		for (let i = 0; i < count; i++) this.pushUtf8(values[codes[i]]);
	}

	build(): RawColumn {
		if (this.dict) return new DictRaw(this.codes.slice(0, this.n), this.dictList);
		return new Utf8Raw(this.bytes!.slice(0, this.byteLen), this.offsets!.slice(0, this.n + 1), this.ascii);
	}
}

function grow32(a: Uint32Array): Uint32Array {
	const next = new Uint32Array(Math.max(1024, a.length * 2));
	next.set(a);
	return next;
}

// ------------------------------------------------------------------ helpers

export function rawFromArray(arr: string[]): RawColumn {
	const b = new RawColumnBuilder();
	for (const s of arr) b.push(s);
	return b.build();
}

/** Materialise a raw column as a plain array (tests, small previews). */
export function rawToArray(raw: RawColumn, limit = raw.length): string[] {
	const n = Math.min(limit, raw.length);
	const out = new Array<string>(n);
	for (let i = 0; i < n; i++) out[i] = raw.get(i);
	return out;
}

/** Rows at the given indexes, as a new compact column. */
export function rawPick(raw: RawColumn, idx: ArrayLike<number>): RawColumn {
	if (raw instanceof DictRaw) {
		const codes = new Uint32Array(idx.length);
		for (let i = 0; i < idx.length; i++) codes[i] = raw.codes[idx[i]];
		return new DictRaw(codes, raw.dict);
	}
	if (raw instanceof NumberRaw) return new NumberRaw(Float64Array.from(idx as ArrayLike<number>, (i) => raw.nums[i]));
	const b = new RawColumnBuilder();
	for (let i = 0; i < idx.length; i++) b.push(raw.get(idx[i]));
	return b.build();
}

/** Category values: dictionary codes (-1 = missing) into a list of labels. */
export class DictValues implements StringValues {
	constructor(
		readonly codes: Int32Array,
		readonly dict: string[],
	) {}
	get length() {
		return this.codes.length;
	}
	get(i: number) {
		const c = this.codes[i];
		return c < 0 ? null : this.dict[c];
	}
}

/** Text/ID values read straight from the raw column on demand (no extra memory). */
export class LazyValues implements StringValues {
	constructor(
		private readonly raw: RawColumn,
		private readonly missing: (s: string) => boolean,
	) {}
	get length() {
		return this.raw.length;
	}
	get(i: number) {
		const s = this.raw.get(i);
		return this.missing(s) ? null : s.trim();
	}
}

export function valuesToArray(v: Float64Array | StringValues): (string | number | null)[] {
	if (v instanceof Float64Array) return Array.from(v);
	return Array.from({ length: v.length }, (_, i) => v.get(i));
}
