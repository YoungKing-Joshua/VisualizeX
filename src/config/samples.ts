import type { ChartSpec } from '@/lib/charts/spec';

/**
 * Bundled sample datasets (synthetic, illustrative). Column names in `chart`
 * are resolved to keys after the file is loaded.
 */
export interface SampleDataset {
	id: string;
	file: string;
	title: string;
	description: string;
	/** The homepage featured chart for this dataset. */
	chart: Omit<ChartSpec, 'x' | 'y' | 'color'> & { x: string; y: string[]; color: string | null };
}

export const SAMPLES: SampleDataset[] = [
	{
		id: 'ocean-nutrients',
		file: '/samples/ocean-nutrients.csv',
		title: 'Nutrient Concentration',
		description: 'Weekly nitrate, phosphate and temperature readings at six coastal stations.',
		chart: { kind: 'histogram', x: 'nitrate_umol_l', y: [], color: null, agg: 'count', timeUnit: 'auto', bins: null, sort: 'value' },
	},
	{
		id: 'staff-attendance',
		file: '/samples/staff-attendance.csv',
		title: 'Staff Record Attendance',
		description: 'Daily attendance status and hours for 60 staff across five departments.',
		chart: { kind: 'pie', x: 'status', y: [], color: null, agg: 'count', timeUnit: 'auto', bins: null, sort: 'value' },
	},
	{
		id: 'food-industries',
		file: '/samples/food-industries.csv',
		title: 'Food Industries Distribution',
		description: 'Size and revenue of 120 food-processing firms in three regions.',
		chart: {
			kind: 'scatter',
			x: 'employees',
			y: ['annual_revenue_ghs_m'],
			color: 'region',
			agg: 'none',
			timeUnit: 'auto',
			bins: null,
			sort: 'value',
		},
	},
];
