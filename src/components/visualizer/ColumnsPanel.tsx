'use client';

import { COLUMN_TYPE_LABELS, COLUMN_TYPES, type Column, type ColumnSettings, type ColumnType, type Table } from '@/lib/table/types';

interface Props {
	table: Table;
	onChange: (key: string, patch: Partial<ColumnSettings> | 'reset') => void;
}

function fitPct(c: Column): number | null {
	const nonMissing = c.profile.rows - c.profile.missing;
	if (nonMissing === 0) return null;
	if (!['number', 'date', 'boolean'].includes(c.settings.type)) return null;
	return Math.round(((nonMissing - c.invalid) / nonMissing) * 100);
}

const TYPE_HELP: Record<ColumnType, string> = {
	number: 'Quantities you can add up or average',
	date: 'Dates and times',
	category: 'Labels that group rows (region, product…)',
	text: 'Free text; not used in charts',
	boolean: 'Yes/no values',
	id: 'Identifiers and codes; not used as quantities',
};

export function ColumnsPanel({ table, onChange }: Props) {
	return (
		<div className="vx-columns" data-testid="columns-panel">
			<p className="vx-help mb-3">
				We guessed each column&apos;s type from its values. If a guess is wrong, change it here. Charts update straight away.
			</p>
			<div className="table-responsive">
				<table className="table table-sm align-middle vx-columns-table">
					<thead>
						<tr>
							<th scope="col">Column</th>
							<th scope="col">Type</th>
							<th scope="col">Why</th>
							<th scope="col" className="text-end">
								Missing
							</th>
							<th scope="col" className="text-end">
								Distinct
							</th>
							<th scope="col">Examples</th>
						</tr>
					</thead>
					<tbody>
						{table.columns.map((c) => {
							const fit = fitPct(c);
							const p = c.profile;
							return (
								<tr key={c.key} className={c.invalid > 0 ? 'has-problems' : undefined}>
									<th scope="row">
										<div className="vx-col-name">{c.name}</div>
										{c.originalName.trim() !== c.name && table.source.hasHeader && (
											<div className="vx-help">was “{c.originalName || '(empty)'}”</div>
										)}
									</th>
									<td className="vx-type-cell">
										<label className="visually-hidden" htmlFor={`type-${c.key}`}>
											Type of {c.name}
										</label>
										<select
											id={`type-${c.key}`}
											className="form-select form-select-sm"
											value={c.settings.type}
											onChange={(e) => onChange(c.key, { type: e.target.value as ColumnType })}
										>
											{COLUMN_TYPES.map((t) => (
												<option key={t} value={t} title={TYPE_HELP[t]}>
													{COLUMN_TYPE_LABELS[t]}
													{t === p.inferredType ? ' (detected)' : ''}
												</option>
											))}
										</select>
										{c.settings.type === 'number' && (
											<>
												<label className="visually-hidden" htmlFor={`dec-${c.key}`}>
													Number format of {c.name}
												</label>
												<select
													id={`dec-${c.key}`}
													className="form-select form-select-sm mt-1"
													value={c.settings.decimal}
													onChange={(e) => onChange(c.key, { decimal: e.target.value as ColumnSettings['decimal'] })}
												>
													<option value=".">1,234.5 (dot decimal)</option>
													<option value=",">1.234,5 (comma decimal)</option>
												</select>
											</>
										)}
										{c.settings.type === 'date' && !c.settings.epoch && !p.yearLike && (
											<>
												<label className="visually-hidden" htmlFor={`order-${c.key}`}>
													Date order of {c.name}
												</label>
												<select
													id={`order-${c.key}`}
													className="form-select form-select-sm mt-1"
													value={c.settings.dateOrder}
													onChange={(e) => onChange(c.key, { dateOrder: e.target.value as ColumnSettings['dateOrder'] })}
												>
													<option value="dmy">Day first (31/12/2024)</option>
													<option value="mdy">Month first (12/31/2024)</option>
												</select>
											</>
										)}
										{c.overridden && (
											<button type="button" className="btn btn-link btn-sm p-0 mt-1" onClick={() => onChange(c.key, 'reset')}>
												Undo change
											</button>
										)}
									</td>
									<td className="vx-why">
										<div>{c.overridden ? 'Changed by you.' : p.reason}</div>
										{fit !== null && fit < 100 && (
											<div className="vx-problem">
												{c.invalid.toLocaleString('en-US')} value{c.invalid === 1 ? '' : 's'} could not be read
												{c.invalidSamples.length > 0 && <> (e.g. {c.invalidSamples.slice(0, 3).map((s) => `“${s}”`).join(', ')})</>} and will be
												left out.
											</div>
										)}
										{!c.overridden && c.settings.type === 'date' && p.dateOrder.ambiguous && /\d[/.-]\d/.test(p.samples.join(' ')) && (
											<div className="vx-help">Dates like 03/04 could be either order; check the setting.</div>
										)}
										{!c.overridden && c.settings.type === 'number' && p.numberStyle.ambiguous && /\d[,.]\d{3}(\D|$)/.test(p.samples.join(' ')) && (
											<div className="vx-help">Values like 1,234 could use either separator; check the format.</div>
										)}
										{p.notes.map((n, i) => (
											<div className="vx-help" key={i}>
												{n}
											</div>
										))}
									</td>
									<td className="text-end">
										{p.missing ? p.missing.toLocaleString('en-US') : '–'}
									</td>
									<td className="text-end">
										{p.distinct.toLocaleString('en-US')}
										{p.distinctCapped ? '+' : ''}
									</td>
									<td className="vx-samples">{p.samples.slice(0, 3).join(', ')}</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
		</div>
	);
}
