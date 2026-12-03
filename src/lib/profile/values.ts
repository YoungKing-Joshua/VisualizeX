/**
 * Single-value readers: missing tokens, numbers, dates and booleans.
 * They are deliberately strict: a value either clearly is a number/date or it
 * is not. Column-level decisions (which decimal separator, which day/month
 * order) are made by the profiler from evidence across many values.
 */

import type { DateOrder, DecimalSeparator } from '@/lib/table/types';

// ---------------------------------------------------------------- missing

const MISSING_TOKENS = new Set([
	'',
	'na',
	'n/a',
	'n.a.',
	'n.a',
	'nan',
	'null',
	'none',
	'nil',
	'-',
	'--',
	'—',
	'–',
	'?',
	'.',
	'#n/a',
	'missing',
	'undefined',
	'unknown',
	'not available',
	'#div/0!',
	'#value!',
	'#ref!',
	'#name?',
	'#num!',
	'#null!',
]);

export function isMissing(s: string | undefined | null): boolean {
	if (s == null) return true;
	if (s.length === 0) return true;
	if (s.length > 20) return false;
	// Fast exit: no missing token starts with a digit (the common case in large numeric columns).
	const c0 = s.charCodeAt(0);
	if (c0 >= 48 && c0 <= 57) return false;
	return MISSING_TOKENS.has(s.trim().toLowerCase());
}

// ---------------------------------------------------------------- numbers

const CURRENCY_PREFIX =
	/^(?:GH₵|GH¢|GHS|USD|EUR|GBP|NGN|KES|ZAR|INR|JPY|CNY|CAD|AUD|CHF|NZD|US\$|R\$|C\$|A\$|NZ\$|HK\$|S\$|\$|€|£|¥|₹|₦|₵|¢|₩|₽|₺|₪|฿|₱|R(?=\s?\d))\s?/;
const CURRENCY_SUFFIX = /\s?(?:GHS|USD|EUR|GBP|NGN|KES|ZAR|INR|JPY|CNY|CAD|AUD|CHF|NZD|€|£|¥|₹|₦|₵|¢|₩|₽|₺|₪|฿|₱|\$|kr|zł|Kč)$/;
const SPACES = /[\s   ']/g;
const CORE_CHARS = /^[0-9.,\s   ']*[0-9][0-9.,\s   ']*(?:[eE][+-]?\d+)?$/;

export interface NumberParts {
	/** Digits and separators only (no sign, currency or percent). */
	core: string;
	negative: boolean;
	unit?: string;
	/** Integer part has a leading zero, e.g. "007" (suggests a code, not a quantity). */
	leadingZero: boolean;
}

/** Strip sign, parentheses, currency and percent. Returns null if what remains is not numeric-looking. */
export function splitNumber(input: string): NumberParts | null {
	let s = input.trim();
	if (s.length === 0 || s.length > 40) return null;
	let negative = false;
	let unit: string | undefined;

	if (s.startsWith('(') && s.endsWith(')')) {
		negative = true;
		s = s.slice(1, -1).trim();
	}
	const takeSign = () => {
		const c = s[0];
		if (c === '-' || c === '−' || c === '+') {
			if (c !== '+') negative = !negative;
			s = s.slice(1).trimStart();
			return true;
		}
		return false;
	};
	takeSign();
	const pre = CURRENCY_PREFIX.exec(s);
	if (pre) {
		unit = pre[0].trim();
		s = s.slice(pre[0].length);
		takeSign();
	}
	if (s.endsWith('%')) {
		unit = '%';
		s = s.slice(0, -1).trimEnd();
	} else {
		const suf = CURRENCY_SUFFIX.exec(s);
		if (suf) {
			unit = suf[0].trim();
			s = s.slice(0, s.length - suf[0].length);
		}
	}
	if (s.endsWith('-')) {
		// trailing minus, e.g. accounting exports "125-"
		negative = !negative;
		s = s.slice(0, -1);
	}
	if (!CORE_CHARS.test(s)) return null;
	const leadingZero = /^0\d/.test(s.replace(SPACES, ''));
	return { core: s, negative, unit, leadingZero };
}

/**
 * Which decimal separator does this one value imply?
 * 'dot' = "1,234.5" style, 'comma' = "1.234,5" style, null = no evidence.
 */
export function separatorEvidence(core: string): 'dot' | 'comma' | null {
	const s = core.replace(SPACES, '').replace(/[eE][+-]?\d+$/, '');
	const dots = (s.match(/\./g) || []).length;
	const commas = (s.match(/,/g) || []).length;
	if (dots && commas) return s.lastIndexOf('.') > s.lastIndexOf(',') ? 'dot' : 'comma';
	if (dots > 1) return 'comma';
	if (commas > 1) return 'dot';
	if (dots === 1 || commas === 1) {
		const sep = dots ? '.' : ',';
		const [intPart, frac] = s.split(sep);
		if (frac.length !== 3 || intPart === '' || intPart === '0' || intPart === '-0') {
			return dots ? 'dot' : 'comma';
		}
		return null; // "1,234" / "1.234": genuinely ambiguous
	}
	return null;
}

const GROUP_WESTERN: Record<DecimalSeparator, RegExp> = {
	'.': /^\d{1,3}(?:,\d{3})+$/,
	',': /^\d{1,3}(?:\.\d{3})+$/,
};
const GROUP_INDIAN = /^\d{1,2}(?:,\d{2})*,\d{3}$/;

/** Parse the numeric core with a known decimal separator. */
export function parseCore(core: string, decimal: DecimalSeparator): number | null {
	let s = core.replace(SPACES, '');
	let exp = '';
	const e = /[eE][+-]?\d+$/.exec(s);
	if (e) {
		exp = e[0];
		s = s.slice(0, -exp.length);
	}
	const group = decimal === '.' ? ',' : '.';
	const parts = s.split(decimal);
	if (parts.length > 2) return null;
	let [intPart] = parts;
	const frac = parts[1] ?? '';
	if (intPart.includes(group)) {
		if (GROUP_WESTERN[decimal].test(intPart) || (decimal === '.' && GROUP_INDIAN.test(intPart))) {
			intPart = intPart.split(group).join('');
		} else {
			return null;
		}
	}
	if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac)) return null;
	if (intPart === '' && frac === '') return null;
	const n = Number(`${intPart || '0'}.${frac || '0'}${exp}`);
	return Number.isFinite(n) ? n : null;
}

