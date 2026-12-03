'use client';

import { Dialog, Tabs } from 'radix-ui';
import { useMemo, useState } from 'react';
import { EChart } from '@/components/charts/EChart';
import { buildOption } from '@/lib/charts/option';
import type { DisplayPrepared } from '@/lib/charts/display';
import type { ChartSpec } from '@/lib/charts/spec';
import type { LoadErrorInfo } from '@/lib/table/errors';
import type { TableMeta as Table } from '@/lib/table/types';
import { ControlsPanel } from './ControlsPanel';
import { ExportMenu } from './ExportMenu';
import { ErrorIcon, SlidersIcon, WarnIcon } from './icons';
import { chartDataTable, chartSummary, toCsv } from './lib/chartData';

interface Props {
	table: Table;
	spec: ChartSpec;
	/** Chart data from the worker; null until the first chart is ready. */
	prepared: DisplayPrepared | null;
	/** A newer chart is being prepared (the previous one stays on screen meanwhile). */
	updating: boolean;
	/** The worker could not prepare the chart (e.g. it stopped). */
	error: LoadErrorInfo | null;
	autoTitle: string;
	customTitle: string;
	onTitle: (t: string) => void;
	onSpec: (spec: ChartSpec) => void;
	onReviewColumns: () => void;
}

const tabCls =
	'border-b-2 border-transparent px-3 py-2 text-sm font-semibold text-muted data-[state=active]:border-teal-strong data-[state=active]:text-brand-dark hover:text-brand-dark';
const TABLE_ROW_LIMIT = 500;

