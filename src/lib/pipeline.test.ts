/**
 * Phase 1 definition of done, at the library level: every file in /test-data
 * either produces a chart or fails with a clear, actionable message.
 * (The Playwright suite checks the same thing in a real browser.)
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareChart } from '@/lib/charts/prepare';
import { buildOption } from '@/lib/charts/option';
import { suggestCharts } from '@/lib/charts/suggest';
import { TableLoadError } from '@/lib/table/errors';
import { loadTable } from '@/lib/table/load';
import { allTestFiles, TEST_DATA } from '@/lib/testing/fixtures';

describe('every file in test-data', () => {
	for (const file of allTestFiles()) {
		it(file, () => {
			const bytes = new Uint8Array(readFileSync(join(TEST_DATA, file)));
			let table;
			try {
				table = loadTable(bytes, { fileName: file, hints: { dateOrder: 'dmy' } });
			} catch (e) {
				expect(e).toBeInstanceOf(TableLoadError);
				const err = e as TableLoadError;
				expect(err.title.length).toBeGreaterThan(5);
				expect(err.hint.length).toBeGreaterThan(10);
				return;
			}
			expect(table.columns.length).toBeGreaterThan(0);
			for (const c of table.columns) expect(c.profile.reason.length).toBeGreaterThan(0);
			const suggestions = suggestCharts(table);
			if (suggestions.length === 0) {
				// The UI explains why nothing can be charted; make sure it really is the case.
				expect(table.columns.every((c) => c.settings.type === 'text' || c.settings.type === 'id')).toBe(true);
				return;
			}
			for (const s of suggestions) {
				const r = prepareChart(table, s.spec);
				if (!r.ok) {
					expect(r.errors[0].message.length).toBeGreaterThan(10);
					continue;
				}
				expect(() => JSON.stringify(buildOption(r.data))).not.toThrow();
			}
			// the top suggestion must actually render
			expect(prepareChart(table, suggestions[0].spec).ok).toBe(true);
		});
	}
});