// Plain numbers ("42", "-3.5", "0.125") skip the full messy-format path; results are identical.
const PLAIN_DOT = /^-?\d+(?:\.\d+)?$/;
const PLAIN_COMMA = /^-?\d+(?:,\d+)?$/;

export function parseNumber(input: string, decimal: DecimalSeparator = '.'): number | null {
	if (decimal === '.' ? PLAIN_DOT.test(input) : PLAIN_COMMA.test(input) && !/^-?\d{1,3},\d{3}$/.test(input)) {
		const n = Number(decimal === '.' ? input : input.replace(',', '.'));
		if (Number.isFinite(n)) return n;
	}
	const parts = splitNumber(input);
	if (!parts) return null;
	const n = parseCore(parts.core, decimal);
	if (n === null) return null;
	return parts.negative ? -n : n;
}

// ---------------------------------------------------------------- booleans

const TRUE_TOKENS = new Set(['true', 'yes', 'y', 't', 'on']);
const FALSE_TOKENS = new Set(['false', 'no', 'n', 'f', 'off']);

export function parseBoolean(input: string, allowDigits = false): 0 | 1 | null {
	const s = input.trim().toLowerCase();
	if (TRUE_TOKENS.has(s)) return 1;
	if (FALSE_TOKENS.has(s)) return 0;
	if (allowDigits) {
		if (s === '1') return 1;
		if (s === '0') return 0;
	}
	return null;
}

// ---------------------------------------------------------------- dates

const MONTHS: Record<string, number> = {};
[
	['jan', 'january'],
	['feb', 'february'],
	['mar', 'march'],
	['apr', 'april'],
	['may', 'may'],
	['jun', 'june'],
	['jul', 'july'],
	['aug', 'august'],
	['sep', 'september', 'sept'],
	['oct', 'october'],
	['nov', 'november'],
	['dec', 'december'],
].forEach((names, i) => names.forEach((n) => (MONTHS[n] = i + 1)));

