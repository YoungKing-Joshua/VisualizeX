/**
 * Definition of done, at the library level: every file in /test-data either
 * produces a chart or fails with a clear, actionable message. Files go through
 * the same loader the worker uses (loadBlob); workbooks are checked sheet by sheet.
 * (The Playwright suite checks the same thing in a real browser.)
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fitForDisplay } from '@/lib/charts/display';
import { buildOption } from '@/lib/charts/option';
import { prepareChart } from '@/lib/charts/prepare';
import { suggestCharts } from '@/lib/charts/suggest';
import { TableLoadError } from '@/lib/table/errors';
import { loadBlob } from '@/lib/table/loadAsync';
import type { Table } from '@/lib/table/types';
import { allTestFiles, TEST_DATA } from '@/lib/testing/fixtures';

function checkTable(table: Table) {
	expect(table.columns.length).toBeGreaterThan(0);
	for (const c of table.columns) expect(c.profile.reason.length).toBeGreaterThan(0);
	const suggestions = suggestCharts(table);
	if (suggestions.length === 0) {
		// The UI explains why nothing can be charted; make sure it really is the case.
		expect(table.columns.every((c) => c.settings.type === 'text' || c.settings.type === 'id' || c.profile.distinct < 2)).toBe(true);
		return;
	}
	// every suggestion we offer must actually draw
	for (const s of suggestions) {
		const r = fitForDisplay(prepareChart(table, s.spec), s.spec, table.rowCount);
		expect(r.ok, `${s.title}: ${r.ok ? '' : r.errors.map((e) => e.message).join(' ')}`).toBe(true);
		if (r.ok) expect(() => JSON.stringify(buildOption(r.data))).not.toThrow();
	}
}

describe('every file in test-data', () => {
	for (const file of allTestFiles()) {
		it(file, async () => {
			const bytes = new Uint8Array(readFileSync(join(TEST_DATA, file)));
			const blob = new Blob([bytes as BlobPart]);
			const opts = { fileName: file, hints: { dateOrder: 'dmy' as const } };
			try {
				const r = await loadBlob(blob, opts);
				if (r.kind === 'table') return checkTable(r.table);
				// a workbook with several sheets: every sheet with data must chart or explain itself
				for (const s of r.sheets.filter((x) => x.rows > 0)) {
					try {
						const sr = await loadBlob(blob, { ...opts, sheet: s.name });
						if (sr.kind === 'table') checkTable(sr.table);
					} catch (e) {
						expect(e, `sheet ${s.name}`).toBeInstanceOf(TableLoadError);
					}
				}
			} catch (e) {
				expect(e).toBeInstanceOf(TableLoadError);
				const err = e as TableLoadError;
				expect(err.title.length).toBeGreaterThan(5);
				expect(err.hint.length).toBeGreaterThan(10);
			}
		});
	}
});
