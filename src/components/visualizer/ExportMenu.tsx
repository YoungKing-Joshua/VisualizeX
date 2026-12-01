'use client';

import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import { DownloadIcon } from './icons';
import { exportCsv, exportPng, exportSvg } from './lib/export';

interface Props {
	option: Record<string, unknown> | null;
	title: string;
	csv: string | null;
}

const itemCls =
	'flex cursor-pointer flex-col rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-teal-wash data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50';

export function ExportMenu({ option, title, csv }: Props) {
	const [busy, setBusy] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const run = async (kind: string, fn: () => Promise<unknown> | void) => {
		setBusy(kind);
		setError(null);
		try {
			await fn();
		} catch (e) {
			setError(`Export failed: ${e instanceof Error ? e.message : String(e)}`);
		} finally {
			setBusy(null);
		}
	};
	const disabled = !option;
	return (
		<div className="relative">
			<DropdownMenu.Root>
				<DropdownMenu.Trigger className="btn-primary" disabled={disabled} data-testid="export-trigger">
					<DownloadIcon />
					{busy ? 'Exporting…' : 'Export'}
				</DropdownMenu.Trigger>
				<DropdownMenu.Portal>
					<DropdownMenu.Content align="end" sideOffset={6} className="z-50 w-64 rounded-xl border border-line bg-white p-1.5 shadow-[var(--shadow-pop)] animate-fade-in">
						<DropdownMenu.Item className={itemCls} onSelect={() => option && run('png', () => exportPng(option, title))}>
							<span className="font-semibold">PNG image</span>
							<span className="text-xs text-muted">High resolution, for slides and documents</span>
						</DropdownMenu.Item>
						<DropdownMenu.Item className={itemCls} onSelect={() => option && run('svg', () => exportSvg(option, title))} data-testid="export-svg">
							<span className="font-semibold">SVG vector</span>
							<span className="text-xs text-muted">Sharp at any size, editable in design tools</span>
						</DropdownMenu.Item>
						<DropdownMenu.Separator className="my-1 h-px bg-line" />
						<DropdownMenu.Item className={itemCls} disabled={!csv} onSelect={() => csv && run('csv', () => exportCsv(csv, title))}>
							<span className="font-semibold">Chart data (CSV)</span>
							<span className="text-xs text-muted">The numbers behind this chart</span>
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Portal>
			</DropdownMenu.Root>
			{error && (
				<p role="alert" className="absolute right-0 mt-1 w-64 rounded-md bg-danger-wash p-2 text-xs text-danger">
					{error}
				</p>
			)}
		</div>
	);
}
