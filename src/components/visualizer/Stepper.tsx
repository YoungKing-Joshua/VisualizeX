'use client';

import { CheckIcon } from './icons';

export type Step = 'upload' | 'review' | 'chart';

const STEPS: { id: Step; label: string }[] = [
	{ id: 'upload', label: 'Upload' },
	{ id: 'review', label: 'Review columns' },
	{ id: 'chart', label: 'Build chart' },
];

export function Stepper({ current, hasData, onGo }: { current: Step; hasData: boolean; onGo: (s: Step) => void }) {
	const idx = STEPS.findIndex((s) => s.id === current);
	return (
		<nav aria-label="Progress" className="mx-auto w-full max-w-3xl">
			<ol className="flex items-center gap-2 sm:gap-3">
				{STEPS.map((s, i) => {
					const done = i < idx;
					const active = i === idx;
					const enabled = s.id === 'upload' || hasData;
					return (
						<li key={s.id} className="flex flex-1 items-center gap-2 sm:gap-3">
							<button
								type="button"
								disabled={!enabled || active}
								onClick={() => onGo(s.id)}
								aria-current={active ? 'step' : undefined}
								className={`group flex items-center gap-2 rounded-full py-1 pr-2 text-sm font-semibold transition-colors disabled:cursor-default ${
									active ? 'text-brand-dark' : enabled ? 'text-muted hover:text-brand-dark' : 'text-muted/60'
								}`}
							>
								<span
									className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs ${
										active ? 'border-brand-dark bg-brand-dark text-white' : done ? 'border-teal-strong bg-teal-wash text-teal-strong' : 'border-line-strong bg-white'
									}`}
								>
									{done ? <CheckIcon /> : i + 1}
								</span>
								{/* label always in the accessible name; visually hidden on small screens except for the current step */}
								<span className={active ? '' : 'sr-only sm:not-sr-only'}>
									{s.label}
									{done && <span className="sr-only"> (done)</span>}
								</span>
							</button>
							{i < STEPS.length - 1 && <span className={`h-0.5 flex-1 rounded ${i < idx ? 'bg-teal-strong' : 'bg-line'}`} aria-hidden="true" />}
						</li>
					);
				})}
			</ol>
		</nav>
	);
}
