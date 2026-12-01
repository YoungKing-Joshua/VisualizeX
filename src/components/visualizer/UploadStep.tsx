'use client';

import { useRef, useState } from 'react';
import { SAMPLES } from '@/config/samples';
import { ACCEPTED_EXTENSIONS } from '@/lib/table/formats';
import { UploadIcon } from './icons';

export const ACCEPT_ATTR = [...ACCEPTED_EXTENSIONS, 'text/csv', 'text/plain'].join(',');

interface Props {
	onFile: (file: File) => void;
	onSample: (id: string) => void;
	sampleLoading: string | null;
}

export function UploadStep({ onFile, onSample, sampleLoading }: Props) {
	const inputRef = useRef<HTMLInputElement>(null);
	const [dragging, setDragging] = useState(false);

	return (
		<div className="mx-auto grid w-full max-w-3xl gap-6">
			<div
				className={`panel flex flex-col items-center px-6 py-12 text-center transition-colors sm:py-16 ${
					dragging ? 'border-2 border-dashed border-teal-strong bg-teal-wash' : 'border-2 border-dashed border-line-strong'
				}`}
				onDragOver={(e) => {
					e.preventDefault();
					setDragging(true);
				}}
				onDragLeave={() => setDragging(false)}
				onDrop={(e) => {
					e.preventDefault();
					setDragging(false);
					const f = e.dataTransfer.files?.[0];
					if (f) onFile(f);
				}}
			>
				<span className="grid size-16 place-items-center rounded-full bg-teal-wash text-teal-strong">
					<UploadIcon />
				</span>
				<h2 className="mt-4 text-2xl font-bold tracking-tight text-ink">Drop a data file here</h2>
				<p className="mt-1 text-muted">CSV or other delimited text ({ACCEPTED_EXTENSIONS.join(', ')}). No size limit.</p>
				<button type="button" className="btn-primary mt-6 min-h-12 px-6 text-base" onClick={() => inputRef.current?.click()}>
					Choose a file
				</button>
				<input
					ref={inputRef}
					type="file"
					className="sr-only"
					data-testid="file-input"
					aria-label="Choose a data file"
					accept={ACCEPT_ATTR}
					onChange={(e) => {
						const f = e.target.files?.[0];
						if (f) onFile(f);
						e.target.value = '';
					}}
				/>
				<p className="mt-6 flex items-center gap-2 text-sm text-muted">
					<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
						<rect x="5" y="11" width="14" height="10" rx="2" />
						<path d="M8 11V7a4 4 0 0 1 8 0v4" />
					</svg>
					Your file is read on this device and never uploaded.
				</p>
			</div>

			<section aria-labelledby="samples-h">
				<h2 id="samples-h" className="eyebrow mb-3 text-center">
					No file to hand? Try a sample
				</h2>
				<div className="grid gap-3 sm:grid-cols-3">
					{SAMPLES.map((s) => (
						<button
							key={s.id}
							type="button"
							onClick={() => onSample(s.id)}
							disabled={sampleLoading !== null}
							className="panel group p-4 text-left transition-colors hover:border-teal-strong hover:bg-teal-wash/40 disabled:opacity-60"
						>
							<span className="block font-semibold text-ink group-hover:text-brand-dark">{s.title}</span>
							<span className="mt-1 block text-sm text-muted">{s.description}</span>
							<span className="mt-2 block text-xs font-semibold text-teal-strong">{sampleLoading === s.id ? 'Opening…' : 'Open sample →'}</span>
						</button>
					))}
				</div>
			</section>
		</div>
	);
}
