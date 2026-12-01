'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { buildOption } from '@/lib/charts/option';
import type { Prepared } from '@/lib/charts/prepare';
import { echarts } from './echarts';

interface Props {
	title: string;
	prepared: Prepared;
	fileName: string;
}

export function ChartView({ title, prepared, fileName }: Props) {
	const hostRef = useRef<HTMLDivElement>(null);
	const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);
	/** The option object ECharts last finished drawing (drives data-state for tests and screen readers). */
	const [renderedFor, setRenderedFor] = useState<object | null>(null);
	const [runtimeError, setRuntimeError] = useState<{ for: object; message: string } | null>(null);

	const built = useMemo(() => {
		if (!prepared.ok) return null;
		try {
			const option = buildOption(prepared.data);
			const toolbox = option.toolbox as { feature: { saveAsImage: Record<string, unknown> } };
			const name = `${fileName.replace(/\.[^.]+$/, '')} - ${title}`.slice(0, 120);
			return {
				option: { ...option, toolbox: { ...toolbox, feature: { ...toolbox.feature, saveAsImage: { ...toolbox.feature.saveAsImage, name } } } },
			};
		} catch (e) {
			return { error: e instanceof Error ? e.message : String(e) };
		}
	}, [prepared, title, fileName]);

	// Create / dispose the chart instance with the host element.
	useEffect(() => {
		const host = hostRef.current;
		if (!host) return;
		const chart = echarts.init(host, undefined, { renderer: 'canvas' });
		chartRef.current = chart;
		const ro = new ResizeObserver(() => chart.resize());
		ro.observe(host);
		return () => {
			ro.disconnect();
			chart.dispose();
			chartRef.current = null;
		};
	}, []);

	useEffect(() => {
		const chart = chartRef.current;
		if (!chart) return;
		if (!built || 'error' in built) {
			chart.clear();
			return;
		}
		const onFinished = () => setRenderedFor(built);
		chart.on('finished', onFinished);
		try {
			chart.setOption(built.option, { notMerge: true });
		} catch (e) {
			chart.clear();
			const message = e instanceof Error ? e.message : String(e);
			queueMicrotask(() => setRuntimeError({ for: built, message }));
		}
		return () => {
			chart.off('finished', onFinished);
		};
	}, [built]);

	const renderError = built && 'error' in built ? built.error : runtimeError && runtimeError.for === built ? runtimeError.message : null;
	const renderState = renderError ? 'failed' : built && renderedFor === built ? 'rendered' : 'pending';
	const failed = !prepared.ok || renderState === 'failed';

	return (
		<section className="vx-panel vx-chart-panel" aria-labelledby="chart-title">
			<h2 id="chart-title" className="vx-chart-title">
				{title}
			</h2>

			{prepared.warnings.length > 0 && (
				<ul className="vx-issues vx-issues-warn" data-testid="chart-warnings">
					{prepared.warnings.map((w, i) => (
						<li key={i}>
							<strong>{w.message}</strong>
							{w.fix && <span> {w.fix}</span>}
						</li>
					))}
				</ul>
			)}

			{!prepared.ok && (
				<div className="vx-chart-error" role="alert" data-testid="chart-error">
					<h3 className="h5">This chart can&apos;t be drawn yet</h3>
					<ul>
						{prepared.errors.map((e, i) => (
							<li key={i}>
								<strong>{e.message}</strong>
								{e.fix && <div className="vx-fix">{e.fix}</div>}
							</li>
						))}
					</ul>
				</div>
			)}
			{renderState === 'failed' && (
				<div className="vx-chart-error" role="alert" data-testid="chart-error">
					<h3 className="h5">The chart failed to draw</h3>
					<p>
						This is a bug in VisualizeX, not a problem with your data ({renderError}). Try another chart type, and please let us know which file caused
						it.
					</p>
				</div>
			)}

			<div
				ref={hostRef}
				className={`vx-chart${failed ? ' is-hidden' : ''}`}
				data-testid="chart"
				data-state={failed ? 'error' : renderState}
				role="img"
				aria-label={failed ? undefined : `${title}. Hover or tap the chart for exact values; the data table is below.`}
			/>

			{prepared.ok && prepared.notes.length > 0 && (
				<ul className="vx-notes" data-testid="chart-notes">
					{prepared.notes.map((n, i) => (
						<li key={i}>{n}</li>
					))}
				</ul>
			)}
		</section>
	);
}
