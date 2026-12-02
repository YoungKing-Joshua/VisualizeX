import type { LoadErrorInfo } from '@/lib/table/errors';
import type { SheetInfo, Table } from '@/lib/table/types';

export interface LoadRequestOptions {
	delimiter?: string;
	hasHeader?: boolean;
	/** Spreadsheets: the sheet to load. Omit and the worker may answer with the sheet list. */
	sheet?: string;
	locale?: string;
}

export interface WorkerRequest {
	id: number;
	file: File;
	options: LoadRequestOptions;
}

export type LoadStage = 'reading' | 'parsing' | 'profiling';

export type WorkerResponse =
	| { type: 'progress'; id: number; stage: LoadStage; fraction: number }
	| { type: 'done'; id: number; table: Table }
	| { type: 'sheets'; id: number; sheets: SheetInfo[] }
	| { type: 'error'; id: number; error: LoadErrorInfo };
