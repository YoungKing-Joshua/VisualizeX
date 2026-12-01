'use client';

import { useMemo, useRef, useState } from 'react';
import { prepareChart } from '@/lib/charts/prepare';
import type { ChartSpec } from '@/lib/charts/spec';
import { describeSpec, specForKind, suggestCharts } from '@/lib/charts/suggest';
import { defaultSettings } from '@/lib/profile/profile';
import { applySettings } from '@/lib/table/build';
import type { LoadErrorInfo } from '@/lib/table/errors';
import { ACCEPTED_EXTENSIONS } from '@/lib/table/formats';
import type { ColumnSettings, Table } from '@/lib/table/types';
import type { LoadStage } from '@/workers/protocol';
import { ChartControls } from './ChartControls';
import { ChartView } from './ChartView';
import { ColumnsPanel } from './ColumnsPanel';
import { DataPreview } from './DataPreview';
import { FileBar } from './FileBar';
import { UploadZone } from './UploadZone';
import { useTableLoader } from './useTableLoader';

type Phase =
	| { kind: 'idle' }
	| { kind: 'loading'; fileName: string; stage: LoadStage; fraction: number }
	| { kind: 'error'; fileName: string; error: LoadErrorInfo }
	| { kind: 'ready' };

const STAGE_TEXT: Record<LoadStage, string> = {
	reading: 'Reading the file',
	parsing: 'Splitting it into rows and columns',
	profiling: 'Working out what each column contains',
};

export function Visualizer() {
	const { load, cancel } = useTableLoader();
	const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
	const [file, setFile] = useState<File | null>(null);
	const [table, setTable] = useState<Table | null>(null);
	const [spec, setSpec] = useState<ChartSpec | null>(null);
	const [tab, setTab] = useState<'columns' | 'data'>('columns');
	const newFileInput = useRef<HTMLInputElement>(null);

	const start = (f: File, opts: { delimiter?: string; hasHeader?: boolean } = {}) => {
		setFile(f);
		setPhase({ kind: 'loading', fileName: f.name, stage: 'reading', fraction: 0 });
		load(f, opts, {
			onProgress: (stage, fraction) => setPhase({ kind: 'loading', fileName: f.name, stage, fraction }),
			onDone: (t) => {
				setTable(t);
				const s = suggestCharts(t);
				setSpec(s[0]?.spec ?? specForKind(t, 'bar'));
				setPhase({ kind: 'ready' });
			},
			onError: (error) => {
				setTable(null);
				setSpec(null);
				setPhase({ kind: 'error', fileName: f.name, error });
			},
		});
	};

	const suggestions = useMemo(() => (table ? suggestCharts(table) : []), [table]);
	const prepared = useMemo(() => (table && spec ? prepareChart(table, spec) : null), [table, spec]);
	const title = useMemo(() => (table && spec ? describeSpec(table, spec) : ''), [table, spec]);

	const changeColumn = (key: string, patch: Partial<ColumnSettings> | 'reset') => {
		if (!table) return;
		setTable({
			...table,
			columns: table.columns.map((c) => (c.key !== key ? c : applySettings(c, patch === 'reset' ? defaultSettings(c.profile) : patch))),
		});
	};

	const hiddenInput = (
		<input
			ref={newFileInput}
			type="file"
			className="visually-hidden"
			tabIndex={-1}
			aria-hidden="true"
			accept={[...ACCEPTED_EXTENSIONS, 'text/csv', 'text/plain'].join(',')}
			onChange={(e) => {
				const f = e.target.files?.[0];
				if (f) start(f);
				e.target.value = '';
			}}
		/>
	);

	if (phase.kind === 'idle') {
		return (
			<div className="vx-stage">
				<UploadZone onFile={(f) => start(f)} />
			</div>
		);
	}

	if (phase.kind === 'loading') {
		const pct = Math.round(phase.fraction * 100);
		return (
			<div className="vx-stage">
				<div className="vx-panel vx-loading" role="status" aria-live="polite" data-testid="loading">
					<h2 className="h5">Opening {phase.fileName}</h2>
					<p className="mb-2">{STAGE_TEXT[phase.stage]}…</p>
					<div className="progress" role="progressbar" aria-label="Loading progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
						<div className="progress-bar" style={{ width: `${phase.stage === 'reading' ? 5 : phase.stage === 'parsing' ? 5 + pct * 0.75 : 80 + pct * 0.2}%` }} />
					</div>
					<button
						type="button"
						className="btn btn-link mt-2"
						onClick={() => {
							cancel();
							setPhase(table ? { kind: 'ready' } : { kind: 'idle' });
						}}
					>
						Cancel
					</button>
				</div>
			</div>
		);
	}

	if (phase.kind === 'error') {
		return (
			<div className="vx-stage">
				<div className="vx-panel vx-load-error" role="alert" data-testid="load-error">
					<h2 className="h4">{phase.error.title}</h2>
					<p>{phase.error.message}</p>
					<p className="vx-fix">
						<strong>What you can do:</strong> {phase.error.hint}
					</p>
					<p className="text-muted small mb-3">File: {phase.fileName}</p>
				</div>
				<UploadZone onFile={(f) => start(f)} />
			</div>
		);
	}

	if (!table || !spec || !prepared) return null;

	return (
		<div className="vx-workspace">
			{hiddenInput}
			<FileBar table={table} onReload={(opts) => file && start(file, opts)} onNewFile={() => newFileInput.current?.click()} />

			{suggestions.length === 0 && (
				<div className="vx-panel vx-no-suggestions" data-testid="no-suggestions">
					<strong>We couldn&apos;t find anything to chart automatically.</strong> This file only has text or ID columns. If a column actually holds
					numbers, dates or categories, change its type in the Columns list below.
				</div>
			)}

			<div className="vx-main">
				<aside className="vx-side">
					<ChartControls table={table} spec={spec} suggestions={suggestions} onChange={setSpec} />
				</aside>
				<div className="vx-content">
					<ChartView title={title} prepared={prepared} fileName={table.name} />
				</div>
			</div>

			<section className="vx-panel vx-details">
				<div className="vx-tabs" role="tablist">
					<button type="button" role="tab" id="tab-columns" aria-selected={tab === 'columns'} aria-controls="panel-columns" className={tab === 'columns' ? 'is-active' : ''} onClick={() => setTab('columns')}>
						Columns ({table.columns.length})
					</button>
					<button type="button" role="tab" id="tab-data" aria-selected={tab === 'data'} aria-controls="panel-data" className={tab === 'data' ? 'is-active' : ''} onClick={() => setTab('data')}>
						Data preview
					</button>
				</div>
				<div role="tabpanel" id={tab === 'columns' ? 'panel-columns' : 'panel-data'} aria-labelledby={tab === 'columns' ? 'tab-columns' : 'tab-data'}>
					{tab === 'columns' ? <ColumnsPanel table={table} onChange={changeColumn} /> : <DataPreview table={table} />}
				</div>
			</section>
		</div>
	);
}
