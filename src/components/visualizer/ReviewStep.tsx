'use client';

import { Tabs } from 'radix-ui';
import { useMemo } from 'react';
import type { DisplayPrepared } from '@/lib/charts/display';
import type { ChartSpec } from '@/lib/charts/spec';
import type { Suggestion } from '@/lib/charts/suggest';
import type { ColumnSettings, TableMeta } from '@/lib/table/types';
import { ColumnCard, columnHasProblem } from './ColumnCard';
import { RowsPreview } from './RowsPreview';
import { SuggestionPreview } from './SuggestionPreview';

/** Previews use at most this many rows so they stay fast on large files. */
export const PREVIEW_ROW_LIMIT = 2000;

interface Props {
	table: TableMeta;
	suggestions: Suggestion[];
	/** Thumbnail data from the worker (null while it is being prepared). */
	thumbnails: DisplayPrepared[] | null;
	onColumnChange: (key: string, patch: Partial<ColumnSettings> | 'reset') => void;
	onPick: (spec: ChartSpec) => void;
	onContinue: () => void;
}

const tabCls =
	'border-b-2 border-transparent px-3 py-2 text-sm font-semibold text-muted data-[state=active]:border-teal-strong data-[state=active]:text-brand-dark hover:text-brand-dark';

export function ReviewStep({ table, suggestions, thumbnails, onColumnChange, onPick, onContinue }: Props) {
	const ordered = useMemo(() => {
		const withIdx = table.columns.map((c, i) => ({ c, i, p: columnHasProblem(c) ? 0 : 1 }));
		return withIdx.sort((a, b) => a.p - b.p || a.i - b.i).map((x) => x.c);
	}, [table]);
	const problems = ordered.filter(columnHasProblem).length;
	const sampled = table.rowCount > PREVIEW_ROW_LIMIT;

	return (
		<div className="grid gap-6">
			<section aria-labelledby="cols-h" className="grid gap-3">
				<div className="flex flex-wrap items-end justify-between gap-2">
					<div>
						<h2 id="cols-h" className="text-xl font-bold text-ink">
							Columns
						</h2>
						<p className="text-sm text-muted">
							{problems
								? `${problems} column${problems === 1 ? ' needs' : 's need'} a look; ${problems === 1 ? 'it is' : 'they are'} listed first. Change a type if our guess is wrong.`
								: 'Every column was read cleanly. Change a type if our guess is wrong.'}
						</p>
					</div>
				</div>
				<Tabs.Root defaultValue="columns">
					<Tabs.List aria-label="Columns or rows" className="mb-3 flex gap-1 border-b border-line">
						<Tabs.Trigger value="columns" className={tabCls}>
							Column types ({table.columns.length})
						</Tabs.Trigger>
						<Tabs.Trigger value="rows" className={tabCls}>
							Rows
						</Tabs.Trigger>
					</Tabs.List>
					<Tabs.Content value="columns" data-testid="columns-panel">
						<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
							{ordered.map((c) => (
								<ColumnCard key={c.key} column={c} onChange={(patch) => onColumnChange(c.key, patch)} />
							))}
						</div>
					</Tabs.Content>
					<Tabs.Content value="rows">
						<RowsPreview table={table} />
					</Tabs.Content>
				</Tabs.Root>
			</section>

			<section aria-labelledby="sugg-h" className="grid gap-3">
				<div>
					<h2 id="sugg-h" className="text-xl font-bold text-ink">
						Pick a starting chart
					</h2>
					<p className="text-sm text-muted">
						You can change everything on the next screen.
						{sampled && ` Previews use ${PREVIEW_ROW_LIMIT.toLocaleString('en-US')} sampled rows; the full chart uses all ${table.rowCount.toLocaleString('en-US')}.`}
					</p>
				</div>
				{suggestions.length === 0 ? (
					<div className="panel border-warn-line bg-warn-wash p-4 text-sm" data-testid="no-suggestions">
						<strong>We couldn&apos;t find anything to chart automatically.</strong> This file only has text or ID columns. If a column actually holds numbers,
						dates or categories, change its type above.
					</div>
				) : (
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{suggestions.map((s, i) => (
							<SuggestionPreview key={i} suggestion={s} result={thumbnails?.[i]} onPick={() => onPick(s.spec)} primary={i === 0} />
						))}
					</div>
				)}
				<div className="sticky bottom-3 z-10 flex justify-end">
					<button type="button" className="btn-primary min-h-12 px-6 text-base shadow-[var(--shadow-pop)]" onClick={onContinue} data-testid="continue-to-chart">
						{suggestions.length ? 'Continue with best match →' : 'Build a chart yourself →'}
					</button>
				</div>
			</section>
		</div>
	);
}
