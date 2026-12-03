/**
 * The data worker. It loads a file (streaming where possible), keeps the table,
 * and answers requests: prepare a chart, prepare preview thumbnails, re-type a
 * column. The page never holds the data itself, so large files never block or
 * bloat the page, and nothing is copied back and forth except small results.
 */
import { fitForDisplay } from '@/lib/charts/display';
import { prepareChart } from '@/lib/charts/prepare';
import { suggestCharts } from '@/lib/charts/suggest';
import { defaultSettings } from '@/lib/profile/profile';
import { applySettings } from '@/lib/table/build';
import { hintsForLocale } from '@/lib/table/detect';
import { toLoadErrorInfo } from '@/lib/table/errors';
import { loadBlob } from '@/lib/table/loadAsync';
import { tableMeta } from '@/lib/table/meta';
import { sampleTable } from '@/lib/table/sample';
import type { Table } from '@/lib/table/types';
import type { WorkerRequest, WorkerResponse } from './protocol';

// Typed narrowly to avoid pulling the "webworker" lib, which conflicts with "dom".
const ctx = self as unknown as {
	onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
	postMessage: (message: WorkerResponse) => void;
};

let table: Table | null = null;
/** Sampled copies for previews, rebuilt when the table changes. */
let samples = new Map<number, Table>();

function setTable(t: Table) {
	table = t;
	samples = new Map();
}

function sampled(rows: number | undefined): Table {
	if (!table) throw new Error('No table loaded');
	if (!rows || table.rowCount <= rows) return table;
	let s = samples.get(rows);
	if (!s) {
		s = sampleTable(table, rows).table;
		samples.set(rows, s);
	}
	return s;
}

function loaded(id: number) {
	const t = table!;
	return { type: 'loaded' as const, id, meta: tableMeta(t), suggestions: suggestCharts(t) };
}

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
	const msg = event.data;
	const post = (m: WorkerResponse) => ctx.postMessage(m);
	try {
		switch (msg.type) {
			case 'load': {
				const { file, options } = msg;
				let last = 0;
				const result = await loadBlob(file, {
					fileName: file.name,
					delimiter: options.delimiter,
					hasHeader: options.hasHeader,
					sheet: options.sheet,
					budget: options.budget,
					hints: hintsForLocale(options.locale),
					onProgress: ({ stage, fraction, estimateMs }) => {
						const now = performance.now();
						// throttle: at most ~10 updates a second, but always the first/last of a stage
						if (fraction === null || fraction === 0 || fraction === 1 || now - last > 100) {
							last = now;
							post({ type: 'progress', id: msg.id, stage, fraction, estimateMs });
						}
					},
				});
				if (result.kind === 'choose-sheet') {
					post({ type: 'sheets', id: msg.id, sheets: result.sheets });
					return;
				}
				setTable(result.table);
				post(loaded(msg.id));
				return;
			}
			case 'prepare': {
				const t = sampled(msg.sampleRows);
				post({ type: 'prepared', id: msg.id, result: fitForDisplay(prepareChart(t, msg.spec), msg.spec, t.rowCount) });
				return;
			}
			case 'prepareMany': {
				const t = sampled(msg.sampleRows);
				post({ type: 'preparedMany', id: msg.id, results: msg.specs.map((s) => fitForDisplay(prepareChart(t, s), s, t.rowCount)) });
				return;
			}
			case 'setColumn': {
				if (!table) throw new Error('No table loaded');
				const t = table;
				setTable({
					...t,
					columns: t.columns.map((c) => (c.key !== msg.key ? c : applySettings(c, msg.patch === 'reset' ? defaultSettings(c.profile) : msg.patch))),
				});
				post(loaded(msg.id));
				return;
			}
		}
	} catch (err) {
		post({ type: 'error', id: msg.id, error: toLoadErrorInfo(err) });
	}
};
