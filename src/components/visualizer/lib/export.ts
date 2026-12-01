/**
 * Chart export. PNG is rendered off-screen at 2x with the chart title included;
 * SVG uses ECharts' server-side SVG renderer (no DOM needed). Both use the same
 * option the user sees, minus interactive-only parts.
 */

type Option = Record<string, unknown>;

const EXPORT_W = 1200;
const EXPORT_H = 720;

export function fileSlug(title: string): string {
	return (
		title
			.normalize('NFKD')
			.replace(/[^\w\s-]/g, '')
			.trim()
			.replace(/\s+/g, '-')
			.toLowerCase()
			.slice(0, 80) || 'chart'
	);
}

function exportOption(option: Option, title: string): Option {
	const grid = (option.grid as Record<string, unknown> | undefined) ?? undefined;
	return {
		...option,
		animation: false,
		toolbox: { show: false },
		dataZoom: undefined,
		backgroundColor: '#ffffff',
		title: {
			text: title,
			left: 16,
			top: 14,
			textStyle: { fontSize: 20, fontWeight: 700, color: '#1b262c', fontFamily: 'Inter Variable, system-ui, sans-serif' },
		},
		...(grid ? { grid: { ...grid, top: 84, bottom: Math.max(Number(grid.bottom ?? 0) - 28, 36) } } : {}),
		...(option.series && (option.series as { type: string }[])[0]?.type === 'pie'
			? { series: (option.series as Option[]).map((s) => ({ ...s, center: ['50%', '52%'] })) }
			: {}),
	};
}

function download(blob: Blob, name: string) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = name;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportSvg(option: Option, title: string): Promise<string> {
	const { echarts } = await import('@/components/charts/echartsRuntime');
	const chart = echarts.init(null, undefined, { renderer: 'svg', ssr: true, width: EXPORT_W, height: EXPORT_H });
	try {
		chart.setOption(exportOption(option, title));
		const svg = chart.renderToSVGString();
		download(new Blob([svg], { type: 'image/svg+xml' }), `${fileSlug(title)}.svg`);
		return svg;
	} finally {
		chart.dispose();
	}
}

export async function exportPng(option: Option, title: string): Promise<void> {
	const { echarts } = await import('@/components/charts/echartsRuntime');
	const host = document.createElement('div');
	host.style.cssText = `position:fixed;left:-20000px;top:0;width:${EXPORT_W}px;height:${EXPORT_H}px;`;
	document.body.appendChild(host);
	const chart = echarts.init(host, undefined, { renderer: 'canvas', width: EXPORT_W, height: EXPORT_H, devicePixelRatio: 2 });
	try {
		chart.setOption(exportOption(option, title));
		const url = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
		const blob = await (await fetch(url)).blob();
		download(blob, `${fileSlug(title)}.png`);
	} finally {
		chart.dispose();
		host.remove();
	}
}

export function exportCsv(csv: string, title: string) {
	download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${fileSlug(title)}-data.csv`);
}
