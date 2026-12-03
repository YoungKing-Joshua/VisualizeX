/** File extensions the uploader accepts (kept separate so UI code doesn't pull in the parsers). */
export const ACCEPTED_EXTENSIONS = [
	'.csv',
	'.tsv',
	'.tab',
	'.txt',
	'.xlsx',
	'.xlsm',
	'.xlsb',
	'.xls',
	'.ods',
	'.json',
	'.ndjson',
	'.jsonl',
	'.parquet',
];

/** Short description for the upload screen. */
export const ACCEPTED_SUMMARY = 'CSV or TSV, Excel (.xlsx, .xls), OpenDocument (.ods), JSON or Parquet';
