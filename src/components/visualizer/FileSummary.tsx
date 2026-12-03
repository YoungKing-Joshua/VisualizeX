'use client';

import { Popover } from 'radix-ui';
import type { TableMeta as Table } from '@/lib/table/types';
import { WarnIcon } from './icons';

const DELIMITERS: [string, string][] = [
	[',', 'Comma (,)'],
	[';', 'Semicolon (;)'],
	['\t', 'Tab'],
	['|', 'Pipe (|)'],
];

function bytes(n: number): string {
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
	return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

interface Props {
	table: Table;
	onReload: (opts: { delimiter?: string; hasHeader?: boolean }) => void;
	onNewFile: () => void;
	/** Workbooks with several sheets: go back to the sheet picker. */
	onChangeSheet?: () => void;
}

export function FileSummary({ table, onReload, onNewFile, onChangeSheet }: Props) {
	const s = table.source;
	const isText = s.format === 'csv';
	// JSON records take their column names from the keys, so there is nothing to set.
	const hasSettings = isText || s.format === 'excel' || (s.format === 'json' && s.jsonPath === '' && !s.hasHeader);
	const delimLabel = DELIMITERS.find(([d]) => d === s.delimiter)?.[1] ?? JSON.stringify(s.delimiter);
	const meta = [
		`${table.rowCount.toLocaleString('en-US')} rows`,
		`${table.columns.length} columns`,
		bytes(s.bytes),
		s.formatLabel ?? s.format.toUpperCase(),
		isText ? s.encoding : null,
		isText ? delimLabel : null,
		s.sheet ? `Sheet: ${s.sheet.name}` : null,
		s.jsonPath ? `Records at ${s.jsonPath}` : null,
	].filter(Boolean);
	return (
		<section className="panel px-4 py-3 sm:px-5" aria-label="File summary">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="min-w-0">
					<p className="truncate font-semibold text-brand-dark" data-testid="file-name" title={table.name}>
						{table.name}
					</p>
					<p className="tabular text-sm text-muted" data-testid="file-meta">
						{meta.join(' · ')}
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					{onChangeSheet && (
						<button type="button" className="btn-secondary min-h-9 px-3" onClick={onChangeSheet}>
							Change sheet
						</button>
					)}
					{hasSettings && (
					<Popover.Root>
						<Popover.Trigger className="btn-secondary min-h-9 px-3">File settings</Popover.Trigger>
						<Popover.Portal>
							<Popover.Content align="end" sideOffset={6} className="z-50 w-72 rounded-xl border border-line bg-white p-4 shadow-[var(--shadow-pop)] animate-fade-in">
								{isText && (
									<>
										<p className="mb-3 text-sm text-muted">If columns look wrong, the file may use a different separator.</p>
										<label className="field-label" htmlFor="delimiter">
											Values are separated by
										</label>
										<select id="delimiter" className="select" value={s.delimiter} onChange={(e) => onReload({ delimiter: e.target.value, hasHeader: s.hasHeader })}>
											{DELIMITERS.map(([d, label]) => (
												<option key={label} value={d}>
													{label}
												</option>
											))}
										</select>
									</>
								)}
								<label className={`${isText ? 'mt-4 ' : ''}flex items-start gap-2 text-sm`}>
									<input
										type="checkbox"
										className="mt-0.5 size-4 accent-[#055160]"
										checked={s.hasHeader}
										onChange={(e) => onReload({ delimiter: isText ? s.delimiter : undefined, hasHeader: e.target.checked })}
									/>
									<span>First row contains column names</span>
								</label>
								<Popover.Arrow className="fill-white" />
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
					)}
					<button type="button" className="btn-secondary min-h-9 px-3" onClick={onNewFile}>
						New file
					</button>
				</div>
			</div>
			{table.warnings.length > 0 && (
				<details className="mt-3 rounded-lg border border-warn-line bg-warn-wash px-3 py-2 text-sm" open={table.warnings.length <= 2}>
					<summary className="flex items-center gap-2 font-semibold text-warn">
						<WarnIcon />
						{table.warnings.length} thing{table.warnings.length === 1 ? '' : 's'} we fixed or noticed while reading the file
					</summary>
					<ul className="mt-2 list-disc space-y-1 pl-6 text-ink" data-testid="file-warnings">
						{table.warnings.map((w, i) => (
							<li key={i}>{w.message}</li>
						))}
					</ul>
				</details>
			)}
		</section>
	);
}
