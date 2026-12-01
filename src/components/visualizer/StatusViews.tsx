'use client';

import type { LoadErrorInfo } from '@/lib/table/errors';
import type { LoadStage } from '@/workers/protocol';
import { ErrorIcon } from './icons';

const STAGE_TEXT: Record<LoadStage, string> = {
	reading: 'Reading the file',
	parsing: 'Splitting it into rows and columns',
	profiling: 'Working out what each column contains',
};

export function LoadingView({ fileName, stage, fraction, onCancel }: { fileName: string; stage: LoadStage; fraction: number; onCancel: () => void }) {
	const pct = stage === 'reading' ? 4 : stage === 'parsing' ? 4 + fraction * 76 : 80 + fraction * 20;
	return (
		<div className="mx-auto grid w-full max-w-3xl gap-6">
			<div className="panel p-6" role="status" aria-live="polite" data-testid="loading">
				<p className="eyebrow">Opening</p>
				<h2 className="mt-1 truncate text-xl font-bold text-ink">{fileName}</h2>
				<p className="mt-3 text-muted">{STAGE_TEXT[stage]}…</p>
				<div className="mt-3 h-2 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-label="Loading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
					<div className="h-full rounded-full bg-teal-strong transition-[width] duration-300" style={{ width: `${pct}%` }} />
				</div>
				<div className="mt-4 flex items-center justify-between gap-4">
					<p className="text-xs text-muted">Large files can take a few seconds. The page stays usable meanwhile.</p>
					<button type="button" className="btn-ghost" onClick={onCancel}>
						Cancel
					</button>
				</div>
			</div>
			{/* skeleton of the next screen */}
			<div className="grid gap-3 sm:grid-cols-3" aria-hidden="true">
				{[0, 1, 2].map((i) => (
					<div key={i} className="panel h-28 animate-pulse bg-canvas motion-reduce:animate-none" />
				))}
			</div>
		</div>
	);
}

export function LoadErrorView({ fileName, error, onRetry, onSample }: { fileName: string; error: LoadErrorInfo; onRetry: () => void; onSample: () => void }) {
	return (
		<div className="mx-auto w-full max-w-3xl">
			<div className="panel border-danger-line p-6" role="alert" data-testid="load-error">
				<div className="flex items-start gap-3">
					<span className="mt-0.5 text-danger">
						<ErrorIcon />
					</span>
					<div className="min-w-0">
						<h2 className="text-xl font-bold text-ink">{error.title}</h2>
						<p className="mt-2 text-ink">{error.message}</p>
						<div className="mt-4 rounded-lg bg-canvas p-4">
							<p className="text-sm font-semibold text-ink">What you can do:</p>
							<p className="mt-1 text-sm text-ink">{error.hint}</p>
						</div>
						<p className="mt-3 truncate text-xs text-muted">File: {fileName}</p>
						<div className="mt-5 flex flex-wrap gap-3">
							<button type="button" className="btn-primary" onClick={onRetry}>
								Try another file
							</button>
							<button type="button" className="btn-secondary" onClick={onSample}>
								Use a sample instead
							</button>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
}
