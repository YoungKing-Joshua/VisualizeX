'use client';

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { EChartsInstance } from './echartsRuntime';

export interface EChartHandle {
	/** The live instance, or null until the charting code has loaded. */
	instance: () => EChartsInstance | null;
}

interface Props {
	option: Record<string, unknown> | null;
	className?: string;
	ariaLabel?: string;
	testId?: string;
	ref?: Ref<EChartHandle>;
	onRendered?: () => void;
}

/**
 * Renders an ECharts option. The ECharts library is loaded on first mount
 * (dynamic import), so pages without charts on screen never download it.
 */
export function EChart({ option, className, ariaLabel, testId, ref, onRendered }: Props) {
	const hostRef = useRef<HTMLDivElement>(null);
	const chartRef = useRef<EChartsInstance | null>(null);
	const [ready, setReady] = useState(false);
	const [renderedFor, setRenderedFor] = useState<object | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const onRenderedRef = useRef(onRendered);
	useEffect(() => {
		onRenderedRef.current = onRendered;
	});

	useImperativeHandle(ref, () => ({ instance: () => chartRef.current }), []);

	useEffect(() => {
		let disposed = false;
		let ro: ResizeObserver | null = null;
		import('./echartsRuntime')
			.then(({ echarts }) => {
				const host = hostRef.current;
				if (disposed || !host) return;
				const chart = echarts.init(host, undefined, { renderer: 'canvas' });
				chartRef.current = chart;
				ro = new ResizeObserver(() => chart.resize());
				ro.observe(host);
				setReady(true);
			})
			.catch((e: unknown) => {
				if (!disposed) setLoadError(e instanceof Error ? e.message : String(e));
			});
		return () => {
			disposed = true;
			ro?.disconnect();
			chartRef.current?.dispose();
			chartRef.current = null;
		};
	}, []);

	useEffect(() => {
		const chart = chartRef.current;
		if (!ready || !chart) return;
		if (!option) {
			chart.clear();
			return;
		}
		const onFinished = () => {
			setRenderedFor(option);
			onRenderedRef.current?.();
		};
		chart.on('finished', onFinished);
		chart.setOption(option, { notMerge: true });
		return () => {
			chart.off('finished', onFinished);
		};
	}, [ready, option]);

	const state = loadError ? 'error' : option && renderedFor === option ? 'rendered' : 'pending';

	return (
		<div className={`relative ${className ?? ''}`}>
			<div ref={hostRef} className="absolute inset-0" data-testid={testId} data-state={state} role={ariaLabel ? 'img' : undefined} aria-label={ariaLabel} />
			{state === 'pending' && option && (
				<div className="pointer-events-none absolute inset-0 animate-pulse rounded-lg bg-canvas motion-reduce:animate-none" aria-hidden="true" />
			)}
			{loadError && (
				<p className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted">
					The chart could not be loaded. Check your connection and reload the page.
				</p>
			)}
		</div>
	);
}
