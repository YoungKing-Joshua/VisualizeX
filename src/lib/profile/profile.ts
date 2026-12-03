/**
 * Column type inference. For each column we measure how well its values fit
 * number / date / boolean, decide column-level formats (decimal separator,
 * day-month order) from evidence, then pick a type with a confidence and a
 * plain-language reason. Users can override any of it.
 */

import { ArrayRaw, DictRaw, type RawColumn } from '@/lib/table/store';
import type { ColumnProfile, ColumnSettings, ColumnType, DateOrder, DecimalSeparator } from '@/lib/table/types';
import {
	dateOrderEvidence,
	isMissing,
	parseBoolean,
	parseCore,
	parseDate,
	separatorEvidence,
	splitNumber,
} from './values';

export interface ProfileHints {
	/** Default decimal separator when values give no evidence (e.g. ',' for ';'-delimited files). */
	decimal: DecimalSeparator;
	/** Default day/month order when dates give no evidence (from the browser locale). */
	dateOrder: DateOrder;
}

export const DEFAULT_HINTS: ProfileHints = { decimal: '.', dateOrder: 'dmy' };

/** Max values examined for type fit; parsing of the full column happens later. */
const SAMPLE_SIZE = 10000;
/** Max distinct values tracked exactly. */
const DISTINCT_CAP = 100000;
/** Share of values that must fit a type for it to be chosen. */
const FIT_THRESHOLD = 0.8;

