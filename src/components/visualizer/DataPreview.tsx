'use client';

import type { Table } from '@/lib/table/types';

const PREVIEW_ROWS = 100;

export function DataPreview({ table }: { table: Table }) {
	const n = Math.min(PREVIEW_ROWS, table.rowCount);
	return (
		<div data-testid="data-preview">
			<p className="vx-help">
				Showing the first {n.toLocaleString('en-US')} of {table.rowCount.toLocaleString('en-US')} rows, exactly as they appear in the file.
			</p>
			<div className="table-responsive vx-preview">
				<table className="table table-sm table-striped">
					<thead>
						<tr>
							<th scope="col" className="text-muted">
								#
							</th>
							{table.columns.map((c) => (
								<th scope="col" key={c.key}>
									{c.name}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{Array.from({ length: n }, (_, r) => (
							<tr key={r}>
								<td className="text-muted">{r + 1}</td>
								{table.columns.map((c) => (
									<td key={c.key} className={['number', 'date'].includes(c.settings.type) ? 'text-end' : undefined}>
										{c.raw[r]}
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
