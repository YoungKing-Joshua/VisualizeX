/**
 * File bytes -> Table. The only place that knows which parser handles which file.
 * Phase 3 adds Excel/JSON parsers here; everything downstream stays the same.
 */

import { parseCsvBytes } from '@/lib/parsers/csv';
import type { ProfileHints } from '@/lib/profile/profile';
import { buildTable } from './build';
import { TableLoadError } from './errors';
import type { Table } from './types';

export const ACCEPTED_EXTENSIONS = ['.csv', '.txt', '.tsv'];

export interface LoadOptions {
	fileName: string;
	delimiter?: string;
	hasHeader?: boolean;
	/** Override the browser-derived date order hint. */
	hints?: Partial<ProfileHints>;
	onProgress?: (stage: 'parsing' | 'profiling', fraction: number) => void;
}

export function hintsForLocale(locale: string | undefined): Pick<ProfileHints, 'dateOrder'> {
	// Month-first is the norm only in a handful of locales.
	const mdy = /^en-(US|PH)|^en$|-US$/i.test(locale ?? '');
	return { dateOrder: mdy ? 'mdy' : 'dmy' };
}

export function loadTable(bytes: Uint8Array, opts: LoadOptions): Table {
	const ext = ('.' + (opts.fileName.toLowerCase().split('.').pop() ?? '')).replace(/^\.$/, '');
	const known = ['.xlsx', '.xls', '.xlsm', '.ods', '.json', '.parquet', '.sav', '.dta', '.sas7bdat'];
	if (known.includes(ext)) {
		throw new TableLoadError(
			`${ext} files are not supported yet`,
			'VisualizeX can currently read CSV and other delimited text files (.csv, .tsv, .txt).',
			ext.startsWith('.x') || ext === '.ods'
				? 'Open the file in your spreadsheet program and save or download it as CSV. Excel support is planned.'
				: 'Export the data as CSV from the program that created it.',
			'unsupported-format',
		);
	}
	const raw = parseCsvBytes(bytes, {
		fileName: opts.fileName,
		delimiter: opts.delimiter,
		hasHeader: opts.hasHeader,
		onProgress: (f) => opts.onProgress?.('parsing', f),
	});
	opts.onProgress?.('profiling', 0);
	const hints: ProfileHints = {
		decimal: raw.source.delimiter === ';' ? ',' : '.',
		dateOrder: 'dmy',
		...opts.hints,
	};
	const table = buildTable(raw, hints);
	opts.onProgress?.('profiling', 1);
	return table;
}
