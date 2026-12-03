'use client';

import type { DisplayPrepared } from '@/lib/charts/display';
import type { ChartSpec } from '@/lib/charts/spec';
import type { Suggestion } from '@/lib/charts/suggest';
import type { LoadErrorInfo } from '@/lib/table/errors';
import type { ColumnSettings, SheetInfo, TableMeta } from '@/lib/table/types';
import type { LoadRequestOptions, LoadStage, WorkerRequest, WorkerResponse } from '@/workers/protocol';

export type LoadOutcome = { kind: 'loaded'; meta: TableMeta; suggestions: Suggestion[] } | { kind: 'sheets'; sheets: SheetInfo[] };
export type ProgressFn = (stage: LoadStage, fraction: number | null, estimateMs?: number) => void;

/** A failed request, carrying the user-facing explanation. */
export class RequestFailed extends Error {
	constructor(readonly info: LoadErrorInfo) {
		super(info.message);
	}
}

const CANCELLED: LoadErrorInfo = { title: 'Cancelled', message: 'The request was cancelled.', hint: '', code: 'cancelled' };
const CRASHED: LoadErrorInfo = {
	title: 'The data worker stopped',
	message: 'The background process holding your data stopped unexpectedly, most likely because the browser ran out of memory.',
	hint: 'Load the file again. If it keeps happening, try a smaller extract of the data, or a computer with more memory.',
	code: 'worker-crash',
};

/** Omit that applies to each member of a union (plain Omit collapses the union). */
type RequestBody = WorkerRequest extends unknown ? (WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, 'id'> : never) : never) : never;

type Pending = { resolve: (v: WorkerResponse) => void; reject: (e: RequestFailed) => void; onProgress?: ProgressFn };

/**
 * Talks to the data worker, which holds the loaded table. Each request has an id
 * and resolves with the matching reply. Loading a new file starts a fresh worker,
 * releasing all memory used by the previous one.
 */
export class DataClient {
	private worker: Worker | null = null;
	private nextId = 1;
	private pending = new Map<number, Pending>();
	private crashHandler: (() => void) | null = null;
	private loaded = false;

	/** Be told when the worker dies after a table was loaded (the data is gone). Returns an unsubscribe. */
	onCrashed(fn: () => void): () => void {
		this.crashHandler = fn;
		return () => {
			if (this.crashHandler === fn) this.crashHandler = null;
		};
	}

	private start(): Worker {
		this.stop(CANCELLED);
		const w = new Worker(new URL('../../workers/table.worker.ts', import.meta.url), { type: 'module' });
		w.onmessage = (e: MessageEvent<WorkerResponse>) => {
			const msg = e.data;
			const p = this.pending.get(msg.id);
			if (!p) return;
			if (msg.type === 'progress') {
				p.onProgress?.(msg.stage, msg.fraction, msg.estimateMs);
				return;
			}
			this.pending.delete(msg.id);
			if (msg.type === 'error') p.reject(new RequestFailed(msg.error));
			else p.resolve(msg);
		};
		w.onerror = (e) => {
			e.preventDefault?.();
			const wasLoaded = this.loaded;
			this.stop({ ...CRASHED, message: e.message ? `${CRASHED.message} (${e.message})` : CRASHED.message });
			if (wasLoaded) this.crashHandler?.();
		};
		this.worker = w;
		return w;
	}

	private stop(reason: LoadErrorInfo) {
		this.worker?.terminate();
		this.worker = null;
		this.loaded = false;
		for (const p of this.pending.values()) p.reject(new RequestFailed(reason));
		this.pending.clear();
	}

	private send<T extends WorkerResponse>(req: RequestBody, onProgress?: ProgressFn): Promise<T> {
		const worker = this.worker;
		if (!worker) return Promise.reject(new RequestFailed({ ...CRASHED, title: 'No file is loaded', message: 'There is no data to work with.', hint: 'Load the file again.' }));
		const id = this.nextId++;
		return new Promise<T>((resolve, reject) => {
			this.pending.set(id, { resolve: resolve as (v: WorkerResponse) => void, reject, onProgress });
			worker.postMessage({ ...req, id } as WorkerRequest);
		});
	}

	async load(file: File, options: LoadRequestOptions, onProgress: ProgressFn): Promise<LoadOutcome> {
		this.start();
		const msg = await this.send<Extract<WorkerResponse, { type: 'loaded' | 'sheets' }>>({ type: 'load', file, options }, onProgress);
		if (msg.type === 'sheets') {
			this.stop(CANCELLED);
			return { kind: 'sheets', sheets: msg.sheets };
		}
		this.loaded = true;
		return { kind: 'loaded', meta: msg.meta, suggestions: msg.suggestions };
	}

	async prepare(spec: ChartSpec, sampleRows?: number): Promise<DisplayPrepared> {
		const msg = await this.send<Extract<WorkerResponse, { type: 'prepared' }>>({ type: 'prepare', spec, sampleRows });
		return msg.result;
	}

	async prepareMany(specs: ChartSpec[], sampleRows?: number): Promise<DisplayPrepared[]> {
		const msg = await this.send<Extract<WorkerResponse, { type: 'preparedMany' }>>({ type: 'prepareMany', specs, sampleRows });
		return msg.results;
	}

	async setColumn(key: string, patch: Partial<ColumnSettings> | 'reset'): Promise<{ meta: TableMeta; suggestions: Suggestion[] }> {
		const msg = await this.send<Extract<WorkerResponse, { type: 'loaded' }>>({ type: 'setColumn', key, patch });
		return { meta: msg.meta, suggestions: msg.suggestions };
	}

	/** Stop the current load (or drop the loaded data). */
	cancel() {
		this.stop(CANCELLED);
	}

	dispose() {
		this.stop(CANCELLED);
	}
}
