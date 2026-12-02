/**
 * Parsing + profiling run here so the page never freezes on large files.
 * Workbooks with several sheets answer with the sheet list first; the page then
 * asks again with the chosen sheet.
 */
import { toLoadErrorInfo } from '@/lib/table/errors';
import { hintsForLocale, loadFile } from '@/lib/table/load';
import type { WorkerRequest, WorkerResponse } from './protocol';

// Typed narrowly to avoid pulling the "webworker" lib, which conflicts with "dom".
const ctx = self as unknown as {
	onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
	postMessage: (message: WorkerResponse) => void;
};

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
	const { id, file, options } = event.data;
	const post = (msg: WorkerResponse) => ctx.postMessage(msg);
	try {
		post({ type: 'progress', id, stage: 'reading', fraction: 0 });
		const bytes = new Uint8Array(await file.arrayBuffer());
		let last = 0;
		const result = loadFile(bytes, {
			fileName: file.name,
			delimiter: options.delimiter,
			hasHeader: options.hasHeader,
			sheet: options.sheet,
			hints: hintsForLocale(options.locale),
			onProgress: (stage, fraction) => {
				const now = performance.now();
				if (fraction === 0 || fraction === 1 || now - last > 100) {
					last = now;
					post({ type: 'progress', id, stage, fraction });
				}
			},
		});
		if (result.kind === 'choose-sheet') post({ type: 'sheets', id, sheets: result.sheets });
		else post({ type: 'done', id, table: result.table });
	} catch (err) {
		post({ type: 'error', id, error: toLoadErrorInfo(err) });
	}
};
