/**
 * ChartData -> ECharts option. Pure function (no echarts runtime import) so it
 * can be unit-tested. Mark specs follow docs/decisions.md: one y-axis, thin
 * marks, recessive grid, legend for 2+ series, tooltips on every mark.
 */

import { formatCompact, formatFull } from './format';
import type { ChartData } from './prepare';
import { formatTime } from './time';

/** Categorical palette, fixed order. Slot 1 is the VisualizeX teal. Validated for CVD separation (see docs/decisions.md). */
export const PALETTE = ['#1da2b2', '#f47230', '#6a4ce2', '#f2a600', '#ee7fac', '#008a17', '#257de0', '#ec4647'];

const TEXT = '#1f2a30';
const TEXT_MUTED = '#5b6b73';
const GRID = '#e6eaec';
const AXIS = '#b8c2c7';
const SURFACE = '#ffffff';

type Option = Record<string, unknown>;

const axisCommon = {
	axisLine: { lineStyle: { color: AXIS } },
	axisTick: { show: false },
	axisLabel: { color: TEXT_MUTED, fontSize: 12, hideOverlap: true },
	nameTextStyle: { color: TEXT_MUTED, fontSize: 12, fontWeight: 600 },
	splitLine: { lineStyle: { color: GRID } },
};

/** Y-axis name sits above the axis, left-aligned so long names are not clipped at the chart edge. */
const yNameStyle = {
	nameLocation: 'end',
	nameGap: 14,
	nameTextStyle: { ...axisCommon.nameTextStyle, align: 'left' },
};

/** Space under the plot: x-axis name (36px), then the slider (28px) and legend (30px) when present. */
const X_NAME_SPACE = 36;
const LEGEND_SPACE = 30;
const ZOOM_SPACE = 28;

const tooltipBase = {
	backgroundColor: SURFACE,
	borderColor: GRID,
	textStyle: { color: TEXT, fontSize: 13 },
	extraCssText: 'box-shadow: 0 4px 14px rgba(0,0,0,.12); border-radius: 8px;',
	confine: true,
};

