import type { DisplayPrepared } from '@/lib/charts/display';
import type { ChartSpec } from '@/lib/charts/spec';
import type { Suggestion } from '@/lib/charts/suggest';
import type { MemoryBudget } from '@/lib/table/budget';
import type { LoadErrorInfo } from '@/lib/table/errors';
import type { LoadStage } from '@/lib/table/loadAsync';
import type { ColumnSettings, SheetInfo, TableMeta } from '@/lib/table/types';

export type { LoadStage };

export interface LoadRequestOptions {
	delimiter?: string;
	hasHeader?: boolean;
	/** Spreadsheets: the sheet to load. Omit and the worker may answer with the sheet list. */
	sheet?: string;
	locale?: string;
	budget?: MemoryBudget;
}

/**
 * The worker keeps the loaded table; the page only ever receives descriptions
 * (TableMeta) and chart-ready results. Every request carries an id; replies
 * carry the same id.
 */
export type WorkerRequest =
	| { type: 'load'; id: number; file: File; options: LoadRequestOptions }
	| { type: 'prepare'; id: number; spec: ChartSpec; sampleRows?: number }
	| { type: 'prepareMany'; id: number; specs: ChartSpec[]; sampleRows?: number }
	| { type: 'setColumn'; id: number; key: string; patch: Partial<ColumnSettings> | 'reset' };

export type WorkerResponse =
	| { type: 'progress'; id: number; stage: LoadStage; fraction: number | null; estimateMs?: number }
	| { type: 'loaded'; id: number; meta: TableMeta; suggestions: Suggestion[] }
	| { type: 'sheets'; id: number; sheets: SheetInfo[] }
	| { type: 'prepared'; id: number; result: DisplayPrepared }
	| { type: 'preparedMany'; id: number; results: DisplayPrepared[] }
	| { type: 'error'; id: number; error: LoadErrorInfo };
