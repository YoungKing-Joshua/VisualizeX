'use client';

import { useRef, useState } from 'react';
import { ACCEPTED_EXTENSIONS } from '@/lib/table/formats';

export function UploadZone({ onFile }: { onFile: (file: File) => void }) {
	const inputRef = useRef<HTMLInputElement>(null);
	const [dragging, setDragging] = useState(false);

	return (
		<div
			className={`vx-dropzone${dragging ? ' is-dragging' : ''}`}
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
			<svg aria-hidden="true" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
				<path d="M12 16V4" />
				<path d="m7 9 5-5 5 5" />
				<path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
			</svg>
			<h2 className="h4 mt-2">Drop a data file here</h2>
			<p className="text-muted mb-3">CSV or other delimited text ({ACCEPTED_EXTENSIONS.join(', ')})</p>
			<button type="button" className="btn btn-vx" onClick={() => inputRef.current?.click()}>
				Choose a file
			</button>
			<input
				ref={inputRef}
				type="file"
				className="visually-hidden"
				data-testid="file-input"
				aria-label="Choose a data file"
				accept={[...ACCEPTED_EXTENSIONS, 'text/csv', 'text/plain'].join(',')}
				onChange={(e) => {
					const f = e.target.files?.[0];
					if (f) onFile(f);
					e.target.value = '';
				}}
			/>
			<p className="vx-privacy-note">
				Your file is read on this device. It is never uploaded to a server.
			</p>
		</div>
	);
}
