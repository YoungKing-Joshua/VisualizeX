'use client';

import type { SheetInfo } from '@/lib/table/types';

interface Props {
	fileName: string;
	sheets: SheetInfo[];
	current?: string;
	onPick: (name: string) => void;
	onCancel?: () => void;
}

const fmt = (n: number) => n.toLocaleString('en-US');

/** Choose which sheet of a workbook to chart. Shows size and the first rows of each sheet. */
export function SheetPicker({ fileName, sheets, current, onPick, onCancel }: Props) {
	const withData = sheets.filter((s) => s.rows > 0);
	const biggest = withData.filter((s) => !s.hidden).sort((a, b) => b.rows * b.cols - a.rows * a.cols)[0];
	return (
		<div className="mx-auto grid w-full max-w-5xl gap-4" data-testid="sheet-picker">
			<div>
				<p className="eyebrow">Workbook</p>
				<h2 className="mt-1 truncate text-xl font-bold text-ink">{fileName}</h2>
				<p className="text-sm text-muted">
					This workbook has {sheets.length} sheets. Pick the one you want to chart; you can switch later.
				</p>
			</div>
			<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				{sheets.map((s) => {
					const empty = s.rows === 0;
					const isCurrent = s.name === current;
					return (
						<li key={s.index}>
							<button
								type="button"
								disabled={empty || isCurrent}
								onClick={() => onPick(s.name)}
								data-testid="sheet-option"
								className={`panel flex h-full w-full flex-col overflow-hidden text-left transition-colors enabled:hover:border-teal-strong disabled:cursor-not-allowed ${
									empty ? 'opacity-60' : ''
								} ${isCurrent ? 'ring-2 ring-teal-strong/50' : ''}`}
							>
								<div className="flex items-start justify-between gap-2 px-4 pt-3">
									<span className="min-w-0">
										<span className="block truncate font-semibold text-ink" title={s.name}>
											{s.name}
										</span>
										<span className="tabular block text-xs text-muted">
											{empty ? 'Empty' : `About ${fmt(s.rows)} rows × ${fmt(s.cols)} columns`}
										</span>
									</span>
									<span className="flex shrink-0 gap-1">
										{isCurrent && <span className="rounded bg-teal-wash px-1.5 py-0.5 text-[0.7rem] font-semibold text-brand-dark">Open now</span>}
										{!isCurrent && s === biggest && <span className="rounded bg-teal-wash px-1.5 py-0.5 text-[0.7rem] font-semibold text-brand-dark">Most data</span>}
										{s.hidden && <span className="rounded bg-canvas px-1.5 py-0.5 text-[0.7rem] font-semibold text-muted">Hidden</span>}
									</span>
								</div>
								{s.preview.length > 0 && (
									<div className="mt-2 overflow-hidden border-t border-line bg-canvas/60 px-4 py-2" aria-hidden="true">
										<table className="tabular w-full table-fixed text-[0.7rem] text-muted">
											<tbody>
												{s.preview.map((row, ri) => (
													<tr key={ri} className={ri === 0 ? 'font-semibold text-ink' : ''}>
														{row.slice(0, 5).map((c, ci) => (
															<td key={ci} className="truncate pr-2">
																{c}
															</td>
														))}
													</tr>
												))}
											</tbody>
										</table>
									</div>
								)}
							</button>
						</li>
					);
				})}
			</ul>
			{onCancel && (
				<div>
					<button type="button" className="btn-ghost" onClick={onCancel}>
						Back
					</button>
				</div>
			)}
		</div>
	);
}
