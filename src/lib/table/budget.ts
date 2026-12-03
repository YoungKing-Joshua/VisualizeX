/**
 * How much memory this device can safely give one browser tab, and how much a
 * file is likely to need. Used to refuse files that would crash the tab, before
 * reading them. Estimates come from measurements recorded in docs/decisions.md.
 */

import { TableLoadError } from './errors';

export interface MemoryBudget {
	/** Bytes we allow a file load to use at its peak. */
	bytes: number;
	/** How the figure was arrived at, for messages and debugging. */
	basis: string;
	mobile: boolean;
}

const GB = 1024 ** 3;
const MB = 1024 ** 2;

/** Called on the page (it has navigator/performance details the worker may not). */
export function memoryBudget(): MemoryBudget {
	const nav = (typeof navigator !== 'undefined' ? navigator : {}) as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
	const mobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent ?? '');
	const heapLimit = (typeof performance !== 'undefined' ? (performance as Performance & { memory?: { jsHeapSizeLimit: number } }).memory?.jsHeapSizeLimit : undefined) ?? undefined;
	const device = nav.deviceMemory; // GB, rounded and capped at 8 by browsers that report it
	const candidates: [number, string][] = [];
	if (heapLimit) candidates.push([heapLimit * 0.7, `70% of this browser's ${(heapLimit / GB).toFixed(1)} GB script memory limit`]);
	if (device) candidates.push([device * GB * (mobile ? 0.25 : 0.35), `${mobile ? 25 : 35}% of this device's ~${device} GB of memory`]);
	if (!candidates.length) candidates.push(mobile ? [0.75 * GB, 'a conservative 0.75 GB for phones'] : [2 * GB, 'a conservative 2 GB for computers']);
	const [bytes, basis] = candidates.reduce((a, b) => (b[0] < a[0] ? b : a));
	return { bytes, basis, mobile };
}

export type LoadKind = 'csv' | 'excel' | 'json' | 'ndjson' | 'parquet';

/**
 * Estimated peak memory to load a file, from measured ratios (docs/decisions.md, Phase 4):
 * the compact table plus the format's working space while reading.
 * `unpacked` is the uncompressed size of a workbook's sheets; `cells` is rows x columns when known (Parquet).
 */
export function estimatePeakBytes(kind: LoadKind, fileBytes: number, extra: { unpacked?: number; cells?: number } = {}): number {
	switch (kind) {
		case 'csv':
			return fileBytes * PEAK_RATIO.csv + 40 * MB;
		case 'ndjson':
			return fileBytes * PEAK_RATIO.ndjson + 40 * MB;
		case 'json':
			return fileBytes * PEAK_RATIO.json + 40 * MB;
		case 'excel':
			return (extra.unpacked ?? fileBytes * 8) * PEAK_RATIO.excelUnpacked + fileBytes + 60 * MB;
		case 'parquet':
			return (extra.cells ?? fileBytes * 10) * PEAK_RATIO.parquetCell + fileBytes + 40 * MB;
	}
}

/**
 * Peak/size ratios measured with scripts/bench (peak process memory while loading,
 * minus the fixed overhead added in estimatePeakBytes), rounded up for safety.
 * See docs/decisions.md, "Phase 4 benchmarks".
 *   csv: 46 MB -> +202 MB, 16 MB -> +124 MB      => ~5x
 *   ndjson / streamed JSON array: 118 MB -> +234 MB => ~2.5x
 *   excel: 40 MB of sheet XML -> +363 MB         => ~8x unpacked
 *   parquet: 7M cells -> +301 MB                 => ~45 bytes per cell
 *   json (whole document): not measured at scale; JSON.parse object graphs are ~5-6x.
 */
export const PEAK_RATIO = {
	csv: 5,
	ndjson: 2.5,
	json: 6,
	excelUnpacked: 8,
	parquetCell: 45,
};

const SUGGESTION: Record<LoadKind, string> = {
	csv: 'Split the file, keep only the columns and rows you need, or open it on a computer with more memory.',
	ndjson: 'Keep only the fields and records you need, or convert it to CSV or Parquet, which are far more compact.',
	json: 'Save it as JSON Lines (one record per line), CSV or Parquet, which can be read in pieces, or keep only the records you need.',
	excel: 'Save the sheet you need as CSV (VisualizeX reads CSV in pieces, using much less memory), or remove unused sheets and columns.',
	parquet: 'Select fewer columns or rows when exporting, or open it on a computer with more memory.',
};

const fmt = (b: number) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : b >= MB ? `${Math.round(b / MB)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Throw a clear error before reading when a file would not fit. */
export function assertFits(kind: LoadKind, fileBytes: number, budget: MemoryBudget | undefined, extra?: { unpacked?: number; cells?: number }) {
	if (!budget) return;
	const need = estimatePeakBytes(kind, fileBytes, extra);
	if (need <= budget.bytes) return;
	throw new TableLoadError(
		'This file is too large for this device',
		`Opening this ${fmt(fileBytes)} file would need about ${fmt(need)} of memory, but this browser tab can safely use about ${fmt(budget.bytes)} here (${budget.basis}). It was not opened, so nothing crashed.`,
		SUGGESTION[kind],
		'too-large-for-device',
	);
}