function escapeHtml(s: string): string {
	return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function swatch(color: string): string {
	return `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${color};margin-right:6px"></span>`;
}

export function buildOption(data: ChartData): Option {
	const base: Option = {
		color: PALETTE,
		useUTC: true,
		animationDuration: 300,
		textStyle: { fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', color: TEXT },
		toolbox: {
			right: 8,
			top: 0,
			feature: { saveAsImage: { title: 'Download PNG', pixelRatio: 2, backgroundColor: SURFACE } },
		},
	};

	if (data.kind === 'pie') {
		const total = data.slices.reduce((a, s) => a + s.value, 0);
		return {
			...base,
			// plain legend wraps onto extra lines instead of paging (max 10 slices)
			legend: { type: 'plain', bottom: 0, textStyle: { color: TEXT } },
			tooltip: {
				...tooltipBase,
				trigger: 'item',
				formatter: (p: { name: string; value: number; color: string }) =>
					`${swatch(p.color)}<b>${escapeHtml(p.name)}</b><br/>${escapeHtml(data.valueLabel)}: ${formatFull(p.value, data.unit)} (${((p.value / total) * 100).toFixed(1)}%)`,
			},
			series: [
				{
					type: 'pie',
					radius: ['34%', '60%'],
					center: ['50%', '45%'],
					avoidLabelOverlap: true,
					labelLayout: { hideOverlap: true },
					itemStyle: { borderColor: SURFACE, borderWidth: 2, borderRadius: 4 },
					label: { color: TEXT, formatter: '{b}\n{d}%', overflow: 'none', fontSize: 12 },
					labelLine: { lineStyle: { color: AXIS } },
					data: data.slices,
				},
			],
		};
	}

	if (data.kind === 'histogram') {
		const labels = data.bins.map((b) => `${formatCompact(b.x0, data.unit)} – ${formatCompact(b.x1, data.unit)}`);
		return {
			...base,
			grid: { left: 16, right: 24, top: 40, bottom: X_NAME_SPACE, containLabel: true },
			tooltip: {
				...tooltipBase,
				trigger: 'item',
				formatter: (p: { dataIndex: number; value: number }) => {
					const b = data.bins[p.dataIndex];
					return `<b>${formatFull(b.x0, data.unit)} to ${formatFull(b.x1, data.unit)}</b><br/>${p.value.toLocaleString('en-US')} rows`;
				},
			},
			xAxis: { ...axisCommon, type: 'category', data: labels, name: data.xLabel, nameLocation: 'middle', nameGap: 32, splitLine: { show: false } },
			yAxis: { ...axisCommon, ...yNameStyle, type: 'value', name: 'Number of rows', axisLabel: { ...axisCommon.axisLabel, formatter: (v: number) => formatCompact(v) } },
			series: [
				{
					type: 'bar',
					data: data.bins.map((b) => b.count),
					barCategoryGap: 2,
					itemStyle: { color: PALETTE[0], borderRadius: [4, 4, 0, 0] },
				},
			],
		};
	}

	// cartesian
	const multi = data.series.length > 1;
	const isBar = data.chart === 'bar';
	const xIsTime = data.x.type === 'time';
	const timeUnit = data.x.type === 'time' ? data.x.unit : 'none';
	const withTime = data.x.type === 'time' && data.x.withTime;
	const formatX = (v: number | string): string => {
		if (typeof v === 'string') return v;
		if (xIsTime) return formatTime(v, timeUnit, withTime);
		return formatFull(v, data.xUnit);
	};

	const xAxis: Option =
		data.x.type === 'category'
			? {
					...axisCommon,
					type: 'category',
					data: data.x.categories,
					name: data.xLabel,
					nameLocation: 'middle',
					nameGap: 32,
					splitLine: { show: false },
					axisLabel: { ...axisCommon.axisLabel, interval: 'auto', formatter: (v: string) => (v.length > 18 ? v.slice(0, 17) + '…' : v) },
				}
			: {
					...axisCommon,
					type: xIsTime ? 'time' : 'value',
					scale: !xIsTime,
					name: data.xLabel,
					nameLocation: 'middle',
					nameGap: 32,
					splitLine: { show: false },
					axisLabel: xIsTime ? axisCommon.axisLabel : { ...axisCommon.axisLabel, formatter: (v: number) => formatCompact(v, data.xUnit) },
				};

	const yAxis: Option = {
		...axisCommon,
		...yNameStyle,
		type: 'value',
		name: data.yLabel,
		scale: data.chart === 'scatter',
		axisLabel: { ...axisCommon.axisLabel, formatter: (v: number) => formatCompact(v, data.yUnit) },
	};

	const many = data.pointCount > 5000;
	const series = data.series.map((s) => {
		if (isBar) {
			return {
				type: 'bar',
				name: s.name,
				data: s.data,
				barMaxWidth: 48,
				barGap: '8%',
				itemStyle: { borderRadius: [4, 4, 0, 0] },
				emphasis: { focus: 'series' },
			};
		}
		if (data.chart === 'scatter') {
			return {
				type: 'scatter',
				name: s.name,
				data: s.data,
				symbolSize: many ? 4 : 8,
				large: many,
				largeThreshold: 5000,
				itemStyle: { opacity: many ? 0.6 : 0.85, borderColor: many ? undefined : SURFACE, borderWidth: many ? 0 : 1 },
			};
		}
		return {
			type: 'line',
			name: s.name,
			data: s.data,
			showSymbol: s.data.length <= 60,
			symbolSize: 6,
			lineStyle: { width: 2 },
			sampling: 'lttb',
			emphasis: { focus: 'series' },
		};
	});

	const tooltip =
		data.chart === 'scatter'
			? {
					...tooltipBase,
					trigger: 'item',
					formatter: (p: { seriesName: string; value: [number, number]; color: string }) =>
						`${multi ? swatch(p.color) + escapeHtml(p.seriesName) + '<br/>' : ''}${escapeHtml(data.xLabel)}: <b>${formatX(p.value[0])}</b><br/>${escapeHtml(data.yLabel)}: <b>${formatFull(p.value[1], data.yUnit)}</b>`,
				}
			: {
					...tooltipBase,
					trigger: 'axis',
					axisPointer: { type: isBar ? 'shadow' : 'line', lineStyle: { color: AXIS } },
					formatter: (ps: { seriesName: string; value: number | [number, number] | null; color: string; axisValue: string | number }[]) => {
						if (!ps.length) return '';
						const head = formatX(isBar ? String(ps[0].axisValue) : (ps[0].value as [number, number])?.[0] ?? ps[0].axisValue);
						const lines = ps.map((p) => {
							const v = Array.isArray(p.value) ? p.value[1] : p.value;
							return `${swatch(p.color)}${escapeHtml(p.seriesName)}: <b>${formatFull(v, data.yUnit)}</b>`;
						});
						return `<b>${escapeHtml(head)}</b><br/>${lines.join('<br/>')}`;
					},
				};

	const dataZoom =
		!isBar && data.pointCount > 300
			? [{ type: 'inside', xAxisIndex: 0 }, { type: 'slider', xAxisIndex: 0, height: 18, bottom: (multi ? LEGEND_SPACE : 0) + 4 }]
			: undefined;

	return {
		...base,
		grid: { left: 16, right: 24, top: 40, bottom: X_NAME_SPACE + (multi ? LEGEND_SPACE : 0) + (dataZoom ? ZOOM_SPACE : 0), containLabel: true },
		legend: multi ? { type: 'scroll', bottom: 0, textStyle: { color: TEXT } } : undefined,
		tooltip,
		xAxis,
		yAxis,
		series,
		dataZoom,
	};
}
