import type { ChartKind } from '@/lib/charts/spec';
import type { ColumnType } from '@/lib/table/types';

type P = { className?: string };
const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };

export const KIND_ICONS: Record<ChartKind, (p: P) => React.JSX.Element> = {
	bar: (p) => (
		<svg viewBox="0 0 24 24" width="22" height="22" {...base} {...p}>
			<path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" />
		</svg>
	),
	line: (p) => (
		<svg viewBox="0 0 24 24" width="22" height="22" {...base} {...p}>
			<path d="M4 20h16M4 15l5-5 4 3 7-7" />
		</svg>
	),
	scatter: (p) => (
		<svg viewBox="0 0 24 24" width="22" height="22" {...base} {...p}>
			<path d="M4 20h16M4 4v16" />
			<circle cx="9" cy="14" r="1.4" />
			<circle cx="13" cy="10" r="1.4" />
			<circle cx="17" cy="7" r="1.4" />
			<circle cx="15" cy="13" r="1.4" />
		</svg>
	),
	pie: (p) => (
		<svg viewBox="0 0 24 24" width="22" height="22" {...base} {...p}>
			<path d="M12 3a9 9 0 1 0 9 9h-9z" />
			<path d="M15 3.5A9 9 0 0 1 20.5 9H15z" />
		</svg>
	),
	histogram: (p) => (
		<svg viewBox="0 0 24 24" width="22" height="22" {...base} {...p}>
			<path d="M4 20h16M5 20v-5h3v5M8 20V9h3v11M11 20V5h3v15M14 20v-8h3v8" />
		</svg>
	),
};

export const TYPE_BADGE: Record<ColumnType, { short: string; cls: string }> = {
	number: { short: '123', cls: 'bg-[#e6f4f6] text-[#075e68]' },
	date: { short: 'Date', cls: 'bg-[#eee9fb] text-[#4a33a8]' },
	category: { short: 'Abc', cls: 'bg-[#fdeee4] text-[#9a3f0b]' },
	text: { short: 'Txt', cls: 'bg-[#eef1f2] text-[#45535a]' },
	boolean: { short: 'Y/N', cls: 'bg-[#e7f5ea] text-[#0f6a2d]' },
	id: { short: 'ID', cls: 'bg-[#eef1f2] text-[#45535a]' },
};

export function UploadIcon(p: P) {
	return (
		<svg viewBox="0 0 24 24" width="40" height="40" {...base} strokeWidth={1.5} {...p}>
			<path d="M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
		</svg>
	);
}

export function WarnIcon(p: P) {
	return (
		<svg viewBox="0 0 24 24" width="18" height="18" {...base} {...p}>
			<path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
		</svg>
	);
}

export function ErrorIcon(p: P) {
	return (
		<svg viewBox="0 0 24 24" width="20" height="20" {...base} {...p}>
			<circle cx="12" cy="12" r="9" />
			<path d="M12 8v5M12 16h.01" />
		</svg>
	);
}

export function CheckIcon(p: P) {
	return (
		<svg viewBox="0 0 24 24" width="16" height="16" {...base} strokeWidth={2.4} {...p}>
			<path d="m5 12 5 5 9-10" />
		</svg>
	);
}

export function DownloadIcon(p: P) {
	return (
		<svg viewBox="0 0 24 24" width="18" height="18" {...base} {...p}>
			<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
		</svg>
	);
}

export function SlidersIcon(p: P) {
	return (
		<svg viewBox="0 0 24 24" width="18" height="18" {...base} {...p}>
			<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
			<circle cx="16" cy="6" r="2" />
			<circle cx="10" cy="12" r="2" />
			<circle cx="18" cy="18" r="2" />
		</svg>
	);
}