export function ChartStep({ table, spec, prepared, updating, error, autoTitle, customTitle, onTitle, onSpec, onReviewColumns }: Props) {
	const [sheetOpen, setSheetOpen] = useState(false);
	const title = customTitle.trim() || autoTitle;

	const option = useMemo(() => (prepared?.ok ? buildOption(prepared.data) : null), [prepared]);
	const screenOption = useMemo(() => (option ? { ...option, toolbox: { show: false } } : null), [option]);
	const dataTable = useMemo(() => (prepared?.ok ? chartDataTable(prepared.data) : null), [prepared]);
	const csv = useMemo(() => (dataTable ? toCsv(dataTable) : null), [dataTable]);
	const display = prepared?.ok ? prepared.display : null;
	const reduced = display && (display.kind === 'sampled' || display.kind === 'simplified');
	const summary = !prepared
		? `${title}: preparing the chart.`
		: prepared.ok
			? `${chartSummary(title, prepared.data)}${display && display.kind !== 'all' ? ` ${display.message}` : ''}`
			: `${title}: this chart can't be drawn yet.`;

	const controls = (prefix: string) => (
		<ControlsPanel table={table} spec={spec} onChange={onSpec} title={customTitle} autoTitle={autoTitle} onTitle={onTitle} idPrefix={prefix} />
	);

	return (
		<div className="grid items-start gap-4 lg:grid-cols-[minmax(280px,340px)_1fr]">
			{/* Desktop controls */}
			<aside className="panel hidden p-5 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-6rem)] lg:overflow-auto" aria-label="Chart settings">
				{controls('d')}
			</aside>

			<section className="panel min-w-0 p-4 sm:p-5" aria-labelledby="chart-title">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<h2 id="chart-title" className="min-w-0 flex-1 text-lg font-bold text-ink sm:text-xl">
						{title}
					</h2>
					<div className="flex gap-2">
						<Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
							<Dialog.Trigger className="btn-secondary lg:hidden" data-testid="open-controls">
								<SlidersIcon />
								Adjust
							</Dialog.Trigger>
							<Dialog.Portal>
								<Dialog.Overlay className="fixed inset-0 z-50 bg-black/30 animate-fade-in" />
								<Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85vh] flex-col rounded-t-2xl bg-white shadow-[var(--shadow-pop)] animate-sheet-in">
									<div className="flex items-center justify-between border-b border-line px-5 py-3">
										<Dialog.Title className="text-base font-bold">Adjust chart</Dialog.Title>
										<Dialog.Close className="btn-primary min-h-9 px-4">Done</Dialog.Close>
									</div>
									<Dialog.Description className="sr-only">Change the chart type, columns and summary. The chart updates as you go.</Dialog.Description>
									<div className="overflow-auto p-5">{controls('m')}</div>
								</Dialog.Content>
							</Dialog.Portal>
						</Dialog.Root>
						<ExportMenu option={option} title={title} csv={csv} />
					</div>
				</div>

				{/* what the chart shows: a summary, a sample, or a simplified line (said plainly) */}
				{display && display.kind !== 'all' && (
					<p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-ink" data-testid="chart-display" data-kind={display.kind}>
						<span
							className={`rounded px-1.5 py-0.5 text-xs font-bold ${reduced ? 'bg-warn-wash text-warn ring-1 ring-warn-line' : 'bg-teal-wash text-brand-dark'}`}
						>
							{display.label}
						</span>
						<span className="text-muted">{display.message}</span>
					</p>
				)}
				{updating && prepared && (
					<p className="mt-1 text-xs text-muted" role="status" data-testid="chart-updating">
						Updating the chart…
					</p>
				)}

				{/* spoken summary of the current chart */}
				<p className="sr-only" aria-live="polite" data-testid="chart-summary">
					{summary}
				</p>

				{error && (
					<div className="mt-4 rounded-xl border border-danger-line bg-danger-wash p-5" role="alert" data-testid="chart-worker-error">
						<h3 className="font-bold text-ink">{error.title}</h3>
						<p className="mt-1 text-sm text-ink">{error.message}</p>
						{error.hint && <p className="mt-1 text-sm text-ink">{error.hint}</p>}
					</div>
				)}

				{!prepared ? (
					<div className="mt-3 h-[360px] w-full animate-pulse rounded-lg bg-canvas motion-reduce:animate-none sm:h-[460px]" role="status" aria-label="Preparing the chart" data-testid="chart-pending" />
				) : null}

				{prepared && prepared.warnings.length > 0 && (
					<ul className="mt-3 space-y-2 text-sm" data-testid="chart-warnings">
						{prepared.warnings.map((w, i) => (
							<li key={i} className="flex gap-2 rounded-lg border border-warn-line bg-warn-wash px-3 py-2">
								<WarnIcon className="mt-0.5 shrink-0 text-warn" />
								<span>
									<strong className="font-semibold">{w.message}</strong> {w.fix}
								</span>
							</li>
						))}
					</ul>
				)}

				{!prepared ? null : !prepared.ok ? (
					<div className="mt-4 rounded-xl border border-danger-line bg-danger-wash p-5" role="alert" data-testid="chart-error">
						<div className="flex gap-3">
							<ErrorIcon className="mt-0.5 shrink-0 text-danger" />
							<div>
								<h3 className="font-bold text-ink">This chart can&apos;t be drawn yet</h3>
								<ul className="mt-2 space-y-3">
									{prepared.errors.map((e, i) => (
										<li key={i}>
											<p className="font-semibold text-ink">{e.message}</p>
											{e.fix && <p className="mt-0.5 text-sm text-ink">{e.fix}</p>}
										</li>
									))}
								</ul>
								<div className="mt-4 flex flex-wrap gap-2">
									<button type="button" className="btn-secondary" onClick={onReviewColumns}>
										Review columns
									</button>
									<button type="button" className="btn-secondary lg:hidden" onClick={() => setSheetOpen(true)}>
										Adjust chart
									</button>
								</div>
							</div>
						</div>
					</div>
				) : (
					<Tabs.Root defaultValue="chart" className="mt-2">
						<Tabs.List aria-label="Chart or data" className="flex gap-1 border-b border-line">
							<Tabs.Trigger value="chart" className={tabCls}>
								Chart
							</Tabs.Trigger>
							<Tabs.Trigger value="data" className={tabCls}>
								Data table
							</Tabs.Trigger>
						</Tabs.List>
						<Tabs.Content value="chart" forceMount className="data-[state=inactive]:hidden">
							<EChart option={screenOption} className="mt-3 h-[360px] w-full sm:h-[460px]" ariaLabel={`${summary} Exact values are in the Data table tab.`} testId="chart" />
						</Tabs.Content>
						<Tabs.Content value="data" data-testid="chart-data-table">
							{reduced && (
								<p className="mt-3 text-xs text-muted">
									This table (and the chart data CSV) lists the {display!.pointsShown.toLocaleString('en-US')} points drawn, not all{' '}
									{display!.pointsTotal.toLocaleString('en-US')}.
								</p>
							)}
							{dataTable && (
								<div className="mt-3 max-h-[460px] overflow-auto rounded-lg border border-line" tabIndex={0} aria-label="Chart data, scrollable">
									<table className="tabular w-full border-collapse text-sm">
										<caption className="sr-only">{title}</caption>
										<thead className="sticky top-0 bg-canvas">
											<tr>
												{dataTable.headers.map((h, i) => (
													<th key={i} scope="col" className={`px-3 py-2 font-semibold text-ink ${dataTable.numeric[i] ? 'text-right' : 'text-left'}`}>
														{h}
													</th>
												))}
											</tr>
										</thead>
										<tbody>
											{dataTable.rows.slice(0, TABLE_ROW_LIMIT).map((r, ri) => (
												<tr key={ri} className="border-t border-line">
													{r.map((cell, ci) =>
														ci === 0 ? (
															<th key={ci} scope="row" className={`px-3 py-1.5 font-normal ${dataTable.numeric[ci] ? 'text-right' : 'text-left'}`}>
																{cell}
															</th>
														) : (
															<td key={ci} className={`px-3 py-1.5 ${dataTable.numeric[ci] ? 'text-right' : ''}`}>
																{cell}
															</td>
														),
													)}
												</tr>
											))}
										</tbody>
									</table>
									{dataTable.rows.length > TABLE_ROW_LIMIT && (
										<p className="p-3 text-xs text-muted">
											Showing the first {TABLE_ROW_LIMIT} of {dataTable.rows.length.toLocaleString('en-US')} rows. Export the chart data as CSV to get all of them.
										</p>
									)}
								</div>
							)}
						</Tabs.Content>
					</Tabs.Root>
				)}

				{prepared?.ok && prepared.notes.length > 0 && (
					<ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-muted" data-testid="chart-notes">
						{prepared.notes.map((n, i) => (
							<li key={i}>{n}</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
}
