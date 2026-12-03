'use client';

import { COLUMN_TYPE_LABELS, COLUMN_TYPES, type ColumnMeta as Column, type ColumnSettings, type ColumnType } from '@/lib/table/types';
import { TYPE_BADGE, WarnIcon } from './icons';

const TYPE_HELP: Record<ColumnType, string> = {
	number: 'Quantities you can add up or average',
	date: 'Dates and times',
	category: 'Labels that group rows',
	text: 'Free text, not charted',
	boolean: 'Yes / no values',
	id: 'Identifiers and codes, not quantities',
};

export function columnHasProblem(c: Column): boolean {
	const nonMissing = c.profile.rows - c.profile.missing;
	return c.invalid > 0 || nonMissing === 0 || c.profile.notes.length > 0 || ambiguity(c) !== null;
}

/** Dates written as dd/mm/yyyy or mm/dd/yyyy, where the order setting matters (not ISO yyyy-mm-dd). */
function hasNumericDayMonth(c: Column): boolean {
	return c.profile.samples.some((s) => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(s.trim()));
}

function ambiguity(c: Column): string | null {
	const p = c.profile;
	if (c.overridden) return null;
	if (c.settings.type === 'date' && !c.settings.epoch && !p.yearLike && p.dateOrder.ambiguous && hasNumericDayMonth(c))
		return 'Dates like 03/04 could be read either way. Check the order below.';
	if (c.settings.type === 'number' && p.numberStyle.ambiguous && /\d[,.]\d{3}(\D|$)/.test(p.samples.join(' ')))
		return 'Values like 1,234 could use either separator. Check the format below.';
	return null;
}

export function ColumnCard({ column: c, onChange }: { column: Column; onChange: (patch: Partial<ColumnSettings> | 'reset') => void }) {
	const p = c.profile;
	const nonMissing = p.rows - p.missing;
	const badge = TYPE_BADGE[c.settings.type];
	const amb = ambiguity(c);
	const problem = c.invalid > 0 || nonMissing === 0;
	const renamed = c.originalName.trim() !== c.name;

	return (
		<article className={`panel flex flex-col p-4 ${problem || amb ? 'border-warn-line' : ''}`} data-testid="column-card" aria-labelledby={`col-${c.key}-name`}>
			<div className="flex items-start gap-3">
				<span className={`mt-0.5 grid h-7 min-w-10 place-items-center rounded-md px-1.5 text-xs font-bold ${badge.cls}`} aria-hidden="true">
					{badge.short}
				</span>
				<div className="min-w-0 flex-1">
					<h3 id={`col-${c.key}-name`} className="truncate font-semibold text-ink" title={c.name}>
						{c.name}
					</h3>
					{renamed && <p className="text-xs text-muted">was “{c.originalName || '(empty)'}”</p>}
				</div>
			</div>

			<div className="mt-3">
				<label className="sr-only" htmlFor={`type-${c.key}`}>
					Type of {c.name}
				</label>
				<select id={`type-${c.key}`} className="select" value={c.settings.type} onChange={(e) => onChange({ type: e.target.value as ColumnType })}>
					{COLUMN_TYPES.map((t) => (
						<option key={t} value={t} title={TYPE_HELP[t]}>
							{COLUMN_TYPE_LABELS[t]}
							{t === p.inferredType ? ' (detected)' : ''}
						</option>
					))}
				</select>
				{c.settings.type === 'number' && (
					<>
						<label className="sr-only" htmlFor={`dec-${c.key}`}>
							Number format of {c.name}
						</label>
						<select id={`dec-${c.key}`} className="select mt-2" value={c.settings.decimal} onChange={(e) => onChange({ decimal: e.target.value as ColumnSettings['decimal'] })}>
							<option value=".">1,234.5 (dot decimal)</option>
							<option value=",">1.234,5 (comma decimal)</option>
						</select>
					</>
				)}
				{c.settings.type === 'date' && !c.settings.epoch && !p.yearLike && (hasNumericDayMonth(c) || c.settings.dateOrder !== p.dateOrder.order) && (
					<>
						<label className="sr-only" htmlFor={`order-${c.key}`}>
							Date order of {c.name}
						</label>
						<select id={`order-${c.key}`} className="select mt-2" value={c.settings.dateOrder} onChange={(e) => onChange({ dateOrder: e.target.value as ColumnSettings['dateOrder'] })}>
							<option value="dmy">Day first (31/12/2024)</option>
							<option value="mdy">Month first (12/31/2024)</option>
						</select>
					</>
				)}
			</div>

			<p className="mt-3 text-sm text-ink">{c.overridden ? 'Changed by you.' : p.reason}</p>

			{(problem || amb || p.notes.length > 0) && (
				<div className="mt-2 space-y-1 rounded-lg bg-warn-wash px-3 py-2 text-sm text-ink">
					{problem && nonMissing > 0 && (
						<p className="flex gap-2">
							<WarnIcon className="mt-0.5 shrink-0 text-warn" />
							<span>
								{c.invalid.toLocaleString('en-US')} value{c.invalid === 1 ? '' : 's'} could not be read
								{c.invalidSamples.length > 0 && <> (e.g. {c.invalidSamples.slice(0, 3).map((s) => `“${s}”`).join(', ')})</>} and will be left out of charts.
							</span>
						</p>
					)}
					{amb && <p>{amb}</p>}
					{p.notes.map((n, i) => (
						<p key={i}>{n}</p>
					))}
				</div>
			)}

			<dl className="tabular mt-auto grid grid-cols-2 gap-x-3 pt-3 text-xs text-muted">
				<div>
					<dt className="inline">Missing: </dt>
					<dd className="inline font-medium text-ink">{p.missing ? p.missing.toLocaleString('en-US') : 'none'}</dd>
				</div>
				<div>
					<dt className="inline">Distinct: </dt>
					<dd className="inline font-medium text-ink">
						{p.distinct.toLocaleString('en-US')}
						{p.distinctCapped ? '+' : ''}
					</dd>
				</div>
				<div className="col-span-2 mt-1 truncate" title={p.samples.join(', ')}>
					<dt className="inline">e.g. </dt>
					<dd className="inline text-ink">{p.samples.slice(0, 3).join(', ') || '—'}</dd>
				</div>
			</dl>

			{c.overridden && (
				<button type="button" className="mt-2 self-start text-sm font-semibold text-teal-strong underline underline-offset-2" onClick={() => onChange('reset')}>
					Undo change
				</button>
			)}
		</article>
	);
}
