/**
 * Minimal, read-only look at a zip's central directory (no decompression).
 * Used before handing a workbook to SheetJS, to refuse files that would expand
 * to an unreasonable size ("zip bombs") and to notice embedded macros.
 */

export interface ZipEntry {
	name: string;
	compressed: number;
	uncompressed: number;
}

export interface ZipInfo {
	entries: ZipEntry[];
	totalUncompressed: number;
	/** True if any size is stored in ZIP64 form (we don't read those; treat as large). */
	zip64: boolean;
}

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;

/** Returns null when the central directory can't be found (damaged or truncated zip). */
export function readZipInfo(bytes: Uint8Array): ZipInfo | null {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const len = bytes.length;
	if (len < 22) return null;
	// End-of-central-directory record: within the last 64 KiB + 22 bytes.
	let eocd = -1;
	for (let i = len - 22; i >= Math.max(0, len - 65557); i--) {
		if (view.getUint32(i, true) === EOCD_SIG) {
			eocd = i;
			break;
		}
	}
	if (eocd < 0) return null;
	const count = view.getUint16(eocd + 10, true);
	let off = view.getUint32(eocd + 16, true);
	let zip64 = count === 0xffff || off === 0xffffffff;
	const entries: ZipEntry[] = [];
	let total = 0;
	const decoder = new TextDecoder();
	for (let n = 0; n < count && !zip64; n++) {
		if (off + 46 > len || view.getUint32(off, true) !== CD_SIG) return null;
		const compressed = view.getUint32(off + 20, true);
		const uncompressed = view.getUint32(off + 24, true);
		const nameLen = view.getUint16(off + 28, true);
		const extraLen = view.getUint16(off + 30, true);
		const commentLen = view.getUint16(off + 32, true);
		if (off + 46 + nameLen > len) return null;
		const name = decoder.decode(bytes.subarray(off + 46, off + 46 + nameLen));
		if (compressed === 0xffffffff || uncompressed === 0xffffffff) zip64 = true;
		entries.push({ name, compressed, uncompressed });
		total += uncompressed;
		off += 46 + nameLen + extraLen + commentLen;
	}
	return { entries, totalUncompressed: total, zip64 };
}

export function hasMacros(info: ZipInfo): boolean {
	return info.entries.some((e) => /vbaProject\.bin$/i.test(e.name) || /^xl\/macrosheets\//i.test(e.name));
}
