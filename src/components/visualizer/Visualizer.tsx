'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchSampleFile } from '@/components/charts/sampleCharts';
import { SAMPLES } from '@/config/samples';
import { prepareChart } from '@/lib/charts/prepare';
import type { ChartSpec } from '@/lib/charts/spec';
import { describeSpec, specForKind, suggestCharts } from '@/lib/charts/suggest';
import { defaultSettings } from '@/lib/profile/profile';
import { applySettings } from '@/lib/table/build';
import type { LoadErrorInfo } from '@/lib/table/errors';
import type { ColumnSettings, SheetInfo, Table } from '@/lib/table/types';
import type { LoadStage } from '@/workers/protocol';
import { ChartStep } from './ChartStep';
import { FileSummary } from './FileSummary';
import { ReviewStep } from './ReviewStep';
import { SheetPicker } from './SheetPicker';
import { LoadErrorView, LoadingView } from './StatusViews';
import { Stepper, type Step } from './Stepper';
import { ACCEPT_ATTR, UploadStep } from './UploadStep';
import { useTableLoader } from './useTableLoader';

type Phase =
	| { kind: 'idle' }
	| { kind: 'loading'; fileName: string; stage: LoadStage; fraction: number }
	| { kind: 'error'; fileName: string; error: LoadErrorInfo }
	| { kind: 'sheets'; fileName: string; sheets: SheetInfo[]; current?: string }
	| { kind: 'ready' };

type LoadOpts = { delimiter?: string; hasHeader?: boolean; sheet?: string };

