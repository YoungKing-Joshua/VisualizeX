'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { LoadErrorInfo } from '@/lib/table/errors';
import type { SheetInfo, Table } from '@/lib/table/types';
import type { LoadRequestOptions, LoadStage, WorkerResponse } from '@/workers/protocol';

export interface LoadCallbacks {
	onProgress: (stage: LoadStage, fraction: number) => void;
	onDone: (table: Table) => void;
	/** A workbook with several sheets: ask the user, then load again with `sheet`. */
	onSheets: (sheets: SheetInfo[]) => void;
	onError: (error: LoadErrorInfo) => void;
}

/** Runs file loading in a Web Worker. Starting a new load or cancelling discards the previous one. */
export function useTableLoader() {
	const workerRef = useRef<Worker | null>(null);
	const idRef = useRef(0);

	const terminate = useCallback(() => {
		workerRef.current?.terminate();
		workerRef.current = null;
	}, []);

	useEffect(() => terminate, [terminate]);

	const load = useCallback(
		(file: File, options: LoadRequestOptions, cb: LoadCallbacks) => {
			// A fresh worker per load: cancelling = terminating, and memory from the last file is released.
			terminate();
			const worker = new Worker(new URL('../../workers/table.worker.ts', import.meta.url), { type: 'module' });
			workerRef.current = worker;
			const id = ++idRef.current;
			worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
				const msg = e.data;
				if (msg.id !== idRef.current) return;
				if (msg.type === 'progress') cb.onProgress(msg.stage, msg.fraction);
				else if (msg.type === 'done') {
					cb.onDone(msg.table);
					terminate();
				} else if (msg.type === 'sheets') {
					cb.onSheets(msg.sheets);
					terminate();
				} else {
					cb.onError(msg.error);
					terminate();
				}
			};
			worker.onerror = (e) => {
				if (id !== idRef.current) return;
				cb.onError({
					title: 'Something went wrong while reading the file',
					message: e.message || 'The background reader stopped unexpectedly.',
					hint: 'Please try again. If the file is very large, your browser may have run out of memory.',
					code: 'worker-crash',
				});
				terminate();
			};
			worker.postMessage({ id, file, options: { ...options, locale: navigator.language } });
		},
		[terminate],
	);

	const cancel = useCallback(() => {
		idRef.current++;
		terminate();
	}, [terminate]);

	return { load, cancel };
}
