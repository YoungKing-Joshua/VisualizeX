// Generates the bundled sample datasets in public/samples/ (synthetic, illustrative data).
// Used by the homepage's live charts and the visualizer's "Try a sample" buttons.
//   node scripts/make-samples.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, '..', 'public', 'samples');
mkdirSync(dir, { recursive: true });

// Deterministic PRNG (mulberry32) so the files are stable between runs.
function rng(seed) {
	return () => {
		seed |= 0;
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const normal = (r) => () => {
	let u = 0;
	let v = 0;
	while (u === 0) u = r();
	while (v === 0) v = r();
	return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};
const day = (d) => new Date(Date.UTC(2025, 0, 1) + d * 86400000).toISOString().slice(0, 10);

// 1. Ocean nutrients: one year of weekly samples at 6 coastal stations
{
	const r = rng(7);
	const n = normal(r);
	const stations = ['Keta', 'Ada', 'Tema', 'Winneba', 'Cape Coast', 'Takoradi'];
	const rows = ['date,station,depth_m,nitrate_umol_l,phosphate_umol_l,temperature_c'];
	for (let w = 0; w < 52; w++) {
		for (const [i, s] of stations.entries()) {
			const season = Math.sin((w / 52) * 2 * Math.PI - 1.2);
			const upwelling = w >= 26 && w <= 38 ? 4 : 0;
			const nitrate = Math.max(0.1, 5 + 2.2 * season + upwelling + 1.6 * n() + i * 0.3);
			const phosphate = Math.max(0.02, nitrate * 0.065 + 0.08 * n());
			const temp = 27 - 2.5 * season - upwelling * 0.6 + 0.6 * n();
			rows.push(`${day(w * 7)},${s},${[5, 10, 20][(w + i) % 3]},${nitrate.toFixed(2)},${phosphate.toFixed(3)},${temp.toFixed(1)}`);
		}
	}
	writeFileSync(join(dir, 'ocean-nutrients.csv'), rows.join('\n') + '\n');
}

// 2. Staff attendance: 60 staff over 8 weeks of working days
{
	const r = rng(11);
	const depts = ['Finance', 'Operations', 'Sales', 'Support', 'IT'];
	const rows = ['date,staff_id,department,status,hours_worked'];
	for (let d = 0; d < 56; d++) {
		const date = new Date(Date.UTC(2025, 2, 3) + d * 86400000);
		if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
		for (let s = 0; s < 60; s++) {
			const x = r();
			const status = x < 0.82 ? 'Present' : x < 0.9 ? 'Late' : x < 0.95 ? 'On leave' : 'Absent';
			const hours = status === 'Present' ? 8 : status === 'Late' ? (6 + r() * 1.5).toFixed(1) : 0;
			rows.push(`${date.toISOString().slice(0, 10)},S${String(s + 1).padStart(3, '0')},${depts[s % 5]},${status},${hours}`);
		}
	}
	writeFileSync(join(dir, 'staff-attendance.csv'), rows.join('\n') + '\n');
}

// 3. Food industries: 120 firms in 3 regions
{
	const r = rng(23);
	const n = normal(r);
	const regions = [
		['Greater Accra', 1.25],
		['Ashanti', 1.0],
		['Northern', 0.7],
	];
	const sectors = ['Cocoa processing', 'Bakery', 'Beverages', 'Fish processing', 'Grain milling', 'Dairy'];
	const rows = ['company,region,sector,employees,annual_revenue_ghs_m,founded'];
	for (let i = 0; i < 120; i++) {
		const [region, factor] = regions[i % 3];
		const employees = Math.round(Math.exp(3 + 1.6 * r() + 0.4 * n()));
		const revenue = Math.max(0.2, employees * 0.09 * factor * Math.exp(0.35 * n()));
		rows.push(`Firm ${String(i + 1).padStart(3, '0')},${region},${sectors[i % 6]},${employees},${revenue.toFixed(2)},${1975 + Math.floor(r() * 48)}`);
	}
	writeFileSync(join(dir, 'food-industries.csv'), rows.join('\n') + '\n');
}

console.log(`samples written to ${dir}`);
