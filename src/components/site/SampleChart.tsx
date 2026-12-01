'use client';

import { useEffect, useRef, useState } from 'react';
import { EChart } from '@/components/charts/EChart';
import type { SampleDataset } from '@/config/samples';

/** A live chart of a bundled sample dataset; loads only when scrolled into view. */
export function SampleChart({ sample }: { sample: SampleDataset }) {
	const ref = useRef<HTMLDivElement>(null);
	const [visible, setVisible] = useState(false);
	const [result, setResult] = useState<{ option: Record<string, unknown>; summary: string } | null>(null);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					setVisible(true);
					io.disconnect();
				}
			},
			{ rootMargin: '200px' },
		);
		io.observe(el);
		return () => io.disconnect();
	}, []);

	useEffect(() => {
		if (!visible) return;
		let cancelled = false;
		import('@/components/charts/sampleCharts')
			.then((m) => m.buildSampleOption(sample))
			.then((r) => !cancelled && setResult(r))
			.catch(() => !cancelled && setFailed(true));
		return () => {
			cancelled = true;
		};
	}, [visible, sample]);

	return (
		<div ref={ref} className="h-60 w-full" data-testid={`sample-chart-${sample.id}`}>
			{failed ? (
				<p className="grid h-full place-items-center text-sm text-muted">Sample chart unavailable.</p>
			) : visible ? (
				<EChart option={result?.option ?? null} className="h-full w-full" ariaLabel={result ? `Chart: ${result.summary}` : undefined} testId="sample-echart" />
			) : (
				<div className="h-full w-full rounded-lg bg-canvas" aria-hidden="true" />
			)}
		</div>
	);
}
