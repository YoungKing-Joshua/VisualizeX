/** A failure we can explain to the user: what happened and what to do about it. */
export class TableLoadError extends Error {
	constructor(
		public readonly title: string,
		message: string,
		public readonly hint: string,
		public readonly code: string,
	) {
		super(message);
		this.name = 'TableLoadError';
	}
}

export interface LoadErrorInfo {
	title: string;
	message: string;
	hint: string;
	code: string;
}

export function toLoadErrorInfo(err: unknown): LoadErrorInfo {
	if (err instanceof TableLoadError) {
		return { title: err.title, message: err.message, hint: err.hint, code: err.code };
	}
	if (err instanceof RangeError) {
		return {
			title: 'The file is too large to open here',
			message: 'Your browser ran out of memory while reading this file.',
			hint: 'Try a smaller extract of the data, or remove columns you do not need. Support for very large files is planned.',
			code: 'out-of-memory',
		};
	}
	return {
		title: 'Something went wrong while reading the file',
		message: err instanceof Error ? err.message : String(err),
		hint: 'This is a bug in VisualizeX, not a problem with your file. Please try again; if it keeps happening, let us know which file caused it.',
		code: 'unexpected',
	};
}
