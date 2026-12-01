'use client';

import { useMemo } from 'react';
import { EChart } from '@/components/charts/EChart';
import { buildOption } from '@/lib/charts/option';
import { prepareChart } from '@/lib/charts/prepare';
import { CHARTS } from '@/lib/charts/spec';
import type { Suggestion } from '@/lib/charts/suggest';
import type { Table } from '@/lib/table/types';
import { KIND_ICONS } from './icons';

/** Strip an option down to a thumbnail: no interaction, axis names, legends or animation. */
function thumbnail(option: Record<string, unknown>): Record<string, unknown> {
	const strip = (axis: unknown) => (axis && typeof axis === 'object' ? { ...(axis as object), name: '', axisLabel: { show: false } } : axis);
	const series = (option.series as Record<string, unknown>[]).map((s) => ({ ...s, label: { show: false }, labelLine: { show: false }, silent: true }));
	return {
		...option,
		animation: false,
		toolbox: { show: false },
		tooltip: { show: false },
		legend: { show: false },
		dataZoom: undefined,
		grid: { left: 6, right: 6, top: 8, bottom: 6, containLabel: false },
		xAxis: strip(option.xAxis),
		yAxis: strip(option.yAxis),
		series,
	};
}

interface Props {
	suggestion: Suggestion;
	/** Sampled table for fast previews. */
	previewTable: Table;
	onPick: () => void;
	primary?: boolean;
}

export function SuggestionPreview({ suggestion, previewTable, onPick, primary }: Props) {
	const option = useMemo(() => {
		const r = prepareChart(previewTable, suggestion.spec);
		return r.ok ? thumbnail(buildOption(r.data)) : null;
	}, [previewTable, suggestion]);
	const Icon = KIND_ICONS[suggestion.spec.kind];
	return (
		<button
			type="button"
			onClick={onPick}
			data-testid="suggestion"
			className={`panel group flex flex-col overflow-hidden text-left transition-colors hover:border-teal-strong ${primary ? 'ring-2 ring-teal-strong/40' : ''}`}
		>
			<div className="h-32 w-full border-b border-line bg-white" aria-hidden="true">
				{option ? <EChart option={option} className="h-full w-full" /> : <div className="grid h-full place-items-center text-muted"><Icon className="size-8" /></div>}
			</div>
			<div className="flex flex-1 flex-col p-3">
				<span className="eyebrow flex items-center gap-1">
					<Icon className="size-4" />
					{CHARTS[suggestion.spec.kind].label}
					{primary && <span className="ml-auto rounded bg-teal-wash px-1.5 py-0.5 text-[0.65rem] text-brand-dark">Best match</span>}
				</span>
				<span className="mt-1 font-semibold text-ink group-hover:text-brand-dark">{suggestion.title}</span>
				<span className="mt-1 text-xs text-muted">{suggestion.why}</span>
			</div>
		</button>
	);
}
