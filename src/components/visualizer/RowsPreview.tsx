'use client';

import type { TableMeta as Table } from '@/lib/table/types';

const PREVIEW_ROWS = 100;

export function RowsPreview({ table }: { table: Table }) {
	const n = Math.min(PREVIEW_ROWS, table.rowCount);
	return (
		<div data-testid="data-preview">
			<p className="mb-2 text-sm text-muted">
				First {n.toLocaleString('en-US')} of {table.rowCount.toLocaleString('en-US')} rows, exactly as they appear in the file.
			</p>
			<div className="max-h-[420px] overflow-auto rounded-lg border border-line" tabIndex={0} aria-label="Rows preview, scrollable">
				<table className="tabular w-full border-collapse text-sm">
					<thead className="sticky top-0 bg-canvas">
						<tr>
							<th scope="col" className="px-3 py-2 text-left font-semibold text-muted">
								#
							</th>
							{table.columns.map((c) => (
								<th scope="col" key={c.key} className="px-3 py-2 text-left font-semibold whitespace-nowrap text-ink">
									{c.name}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{Array.from({ length: n }, (_, r) => (
							<tr key={r} className="border-t border-line odd:bg-white even:bg-canvas/50">
								<td className="px-3 py-1.5 text-muted">{r + 1}</td>
								{table.columns.map((c) => (
									<td key={c.key} className={`max-w-[280px] truncate px-3 py-1.5 whitespace-nowrap ${['number', 'date'].includes(c.settings.type) ? 'text-right' : ''}`}>
										{c.preview[r] ?? ''}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}
