'use client';

import { useState } from 'react';
import type { Table } from '@/lib/table/types';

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
}

export function FileBar({ table, onReload, onNewFile }: Props) {
	const [showSettings, setShowSettings] = useState(false);
	const s = table.source;
	const delimLabel = DELIMITERS.find(([d]) => d === s.delimiter)?.[1] ?? JSON.stringify(s.delimiter);
	return (
		<section className="vx-panel vx-filebar" aria-label="File summary">
			<div className="vx-filebar-main">
				<div>
					<div className="vx-file-name" data-testid="file-name">
						{table.name}
					</div>
					<div className="vx-file-meta">
						{table.rowCount.toLocaleString('en-US')} rows · {table.columns.length} columns · {bytes(s.bytes)} · {s.encoding} · {delimLabel}
					</div>
				</div>
				<div className="vx-filebar-actions">
					<button type="button" className="btn btn-outline-secondary btn-sm" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>
						File settings
					</button>
					<button type="button" className="btn btn-vx btn-sm" onClick={onNewFile}>
						Load another file
					</button>
				</div>
			</div>

			{showSettings && (
				<div className="vx-file-settings">
					<div>
						<label className="vx-label" htmlFor="delimiter">
							Values are separated by
						</label>
						<select id="delimiter" className="form-select form-select-sm" value={s.delimiter} onChange={(e) => onReload({ delimiter: e.target.value, hasHeader: s.hasHeader })}>
							{DELIMITERS.map(([d, label]) => (
								<option key={label} value={d}>
									{label}
								</option>
							))}
						</select>
					</div>
					<div className="form-check mt-4">
						<input
							className="form-check-input"
							type="checkbox"
							id="has-header"
							checked={s.hasHeader}
							onChange={(e) => onReload({ delimiter: s.delimiter, hasHeader: e.target.checked })}
						/>
						<label className="form-check-label" htmlFor="has-header">
							First row contains column names
						</label>
					</div>
				</div>
			)}

			{table.warnings.length > 0 && (
				<details className="vx-file-warnings" open={table.warnings.length <= 3}>
					<summary>
						{table.warnings.length} thing{table.warnings.length === 1 ? '' : 's'} we fixed or noticed while reading the file
					</summary>
					<ul data-testid="file-warnings">
						{table.warnings.map((w, i) => (
							<li key={i}>{w.message}</li>
						))}
					</ul>
				</details>
			)}
		</section>
	);
}
