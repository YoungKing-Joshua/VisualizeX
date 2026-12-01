'use client';

import { COLUMN_TYPE_LABELS, type Column, type Table } from '@/lib/table/types';
import {
	AGG_LABELS,
	CHARTS,
	columnFits,
	findColumn,
	TIME_UNIT_LABELS,
	type Aggregation,
	type ChartKind,
	type ChartSpec,
	type RoleDef,
	type TimeUnit,
} from '@/lib/charts/spec';
import { specForKind, type Suggestion } from '@/lib/charts/suggest';

interface Props {
	table: Table;
	spec: ChartSpec;
	suggestions: Suggestion[];
	onChange: (spec: ChartSpec) => void;
}

const KINDS = Object.keys(CHARTS) as ChartKind[];

function sameSpec(a: ChartSpec, b: ChartSpec): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

function needsText(role: RoleDef): string {
	return role.accepts.map((t) => COLUMN_TYPE_LABELS[t].toLowerCase()).join(' or ');
}

export function ChartControls({ table, spec, suggestions, onChange }: Props) {
	const def = CHARTS[spec.kind];
	const fitting = (role: RoleDef) => table.columns.filter((c) => columnFits(c, role));
	const xCol = findColumn(table, spec.x);
	const hasY = spec.y.length > 0;
	const set = (patch: Partial<ChartSpec>) => onChange({ ...spec, ...patch });

	const showAgg = def.aggs.length > 1 && (hasY || spec.kind === 'line');
	const showTime = xCol?.settings.type === 'date' && (spec.kind === 'bar' || (spec.kind === 'line' && spec.agg !== 'none'));
	const showSort = spec.kind === 'bar' && xCol && xCol.settings.type !== 'date';

	return (
		<div className="vx-controls">
			{suggestions.length > 0 && (
				<section className="vx-panel" aria-labelledby="sugg-h">
					<h2 id="sugg-h" className="vx-panel-title">
						Suggested charts
					</h2>
					<div className="vx-suggestions">
						{suggestions.map((s, i) => (
							<button
								key={i}
								type="button"
								className={`vx-suggestion${sameSpec(s.spec, spec) ? ' is-active' : ''}`}
								aria-pressed={sameSpec(s.spec, spec)}
								onClick={() => onChange(s.spec)}
							>
								<span className="vx-suggestion-kind">{CHARTS[s.spec.kind].label}</span>
								<span className="vx-suggestion-title">{s.title}</span>
								<span className="vx-suggestion-why">{s.why}</span>
							</button>
						))}
					</div>
				</section>
			)}

			<section className="vx-panel" aria-labelledby="build-h">
				<h2 id="build-h" className="vx-panel-title">
					Build your chart
				</h2>

				<fieldset className="mb-3">
					<legend className="vx-label">Chart type</legend>
					<div className="vx-kinds" role="radiogroup">
						{KINDS.map((k) => (
							<button
								key={k}
								type="button"
								role="radio"
								aria-checked={spec.kind === k}
								className={`vx-kind${spec.kind === k ? ' is-active' : ''}`}
								title={CHARTS[k].description}
								onClick={() => k !== spec.kind && onChange(specForKind(table, k, spec))}
							>
								{CHARTS[k].label}
							</button>
						))}
					</div>
					<p className="vx-help">{def.description}</p>
				</fieldset>

				{def.roles.map((role) => {
					const options = fitting(role);
					const id = `role-${role.key}`;
					if (role.key === 'color' && spec.y.length > 1) {
						return (
							<div className="mb-3" key={role.key}>
								<span className="vx-label">{role.label}</span>
								<p className="vx-help mb-0">Available when one value column is selected.</p>
							</div>
						);
					}
					if (options.length === 0) {
						return (
							<div className="mb-3" key={role.key}>
								<span className="vx-label">{role.label}</span>
								<p className="vx-help vx-help-warn mb-0">
									No {needsText(role)} columns in this file.
									{role.required ? ' Try another chart type, or change a column type below.' : ''}
								</p>
							</div>
						);
					}
					if (role.key === 'y' && role.multiple) {
						return (
							<fieldset className="mb-3" key={role.key}>
								<legend className="vx-label">{role.label}</legend>
								<div className="vx-checklist">
									{options.map((c) => (
										<div className="form-check" key={c.key}>
											<input
												className="form-check-input"
												type="checkbox"
												id={`${id}-${c.key}`}
												checked={spec.y.includes(c.key)}
												onChange={(e) => {
													const y = e.target.checked ? [...spec.y, c.key] : spec.y.filter((k) => k !== c.key);
													const patch: Partial<ChartSpec> = { y };
													if (y.length > 1) patch.color = null;
													if (y.length === 0 && spec.kind === 'bar') patch.agg = 'count';
													if (y.length > 0 && spec.agg === 'count' && spec.kind === 'bar') patch.agg = 'sum';
													set(patch);
												}}
											/>
											<label className="form-check-label" htmlFor={`${id}-${c.key}`}>
												{c.name}
											</label>
										</div>
									))}
								</div>
								<p className="vx-help">{role.help}</p>
							</fieldset>
						);
					}
					const value = role.key === 'y' ? (spec.y[0] ?? '') : (spec[role.key] ?? '');
					return (
						<div className="mb-3" key={role.key}>
							<label className="vx-label" htmlFor={id}>
								{role.label}
							</label>
							<select
								id={id}
								className="form-select"
								value={value}
								onChange={(e) => {
									const v = e.target.value || null;
									if (role.key === 'y') {
										const patch: Partial<ChartSpec> = { y: v ? [v] : [] };
										if (spec.kind === 'pie') patch.agg = v ? 'sum' : 'count';
										set(patch);
									} else set({ [role.key]: v } as Partial<ChartSpec>);
								}}
							>
								{(!role.required || !value) && <option value="">{role.required ? 'Choose a column…' : '(none)'}</option>}
								{value && !options.some((c) => c.key === value) && findColumn(table, value) && (
									<option value={value} disabled>
										{findColumn(table, value)!.name} (not suitable: now {COLUMN_TYPE_LABELS[findColumn(table, value)!.settings.type].toLowerCase()})
									</option>
								)}
								{options.map((c: Column) => (
									<option key={c.key} value={c.key}>
										{c.name} ({COLUMN_TYPE_LABELS[c.settings.type].toLowerCase()})
									</option>
								))}
							</select>
							<p className="vx-help">{role.help}</p>
						</div>
					);
				})}

				{showAgg && (
					<div className="mb-3">
						<label className="vx-label" htmlFor="agg">
							{spec.kind === 'line' ? 'Combine rows with the same x' : 'Summary'}
						</label>
						<select
							id="agg"
							className="form-select"
							value={spec.agg}
							onChange={(e) => {
								const agg = e.target.value as Aggregation;
								set({ agg, timeUnit: spec.kind === 'line' && agg === 'none' ? 'none' : spec.timeUnit === 'none' && spec.kind === 'line' ? 'auto' : spec.timeUnit });
							}}
						>
							{def.aggs.map((a) => (
								<option key={a} value={a}>
									{AGG_LABELS[a]}
								</option>
							))}
						</select>
					</div>
				)}

				{showTime && (
					<div className="mb-3">
						<label className="vx-label" htmlFor="time-unit">
							Group dates by
						</label>
						<select id="time-unit" className="form-select" value={spec.timeUnit} onChange={(e) => set({ timeUnit: e.target.value as TimeUnit })}>
							{(Object.keys(TIME_UNIT_LABELS) as TimeUnit[]).map((u) => (
								<option key={u} value={u}>
									{TIME_UNIT_LABELS[u]}
								</option>
							))}
						</select>
					</div>
				)}

				{showSort && (
					<div className="mb-3">
						<label className="vx-label" htmlFor="sort">
							Order bars by
						</label>
						<select id="sort" className="form-select" value={spec.sort} onChange={(e) => set({ sort: e.target.value as ChartSpec['sort'] })}>
							<option value="value">Largest first</option>
							<option value="label">Name (A–Z)</option>
						</select>
					</div>
				)}

				{spec.kind === 'histogram' && (
					<div className="mb-3">
						<label className="vx-label" htmlFor="bins">
							Number of bins
						</label>
						<input
							id="bins"
							type="number"
							min={2}
							max={200}
							className="form-control"
							placeholder="Automatic"
							value={spec.bins ?? ''}
							onChange={(e) => {
								const v = e.target.value === '' ? null : Math.max(2, Math.min(200, Number(e.target.value)));
								set({ bins: v && Number.isFinite(v) ? v : null });
							}}
						/>
						<p className="vx-help">Leave empty to choose automatically. Bin edges are rounded to tidy numbers.</p>
					</div>
				)}
			</section>
		</div>
	);
}