const TIME = String.raw`(?:[T\s,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*([ap]\.?m\.?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?)?`;
const RE_ISO = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${TIME}$`, 'i');
const RE_YM = /^(\d{4})[-/.](\d{1,2})$/;
const RE_NUMERIC = new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})${TIME}$`, 'i');
const RE_MY = /^(\d{1,2})[-/.](\d{4})$/;
const RE_D_MON_Y = new RegExp(
	String.raw`^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]+([a-z]{3,9})\.?,?[\s\-/.]+(\d{4}|\d{2})${TIME}$`,
	'i',
);
const RE_MON_D_Y = new RegExp(
	String.raw`^([a-z]{3,9})\.?[\s\-/.]+(\d{1,2})(?:st|nd|rd|th)?,?[\s\-/.]+(\d{4}|\d{2})${TIME}$`,
	'i',
);
const RE_MON_Y = /^([a-z]{3,9})\.?[\s\-/.,]+(\d{4})$/i;
const RE_Y_MON_D = /^(\d{4})[\s\-/.]+([a-z]{3,9})\.?[\s\-/.]+(\d{1,2})$/i;
const RE_WEEKDAY = /^(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\.?,?\s+/i;
const RE_YEAR = /^(\d{4})$/;

function fullYear(y: string): number {
	const n = Number(y);
	if (y.length === 2) return n < 70 ? 2000 + n : 1900 + n;
	return n;
}

function build(
	year: number,
	month: number,
	day: number,
	m: RegExpExecArray | null,
	timeIdx: number,
): number | null {
	if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
	let h = 0,
		mi = 0,
		sec = 0,
		ms = 0,
		offsetMin = 0;
	if (m && m[timeIdx] !== undefined) {
		h = Number(m[timeIdx]);
		mi = Number(m[timeIdx + 1]);
		sec = m[timeIdx + 2] ? Number(m[timeIdx + 2]) : 0;
		ms = m[timeIdx + 3] ? Math.round(Number(`0.${m[timeIdx + 3]}`) * 1000) : 0;
		const ampm = m[timeIdx + 4]?.toLowerCase().replace(/\./g, '');
		if (ampm) {
			if (h < 1 || h > 12) return null;
			if (ampm === 'pm' && h !== 12) h += 12;
			if (ampm === 'am' && h === 12) h = 0;
		}
		if (h > 23 || mi > 59 || sec > 60) return null;
		const tz = m[timeIdx + 5];
		if (tz && /^[+-]/.test(tz)) {
			const sign = tz[0] === '-' ? -1 : 1;
			const digits = tz.slice(1).replace(':', '');
			offsetMin = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2)));
		}
	}
	const t = Date.UTC(year, month - 1, day, h, mi, sec, ms);
	const d = new Date(t);
	if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
	return t - offsetMin * 60000;
}

/**
 * Evidence for day/month order from a numeric date like 13/04/2023.
 * Returns the order this value proves, or null if it fits both (or is not such a date).
 */
export function dateOrderEvidence(input: string): 'dmy' | 'mdy' | null {
	const m = RE_NUMERIC.exec(input.trim());
	if (!m) return null;
	const a = Number(m[1]);
	const b = Number(m[2]);
	if (a > 12 && b <= 12) return 'dmy';
	if (b > 12 && a <= 12) return 'mdy';
	return null;
}

export interface DateParseOptions {
	order: DateOrder;
	/** Accept a bare 4-digit year ("2021") as 1 January of that year. */
	allowYearOnly?: boolean;
}

const d2 = (s: string, i: number) => {
	const a = s.charCodeAt(i) - 48;
	const b = s.charCodeAt(i + 1) - 48;
	return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : -1;
};

/**
 * Fast path for ISO 8601 dates/times, the dominant format in large exports.
 * Returns undefined when the string is not plain ISO, so the caller falls back
 * to the general parser (results are identical where both apply).
 */
