'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchSampleFile } from '@/components/charts/sampleCharts';
import { SAMPLES } from '@/config/samples';
import type { DisplayPrepared } from '@/lib/charts/display';
import type { ChartSpec } from '@/lib/charts/spec';
import { describeSpec, specForKind, type Suggestion } from '@/lib/charts/suggest';
import { memoryBudget } from '@/lib/table/budget';
import type { LoadErrorInfo } from '@/lib/table/errors';
import type { ColumnSettings, SheetInfo, TableMeta } from '@/lib/table/types';
import type { LoadStage } from '@/workers/protocol';
import { ChartStep } from './ChartStep';
import { DataClient, RequestFailed } from './dataClient';
import { FileSummary } from './FileSummary';
import { PREVIEW_ROW_LIMIT, ReviewStep } from './ReviewStep';
import { SheetPicker } from './SheetPicker';
import { LoadErrorView, LoadingView } from './StatusViews';
import { Stepper, type Step } from './Stepper';
import { ACCEPT_ATTR, UploadStep } from './UploadStep';

type Phase =
	| { kind: 'idle' }
	| { kind: 'loading'; fileName: string; stage: LoadStage; fraction: number | null; estimateMs?: number; startedAt: number }
	| { kind: 'error'; fileName: string; error: LoadErrorInfo }
	| { kind: 'sheets'; fileName: string; sheets: SheetInfo[]; current?: string }
	| { kind: 'ready' };

type LoadOpts = { delimiter?: string; hasHeader?: boolean; sheet?: string };

const errorInfo = (e: unknown): LoadErrorInfo =>
	e instanceof RequestFailed
		? e.info
		: { title: 'Something went wrong', message: e instanceof Error ? e.message : String(e), hint: 'Please try again.', code: 'unexpected' };

