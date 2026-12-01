/** Number formatting for axes and tooltips. */

const PREFIX_UNITS = new Set(['$', '€', '£', '¥', '₹', '₦', '₵', 'GH₵', 'GH¢', 'US$', 'R$', 'C$', 'A$', 'NZ$', 'HK$', 'S$', '₩', '₽', '₺', '₪', '฿', '₱', 'R']);

function withUnit(s: string, unit?: string): string {
	if (!unit) return s;
	if (unit === '%') return `${s}%`;
	if (PREFIX_UNITS.has(unit)) return s.startsWith('-') ? `-${unit}${s.slice(1)}` : `${unit}${s}`;
	return `${s} ${unit}`;
}

export function formatFull(v: number | null | undefined, unit?: string): string {
	if (v === null || v === undefined || Number.isNaN(v)) return '–';
	const abs = Math.abs(v);
	const digits = abs >= 1000 ? 0 : abs >= 1 ? 2 : 4;
	const s = v.toLocaleString('en-US', { maximumFractionDigits: digits });
	return withUnit(s, unit);
}

export function formatCompact(v: number, unit?: string): string {
	const abs = Math.abs(v);
	let s: string;
	if (abs >= 1e12) s = `${trim(v / 1e12)}T`;
	else if (abs >= 1e9) s = `${trim(v / 1e9)}B`;
	else if (abs >= 1e6) s = `${trim(v / 1e6)}M`;
	else if (abs >= 1e4) s = `${trim(v / 1e3)}K`;
	else s = v.toLocaleString('en-US', { maximumFractionDigits: abs >= 1 ? 2 : 4 });
	return withUnit(s, unit);
}

function trim(x: number): string {
	return Number(x.toFixed(1)).toString();
}
