import type { LoadErrorInfo } from '@/lib/table/errors';
import type { Table } from '@/lib/table/types';

export interface LoadRequestOptions {
	delimiter?: string;
	hasHeader?: boolean;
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
	| { type: 'error'; id: number; error: LoadErrorInfo };