export function Visualizer() {
	const [client] = useState(() => new DataClient());
	const params = useSearchParams();
	const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
	const [step, setStep] = useState<Step>('upload');
	const [file, setFile] = useState<File | null>(null);
	const [meta, setMeta] = useState<TableMeta | null>(null);
	const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
	const [spec, setSpec] = useState<ChartSpec | null>(null);
	const [customTitle, setCustomTitle] = useState('');
	const [sampleLoading, setSampleLoading] = useState<string | null>(null);
	// Results from the worker, tagged with what they were computed for (stale replies are ignored).
	const [chart, setChart] = useState<{ meta: TableMeta; spec: ChartSpec; result: DisplayPrepared } | null>(null);
	const [thumbs, setThumbs] = useState<{ meta: TableMeta; results: DisplayPrepared[] } | null>(null);
	const [chartError, setChartError] = useState<LoadErrorInfo | null>(null);
	const fileInput = useRef<HTMLInputElement>(null);
	const headingRef = useRef<HTMLHeadingElement>(null);
	const autoSample = useRef(false);

	useEffect(() => {
		const unsubscribe = client.onCrashed(() => {
			setMeta(null);
			setPhase({
				kind: 'error',
				fileName: '',
				error: {
					title: 'The data was lost',
					message: 'The background process holding your data stopped, most likely because the browser ran out of memory.',
					hint: 'Load the file again. If it happens again, try a smaller extract or a computer with more memory.',
					code: 'worker-crash',
				},
			});
			setStep('upload');
		});
		return () => {
			unsubscribe();
			client.dispose();
		};
	}, [client]);

	const start = (f: File, opts: LoadOpts = {}) => {
		const reparse = file === f;
		setFile(f);
		const startedAt = Date.now();
		setPhase({ kind: 'loading', fileName: f.name, stage: 'reading', fraction: 0, startedAt });
		client
			.load(f, { ...opts, locale: navigator.language, budget: memoryBudget() }, (stage, fraction, estimateMs) =>
				setPhase({ kind: 'loading', fileName: f.name, stage, fraction, estimateMs, startedAt }),
			)
			.then((r) => {
				if (r.kind === 'sheets') {
					setPhase({ kind: 'sheets', fileName: f.name, sheets: r.sheets });
					setStep('upload');
					return;
				}
				setMeta(r.meta);
				setSuggestions(r.suggestions);
				setChart(null);
				setThumbs(null);
				setChartError(null);
				setSpec(r.suggestions[0]?.spec ?? specForKind(r.meta, 'bar'));
				if (!reparse) setCustomTitle('');
				setPhase({ kind: 'ready' });
				setStep('review');
			})
			.catch((e: unknown) => {
				const info = errorInfo(e);
				if (info.code === 'cancelled') return;
				setMeta(null);
				setSpec(null);
				setPhase({ kind: 'error', fileName: f.name, error: info });
				setStep('upload');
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

	// Ask the worker for the current chart whenever the spec or the columns change.
	const latest = useRef<{ meta: TableMeta | null; spec: ChartSpec | null }>({ meta: null, spec: null });
	useEffect(() => {
		latest.current = { meta, spec };
		if (!meta || !spec || phase.kind !== 'ready') return;
		client
			.prepare(spec)
			.then((result) => {
				if (latest.current.meta === meta && latest.current.spec === spec) {
					setChart({ meta, spec, result });
					setChartError(null);
				}
			})
			.catch((e: unknown) => {
				const info = errorInfo(e);
				if (info.code !== 'cancelled' && latest.current.spec === spec) setChartError(info);
			});
	}, [client, meta, spec, phase.kind]);

	// Suggestion thumbnails, drawn from a sample of rows so they stay fast on large files.
	useEffect(() => {
		if (!meta || !suggestions.length || phase.kind !== 'ready') return;
		client
			.prepareMany(
				suggestions.map((s) => s.spec),
				PREVIEW_ROW_LIMIT,
			)
			.then((results) => {
				if (latest.current.meta === meta) setThumbs({ meta, results });
			})
			.catch(() => undefined);
	}, [client, meta, suggestions, phase.kind]);

	// Move focus to the step heading when the step changes (keyboard and screen-reader users).
	const firstRender = useRef(true);
	useEffect(() => {
		if (firstRender.current) {
			firstRender.current = false;
			return;
		}
		headingRef.current?.focus({ preventScroll: true });
	}, [step, phase.kind]);

	const autoTitle = useMemo(() => (meta && spec ? describeSpec(meta, spec) : ''), [meta, spec]);
	const current = chart && meta && chart.meta === meta && chart.spec === spec ? chart.result : null;
	const shown = chart?.result ?? null; // keep the previous chart on screen while the new one is prepared
	const thumbResults = thumbs && thumbs.meta === meta ? thumbs.results : null;

	const changeColumn = (key: string, patch: Partial<ColumnSettings> | 'reset') => {
		client
			.setColumn(key, patch)
			.then((r) => {
				setMeta(r.meta);
				setSuggestions(r.suggestions);
			})
			.catch((e: unknown) => setChartError(errorInfo(e)));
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
				estimateMs={phase.estimateMs}
				startedAt={phase.startedAt}
				onCancel={() => {
					client.cancel();
					setMeta(null);
					setPhase({ kind: 'idle' });
					setStep('upload');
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
				onCancel={() => setPhase(meta ? { kind: 'ready' } : { kind: 'idle' })}
			/>
		);
	} else if (!meta || !spec || step === 'upload') {
		body = <UploadStep onFile={(f) => start(f)} onSample={openSample} sampleLoading={sampleLoading} />;
	} else {
		body = (
			<div className="grid gap-4">
				<FileSummary
					table={meta}
					onReload={(opts) => file && start(file, { ...opts, sheet: meta.source.sheet?.name })}
					onNewFile={pickNewFile}
					onChangeSheet={
						meta.source.sheet && meta.source.sheet.all.filter((s) => s.rows > 0).length > 1
							? () => setPhase({ kind: 'sheets', fileName: meta.name, sheets: meta.source.sheet!.all, current: meta.source.sheet!.name })
							: undefined
					}
				/>
				{step === 'review' ? (
					<ReviewStep
						table={meta}
						suggestions={suggestions}
						thumbnails={thumbResults}
						onColumnChange={changeColumn}
						onPick={(s) => {
							setSpec(s);
							setStep('chart');
						}}
						onContinue={() => setStep('chart')}
					/>
				) : (
					<ChartStep
						table={meta}
						spec={spec}
						prepared={shown}
						updating={!current}
						error={chartError}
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

	const effectiveStep: Step = phase.kind === 'ready' && meta ? step : 'upload';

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
			<Stepper current={effectiveStep} hasData={!!meta && phase.kind === 'ready'} onGo={goTo} />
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