function parseIsoFast(s: string): number | null | undefined {
	const n = s.length;
	if (n < 10 || s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45) return undefined; // "-"
	const y = d2(s, 0) * 100 + d2(s, 2);
	const mo = d2(s, 5);
	const d = d2(s, 8);
	if (d2(s, 0) < 0 || d2(s, 2) < 0 || mo < 0 || d < 0) return undefined;
	if (n === 10) return build(y, mo, d, null, 0);
	const sep = s.charCodeAt(10);
	if ((sep !== 84 && sep !== 32) || n < 16 || s.charCodeAt(13) !== 58) return undefined; // "T" or " ", ":"
	const h = d2(s, 11);
	const mi = d2(s, 14);
	if (h < 0 || mi < 0) return undefined;
	let i = 16;
	let sec = 0;
	let ms = 0;
	if (s.charCodeAt(i) === 58) {
		sec = d2(s, i + 1);
		if (sec < 0) return undefined;
		i += 3;
		if (s.charCodeAt(i) === 46) {
			let j = i + 1;
			let frac = '';
			while (j < n && s.charCodeAt(j) >= 48 && s.charCodeAt(j) <= 57) frac += s[j++];
			if (!frac || frac.length > 9) return undefined;
			ms = Math.round(Number(`0.${frac}`) * 1000);
			i = j;
		}
	}
	let offsetMin = 0;
	if (i < n) {
		const rest = s.slice(i);
		if (rest === 'Z') offsetMin = 0;
		else {
			const m = /^([+-])(\d{2}):?(\d{2})$/.exec(rest);
			if (!m) return undefined;
			offsetMin = (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
		}
	}
	if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 60) return null;
	const t = Date.UTC(y, mo - 1, d, h, mi, sec, ms);
	const dt = new Date(t);
	if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
	return t - offsetMin * 60000;
}

/** Parse a date/time string to epoch milliseconds (UTC wall-clock). */
export function parseDate(input: string, opts: DateParseOptions): number | null {
	const fast = parseIsoFast(input);
	if (fast !== undefined) return fast;
	return parseDateGeneral(input, opts);
}

/** The general (regex) date parser, without the ISO fast path. Exported for equivalence tests. */
export function parseDateGeneral(input: string, opts: DateParseOptions): number | null {
	let s = input.trim();
	if (s.length < 4 || s.length > 64) return null;
	s = s.replace(RE_WEEKDAY, '');
	let m: RegExpExecArray | null;

	if ((m = RE_ISO.exec(s))) return build(Number(m[1]), Number(m[2]), Number(m[3]), m, 4);
	if ((m = RE_NUMERIC.exec(s))) {
		const a = Number(m[1]);
		const b = Number(m[2]);
		const y = fullYear(m[3]);
		let day: number, month: number;
		if (opts.order === 'mdy') {
			month = a;
			day = b;
		} else {
			day = a;
			month = b;
		}
		return build(y, month, day, m, 4);
	}
	if ((m = RE_D_MON_Y.exec(s))) {
		const month = MONTHS[m[2].toLowerCase()];
		return month ? build(fullYear(m[3]), month, Number(m[1]), m, 4) : null;
	}
	if ((m = RE_MON_D_Y.exec(s))) {
		const month = MONTHS[m[1].toLowerCase()];
		return month ? build(fullYear(m[3]), month, Number(m[2]), m, 4) : null;
	}
	if ((m = RE_Y_MON_D.exec(s))) {
		const month = MONTHS[m[2].toLowerCase()];
		return month ? build(Number(m[1]), month, Number(m[3]), null, 0) : null;
	}
	if ((m = RE_MON_Y.exec(s))) {
		const month = MONTHS[m[1].toLowerCase()];
		return month ? build(Number(m[2]), month, 1, null, 0) : null;
	}
	if ((m = RE_YM.exec(s))) return build(Number(m[1]), Number(m[2]), 1, null, 0);
	if ((m = RE_MY.exec(s))) return build(Number(m[2]), Number(m[1]), 1, null, 0);
	if (opts.allowYearOnly && (m = RE_YEAR.exec(s))) return build(Number(m[1]), 1, 1, null, 0);
	return null;
}

/** Does the value carry a time of day (not just a date)? */
export function hasTimeComponent(input: string): boolean {
	return /\d{1,2}:\d{2}/.test(input);
}
