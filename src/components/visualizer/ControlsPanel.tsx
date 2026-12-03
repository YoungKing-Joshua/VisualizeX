'use client';

import { COLUMN_TYPE_LABELS, type TableMeta as Table } from '@/lib/table/types';
import { AGG_LABELS, CHARTS, columnFits, findColumn, TIME_UNIT_LABELS, type Aggregation, type ChartKind, type ChartSpec, type RoleDef, type TimeUnit } from '@/lib/charts/spec';
import { specForKind } from '@/lib/charts/suggest';
import { KIND_ICONS } from './icons';

interface Props {
	table: Table;
	spec: ChartSpec;
	onChange: (spec: ChartSpec) => void;
	title: string;
	autoTitle: string;
	onTitle: (t: string) => void;
	idPrefix: string;
}

const KINDS = Object.keys(CHARTS) as ChartKind[];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<fieldset className="border-t border-line pt-4 first:border-t-0 first:pt-0">
			<legend className="eyebrow mb-3 float-left w-full">{title}</legend>
			<div className="clear-both grid gap-4">{children}</div>
		</fieldset>
	);
}

export function ControlsPanel({ table, spec, onChange, title, autoTitle, onTitle, idPrefix }: Props) {
	const def = CHARTS[spec.kind];
	const xCol = findColumn(table, spec.x);
	const set = (patch: Partial<ChartSpec>) => onChange({ ...spec, ...patch });
	const id = (s: string) => `${idPrefix}-${s}`;
	const needs = (role: RoleDef) => role.accepts.map((t) => COLUMN_TYPE_LABELS[t].toLowerCase()).join(' or ');

	const showAgg = def.aggs.length > 1 && (spec.y.length > 0 || spec.kind === 'line');
	const showTime = xCol?.settings.type === 'date' && (spec.kind === 'bar' || (spec.kind === 'line' && spec.agg !== 'none'));
	const showSort = spec.kind === 'bar' && xCol && xCol.settings.type !== 'date';

	return (
		<div className="grid gap-5">
			<Section title="Chart type">
				<div role="radiogroup" aria-label="Chart type" className="grid grid-cols-5 gap-1.5">
					{KINDS.map((k) => {
						const Icon = KIND_ICONS[k];
						const active = spec.kind === k;
						return (
							<button
								key={k}
								type="button"
								role="radio"
								aria-checked={active}
								title={CHARTS[k].description}
								onClick={() => !active && onChange(specForKind(table, k, spec))}
								className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-xs font-semibold transition-colors ${
									active ? 'border-brand-dark bg-brand-dark text-white' : 'border-line-strong bg-white text-ink hover:border-teal-strong hover:bg-teal-wash'
								}`}
							>
								<Icon />
								{CHARTS[k].label}
							</button>
						);
					})}
				</div>
				<p className="field-help -mt-2">{def.description}</p>
			</Section>

			<Section title="Data">
				{def.roles.map((role) => {
					const options = table.columns.filter((c) => columnFits(c, role));
					const rid = id(`role-${role.key}`);
					if (role.key === 'color' && spec.y.length > 1) {
						return (
							<div key={role.key}>
								<span className="field-label">{role.label}</span>
								<p className="field-help">Available when one value column is selected.</p>
							</div>
						);
					}
					if (options.length === 0) {
						return (
							<div key={role.key}>
								<span className="field-label">{role.label}</span>
								<p className="field-help text-warn">
									No {needs(role)} columns in this file.{role.required ? ' Try another chart type, or change a column type in Review columns.' : ''}
								</p>
							</div>
						);
					}
					if (role.key === 'y' && role.multiple) {
						return (
							<fieldset key={role.key}>
								<legend className="field-label">{role.label}</legend>
								<div className="max-h-48 space-y-1 overflow-auto rounded-lg border border-line-strong p-2">
									{options.map((c) => (
										<label key={c.key} className="flex items-center gap-2 rounded px-1 py-1 text-sm hover:bg-teal-wash">
											<input
												type="checkbox"
												className="size-4 accent-[#055160]"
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
											<span className="truncate">{c.name}</span>
										</label>
									))}
								</div>
								<p className="field-help">{role.help}</p>
							</fieldset>
						);
					}
					const value = role.key === 'y' ? (spec.y[0] ?? '') : (spec[role.key] ?? '');
					const current = findColumn(table, value || null);
					return (
						<div key={role.key}>
							<label className="field-label" htmlFor={rid}>
								{role.label}
							</label>
							<select
								id={rid}
								className="select"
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
								{current && !options.includes(current) && (
									<option value={value} disabled>
										{current.name} (not suitable: now {COLUMN_TYPE_LABELS[current.settings.type].toLowerCase()})
									</option>
								)}
								{options.map((c) => (
									<option key={c.key} value={c.key}>
										{c.name}
									</option>
								))}
							</select>
							<p className="field-help">{role.help}</p>
						</div>
					);
				})}
			</Section>

			{(showAgg || showTime || showSort || spec.kind === 'histogram') && (
				<Section title="Summarise">
					{showAgg && (
						<div>
							<label className="field-label" htmlFor={id('agg')}>
								{spec.kind === 'line' ? 'Combine rows with the same x' : 'Summary'}
							</label>
							<select
								id={id('agg')}
								className="select"
								value={spec.agg}
								onChange={(e) => {
									const agg = e.target.value as Aggregation;
									set({ agg, timeUnit: spec.kind === 'line' && agg === 'none' ? 'none' : spec.kind === 'line' && spec.timeUnit === 'none' ? 'auto' : spec.timeUnit });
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
						<div>
							<label className="field-label" htmlFor={id('time')}>
								Group dates by
							</label>
							<select id={id('time')} className="select" value={spec.timeUnit} onChange={(e) => set({ timeUnit: e.target.value as TimeUnit })}>
								{(Object.keys(TIME_UNIT_LABELS) as TimeUnit[]).map((u) => (
									<option key={u} value={u}>
										{TIME_UNIT_LABELS[u]}
									</option>
								))}
							</select>
						</div>
					)}
					{showSort && (
						<div>
							<label className="field-label" htmlFor={id('sort')}>
								Order bars by
							</label>
							<select id={id('sort')} className="select" value={spec.sort} onChange={(e) => set({ sort: e.target.value as ChartSpec['sort'] })}>
								<option value="value">Largest first</option>
								<option value="label">Name (A–Z)</option>
							</select>
						</div>
					)}
					{spec.kind === 'histogram' && (
						<div>
							<label className="field-label" htmlFor={id('bins')}>
								Number of bins
							</label>
							<input
								id={id('bins')}
								type="number"
								inputMode="numeric"
								min={2}
								max={200}
								className="input"
								placeholder="Automatic"
								value={spec.bins ?? ''}
								onChange={(e) => {
									const v = e.target.value === '' ? null : Math.max(2, Math.min(200, Number(e.target.value)));
									set({ bins: v && Number.isFinite(v) ? v : null });
								}}
							/>
							<p className="field-help">Leave empty to choose automatically. Edges are rounded to tidy numbers.</p>
						</div>
					)}
				</Section>
			)}

			<Section title="Labels">
				<div>
					<label className="field-label" htmlFor={id('title')}>
						Chart title
					</label>
					<input id={id('title')} type="text" className="input" value={title} placeholder={autoTitle} onChange={(e) => onTitle(e.target.value)} />
					<p className="field-help">Used on screen and in downloads. Leave empty for the automatic title.</p>
				</div>
			</Section>
		</div>
	);
}