export function Visualizer() {
	const { load, cancel } = useTableLoader();
	const params = useSearchParams();
	const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
	const [step, setStep] = useState<Step>('upload');
	const [file, setFile] = useState<File | null>(null);
	const [table, setTable] = useState<Table | null>(null);
	const [spec, setSpec] = useState<ChartSpec | null>(null);
	const [customTitle, setCustomTitle] = useState('');
	const [sampleLoading, setSampleLoading] = useState<string | null>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const autoSample = useRef(false);

	const start = (f: File, opts: LoadOpts = {}) => {
		const reparse = file === f;
		setFile(f);
		setPhase({ kind: 'loading', fileName: f.name, stage: 'reading', fraction: 0 });
		load(f, opts, {
			onProgress: (stage, fraction) => setPhase({ kind: 'loading', fileName: f.name, stage, fraction }),
			onSheets: (sheets) => {
				setPhase({ kind: 'sheets', fileName: f.name, sheets });
				setStep('upload');
			},
			onDone: (t) => {
				setTable(t);
				const s = suggestCharts(t);
				setSpec(s[0]?.spec ?? specForKind(t, 'bar'));
				if (!reparse) setCustomTitle('');
				setPhase({ kind: 'ready' });
				setStep('review');
			},
			onError: (error) => {
				setTable(null);
				setSpec(null);
				setPhase({ kind: 'error', fileName: f.name, error });
				setStep('upload');
			},
		});
	};

	const openSample = (id: string) => {
		const sample = SAMPLES.find((s) => s.id === id);
		if (!sample) return;
		setSampleLoading(id);
		fetchSampleFile(sample)
			.then((f) => start(f))
			.catch(() =>
				setPhase({
					kind: 'error',
					fileName: sample.file,
					error: { title: 'The sample could not be loaded', message: 'The sample file did not download.', hint: 'Check your connection and try again.', code: 'sample-fetch' },
				}),
			)
			.finally(() => setSampleLoading(null));
	};

	// /visualize/?sample=<id> opens a bundled sample (links from the homepage).
	const sampleParam = params.get('sample');
	useEffect(() => {
		if (!sampleParam || autoSample.current) return;
		autoSample.current = true;
		const sample = SAMPLES.find((s) => s.id === sampleParam);
		if (!sample) return;
		fetchSampleFile(sample)
			.then((f) => start(f))
			.catch(() => undefined);
		// eslint-disable-next-line react-hooks/exhaustive-deps -- run once for the initial URL
	}, [sampleParam]);

	// Move focus to the step heading when the step changes (keyboard and screen-reader users).
	const firstRender = useRef(true);
	useEffect(() => {
		if (firstRender.current) {
			firstRender.current = false;
			return;
		}
		headingRef.current?.focus({ preventScroll: true });
	}, [step, phase.kind]);

	const suggestions = useMemo(() => (table ? suggestCharts(table) : []), [table]);
	const prepared = useMemo(() => (table && spec ? prepareChart(table, spec) : null), [table, spec]);
	const autoTitle = useMemo(() => (table && spec ? describeSpec(table, spec) : ''), [table, spec]);

	const changeColumn = (key: string, patch: Partial<ColumnSettings> | 'reset') => {
		if (!table) return;
		setTable({
			...table,
			columns: table.columns.map((c) => (c.key !== key ? c : applySettings(c, patch === 'reset' ? defaultSettings(c.profile) : patch))),
		});
	};

	const goTo = (s: Step) => {
		if (s === 'upload') {
			fileInput.current?.click();
			return;
		}
		setStep(s);
	};

	const pickNewFile = () => fileInput.current?.click();

	const STEP_HEADINGS: Record<Step, string> = {
		upload: 'Upload your data',
		review: 'Check your columns',
		chart: 'Build your chart',
	};

	let body: React.ReactNode;
	if (phase.kind === 'loading') {
		body = (
			<LoadingView
				fileName={phase.fileName}
				stage={phase.stage}
				fraction={phase.fraction}
				onCancel={() => {
					cancel();
					setPhase(table ? { kind: 'ready' } : { kind: 'idle' });
				}}
			/>
		);
	} else if (phase.kind === 'error') {
		body = (
			<div className="grid gap-8">
				<LoadErrorView fileName={phase.fileName} error={phase.error} onRetry={pickNewFile} onSample={() => openSample(SAMPLES[0].id)} />
			</div>
		);
	} else if (phase.kind === 'sheets') {
		body = (
			<SheetPicker
				fileName={phase.fileName}
				sheets={phase.sheets}
				current={phase.current}
				onPick={(name) => file && start(file, { sheet: name })}
				onCancel={() => setPhase(table ? { kind: 'ready' } : { kind: 'idle' })}
			/>
		);
	} else if (!table || !spec || !prepared || step === 'upload') {
		body = <UploadStep onFile={(f) => start(f)} onSample={openSample} sampleLoading={sampleLoading} />;
	} else {
		body = (
			<div className="grid gap-4">
				<FileSummary
					table={table}
					onReload={(opts) => file && start(file, { ...opts, sheet: table.source.sheet?.name })}
					onNewFile={pickNewFile}
					onChangeSheet={
						table.source.sheet && table.source.sheet.all.filter((s) => s.rows > 0).length > 1
							? () => setPhase({ kind: 'sheets', fileName: table.name, sheets: table.source.sheet!.all, current: table.source.sheet!.name })
							: undefined
					}
				/>
				{step === 'review' ? (
					<ReviewStep
						table={table}
						suggestions={suggestions}
						onColumnChange={changeColumn}
						onPick={(s) => {
							setSpec(s);
							setStep('chart');
						}}
						onContinue={() => setStep('chart')}
					/>
				) : (
					<ChartStep
						table={table}
						spec={spec}
						prepared={prepared}
						autoTitle={autoTitle}
						customTitle={customTitle}
						onTitle={setCustomTitle}
						onSpec={setSpec}
						onReviewColumns={() => setStep('review')}
					/>
				)}
			</div>
		);
	}

	const effectiveStep: Step = phase.kind === 'ready' && table ? step : 'upload';

	return (
		<div className="mx-auto grid w-full max-w-[1400px] gap-6">
			<input
				ref={fileInput}
				type="file"
				className="sr-only"
				tabIndex={-1}
				aria-hidden="true"
				accept={ACCEPT_ATTR}
				onChange={(e) => {
					const f = e.target.files?.[0];
					if (f) start(f);
					e.target.value = '';
				}}
			/>
			<Stepper current={effectiveStep} hasData={!!table && phase.kind === 'ready'} onGo={goTo} />
			<h1 ref={headingRef} tabIndex={-1} className="sr-only">
				{phase.kind === 'loading'
					? `Opening ${phase.fileName}`
					: phase.kind === 'error'
						? 'The file could not be opened'
						: phase.kind === 'sheets'
							? 'Choose a sheet'
							: STEP_HEADINGS[effectiveStep]}
			</h1>
			{body}
		</div>
	);
}