const ID_NAME_WORDS =
	/(^|[\s_\-.])(id|ids|key|uuid|guid|code|zip|zipcode|postcode|postal|phone|tel|mobile|sku|isbn|ref|reference)($|[\s_\-.#])|^#$|^no\.?$|(phone|invoice|order|account|serial|reference|customer|student|employee) ?(number|no\.?)$/i;
/** camelCase / PascalCase ids such as "customerId" or "OrderID" (case-sensitive on purpose: not "paid"). */
const ID_NAME_CAMEL = /[a-z](Id|ID)$/;
const ID_NAME = { test: (name: string) => ID_NAME_WORDS.test(name) || ID_NAME_CAMEL.test(name) };
const YEAR_NAME = /(^|[\s_\-.])(year|yr|fy|season)($|[\s_\-.])|year$/i;
const EPOCH_NAME = /(time|date|timestamp|ts|epoch|_at|datetime)$/i;
const MEAN_NAME = /(rate|ratio|avg|average|mean|median|price|temp|temperature|score|pct|percent|age|index|density|concentration|speed|level)/i;

function sample(raw: RawColumn): { values: string[]; missing: number } {
	const n = raw.length;
	const stride = Math.max(1, Math.floor(n / SAMPLE_SIZE));
	const nonMissing: string[] = [];
	let missing = 0;
	if (raw instanceof DictRaw) {
		// Dictionary columns: decide "missing" once per distinct value, then count.
		const missingCode = raw.dict.map((s) => isMissing(s));
		const codes = raw.codes;
		for (let i = 0; i < n; i++) {
			const c = codes[i];
			if (missingCode[c]) {
				missing++;
				continue;
			}
			if (i % stride === 0 && nonMissing.length < SAMPLE_SIZE) nonMissing.push(raw.dict[c].trim());
		}
		return { values: nonMissing, missing };
	}
	for (let i = 0; i < n; i++) {
		const v = raw.get(i);
		if (isMissing(v)) {
			missing++;
			continue;
		}
		if (i % stride === 0 && nonMissing.length < SAMPLE_SIZE) nonMissing.push(v.trim());
	}
	return { values: nonMissing, missing };
}

function countDistinct(raw: RawColumn): { distinct: number; capped: boolean } {
	const set = new Set<string>();
	if (raw instanceof DictRaw) {
		const used = new Uint8Array(raw.dict.length);
		for (let i = 0; i < raw.codes.length; i++) used[raw.codes[i]] = 1;
		raw.dict.forEach((s, c) => {
			if (used[c] && !isMissing(s)) set.add(s.trim());
		});
		return { distinct: Math.min(set.size, DISTINCT_CAP), capped: set.size >= DISTINCT_CAP };
	}
	for (let i = 0; i < raw.length; i++) {
		const v = raw.get(i);
		if (isMissing(v)) continue;
		set.add(v.trim());
		if (set.size >= DISTINCT_CAP) return { distinct: set.size, capped: true };
	}
	return { distinct: set.size, capped: false };
}

function pct(x: number): string {
	return `${Math.round(x * 100)}%`;
}

export function profileColumn(name: string, input: RawColumn | string[], hints: ProfileHints = DEFAULT_HINTS): ColumnProfile {
	const raw = Array.isArray(input) ? new ArrayRaw(input) : input;
	const { values, missing } = sample(raw);
	const { distinct, capped } = countDistinct(raw);
	const nonMissing = raw.length - missing;
	const notes: string[] = [];
	const samples = Array.from(new Set(values)).slice(0, 5);

	// ---- number evidence
	let dotVotes = 0;
	let commaVotes = 0;
	const parts = values.map((v) => splitNumber(v));
	for (const p of parts) {
		if (!p) continue;
		const ev = separatorEvidence(p.core);
		if (ev === 'dot') dotVotes++;
		else if (ev === 'comma') commaVotes++;
	}
	let decimal: DecimalSeparator = hints.decimal;
	if (dotVotes > commaVotes) decimal = '.';
	else if (commaVotes > dotVotes) decimal = ',';
	const numberAmbiguous = dotVotes === 0 && commaVotes === 0;
	if (dotVotes && commaVotes) {
		notes.push(
			`Numbers are written in mixed styles (${dotVotes} like "1,234.5", ${commaVotes} like "1.234,5"); using the more common one.`,
		);
	}

	let numOk = 0;
	let integers = 0;
	let leadingZeros = 0;
	let min = Infinity;
	let max = -Infinity;
	const units = new Map<string, number>();
	for (const p of parts) {
		if (!p) continue;
		const n = parseCore(p.core, decimal);
		if (n === null) continue;
		const v = p.negative ? -n : n;
		numOk++;
		if (Number.isInteger(v)) integers++;
		if (p.leadingZero) leadingZeros++;
		if (v < min) min = v;
		if (v > max) max = v;
		if (p.unit) units.set(p.unit, (units.get(p.unit) ?? 0) + 1);
	}
	let unit: string | undefined;
	if (units.size) {
		const [topUnit, topCount] = [...units.entries()].sort((a, b) => b[1] - a[1])[0];
		if (topCount >= numOk * 0.5) unit = topUnit;
	}

	// ---- date evidence
	let dmy = 0;
	let mdy = 0;
	for (const v of values) {
		const ev = dateOrderEvidence(v);
		if (ev === 'dmy') dmy++;
		else if (ev === 'mdy') mdy++;
	}
	let order: DateOrder = hints.dateOrder === 'ymd' ? 'dmy' : hints.dateOrder;
	if (dmy > mdy) order = 'dmy';
	else if (mdy > dmy) order = 'mdy';
	const dateAmbiguous = dmy === 0 && mdy === 0;
	if (dmy && mdy) {
		notes.push(
			`Dates mix day-first (${dmy}) and month-first (${mdy}) values; using ${order === 'dmy' ? 'day-first' : 'month-first'}. Some dates may be wrong.`,
		);
	}
	const yearName = YEAR_NAME.test(name);
	let dateOk = 0;
	let numericDateSeen = 0;
	for (const v of values) {
		if (parseDate(v, { order, allowYearOnly: yearName }) !== null) {
			dateOk++;
			if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/.test(v)) numericDateSeen++;
		}
	}

	// ---- boolean evidence
	let boolOk = 0;
	for (const v of values) if (parseBoolean(v) !== null) boolOk++;

	const total = values.length || 1;
	const fit = { number: numOk / total, date: dateOk / total, boolean: boolOk / total };

	const base = {
		fit,
		rows: raw.length,
		missing,
		distinct,
		distinctCapped: capped,
		samples,
		numberStyle: { decimal, ambiguous: numberAmbiguous },
		dateOrder: { order, ambiguous: dateAmbiguous || numericDateSeen === 0 },
		unit,
		yearLike: false,
		notes,
	};

	const decide = (inferredType: ColumnType, confidence: number, reason: string, extra: Partial<ColumnProfile> = {}): ColumnProfile => ({
		...base,
		inferredType,
		confidence,
		reason,
		...extra,
	});

	if (nonMissing === 0) {
		return decide('text', 0, raw.length ? 'Every cell in this column is empty.' : 'The file has no data rows.');
	}

	if (fit.boolean >= 0.95) {
		return decide('boolean', fit.boolean, `Values are yes/no style (${pct(fit.boolean)}).`);
	}

	const allInts = numOk > 0 && integers === numOk;

	if (fit.number >= FIT_THRESHOLD) {
		// Epoch timestamps (e.g. 1672531200000) are only treated as dates when the name says so.
		if (EPOCH_NAME.test(name) && allInts) {
			if (min >= 1e11 && max <= 4.2e12) {
				return decide('date', fit.number, 'Large whole numbers in a time column: read as timestamps in milliseconds.', {
					epoch: 'ms',
				});
			}
			if (min >= 1e8 && max <= 4.2e9) {
				return decide('date', fit.number, 'Large whole numbers in a time column: read as timestamps in seconds.', {
					epoch: 's',
				});
			}
		}
		if (yearName && allInts && min >= 1000 && max <= 2999) {
			return decide('date', fit.number, 'Whole numbers that look like years in a year column.', { yearLike: true });
		}
		if (leadingZeros >= numOk * 0.2 && !unit) {
			return decide('id', fit.number, 'Numbers with leading zeros (like "00123") look like codes, so they are kept as text.');
		}
		if (ID_NAME.test(name) && allInts && !unit && distinct >= nonMissing * 0.9) {
			return decide('id', fit.number, 'Unique whole numbers in an ID-like column; treated as identifiers, not quantities.');
		}
		const style = numberAmbiguous ? '' : decimal === ',' ? ' (comma as decimal separator)' : '';
		return decide(
			'number',
			fit.number,
			fit.number === 1 ? `All values are numbers${style}.` : `${pct(fit.number)} of values are numbers${style}.`,
		);
	}

	if (fit.date >= FIT_THRESHOLD) {
		const orderText = base.dateOrder.ambiguous ? '' : order === 'dmy' ? ', day-first' : ', month-first';
		return decide('date', fit.date, `${fit.date === 1 ? 'All' : pct(fit.date) + ' of'} values are dates${orderText}.`);
	}

	// ---- not numeric/date: id, text or category
	if (fit.number >= 0.3) {
		notes.push(
			`${pct(fit.number)} of values look like numbers. Set the type to Number to chart them (other values will be left blank).`,
		);
	} else if (fit.date >= 0.3) {
		notes.push(`${pct(fit.date)} of values look like dates. Set the type to Date to use them (other values will be left blank).`);
	}

	let totalLen = 0;
	let withSpace = 0;
	let codeLike = 0;
	for (const v of values) {
		totalLen += v.length;
		if (/\s/.test(v)) withSpace++;
		if (/^[A-Za-z0-9_\-.:#/]+$/.test(v) && /\d/.test(v)) codeLike++;
	}
	const avgLen = totalLen / total;
	const unique = distinct >= nonMissing;
	const distinctRatio = distinct / nonMissing;

	if (avgLen > 40 || (distinctRatio > 0.9 && withSpace / total > 0.8 && avgLen > 25)) {
		return decide('text', 1, 'Long, mostly unique text (like comments or descriptions).');
	}
	if ((ID_NAME.test(name) && distinctRatio >= 0.95) || (unique && nonMissing >= 10 && codeLike / total >= 0.9)) {
		return decide('id', 1, 'Unique codes or identifiers.');
	}
	const reason =
		distinct <= 1
			? 'Only one distinct value.'
			: `${distinct.toLocaleString('en-US')}${capped ? '+' : ''} distinct labels.`;
	return decide('category', 1, `Labels used to group rows: ${reason}`);
}

export function defaultSettings(profile: ColumnProfile): ColumnSettings {
	return {
		type: profile.inferredType,
		decimal: profile.numberStyle.decimal,
		dateOrder: profile.dateOrder.order,
		epoch: profile.epoch,
	};
}

/** Suggested default aggregation for a measure column. */
export function prefersMean(name: string, profile: ColumnProfile): boolean {
	return profile.unit === '%' || MEAN_NAME.test(name);
}
