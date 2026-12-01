// Generates the edge-case fixtures in test-data/fixtures/ (committed) and an optional
// large file in test-data/generated/ (git-ignored):
//   node scripts/make-fixtures.mjs           -> fixtures
//   node scripts/make-fixtures.mjs --large   -> also a ~500k-row file for scale checks
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', 'test-data');
const dir = join(root, 'fixtures');
mkdirSync(dir, { recursive: true });

const write = (name, content) => writeFileSync(join(dir, name), content);
const lines = (...ls) => ls.join('\n') + '\n';

// Windows-1252 encoder for the characters we use.
const CP1252 = { '€': 0x80, '’': 0x92, 'é': 0xe9, 'è': 0xe8, 'ã': 0xe3, 'ç': 0xe7, 'ü': 0xfc, 'ö': 0xf6, 'ñ': 0xf1, 'É': 0xc9, 'ô': 0xf4 };
const cp1252 = (s) =>
	Buffer.from(
		[...s].map((c) => {
			if (c.charCodeAt(0) < 0x80) return c.charCodeAt(0);
			if (CP1252[c] === undefined) throw new Error(`no cp1252 mapping for ${c}`);
			return CP1252[c];
		}),
	);

// 1. clean baseline
const regions = ['North', 'South', 'East', 'West'];
const products = ['Widget', 'Gadget', 'Gizmo'];
let rows = ['date,region,product,units,revenue'];
for (let d = 0; d < 90; d++) {
	const date = new Date(Date.UTC(2024, 0, 1 + d)).toISOString().slice(0, 10);
	for (let r = 0; r < 2; r++) {
		const region = regions[(d + r) % 4];
		const product = products[(d * 7 + r) % 3];
		const units = 5 + ((d * 13 + r * 7) % 40);
		rows.push(`${date},${region},${product},${units},${(units * 12.5).toFixed(2)}`);
	}
}
write('01-clean-sales.csv', rows.join('\n') + '\n');

// 2. messy numbers: currency, thousands, parentheses negatives, %, N/A tokens, junk
write(
	'02-messy-numbers.csv',
	lines(
		'Store,Revenue,Change,Margin %,Staff',
		'Accra Central,"$1,234.50",(200),12.5%,14',
		'Kumasi,"$2,050.00",350,9%,N/A',
		'Tamale,$980.25,-75,,8',
		'Cape Coast,"$12,400",1 200,15.25%,22',
		'Takoradi,n/a,"(1,050)",7%,approx 10',
		'Ho,"$3,310.10",+90,11%,9',
		'Sunyani,$0.99,0,-,6',
	),
);

// 3. European: semicolon delimiter, comma decimals, dot thousands, dd.mm.yyyy, Windows-1252
writeFileSync(
	join(dir, '03-european-semicolon-cp1252.csv'),
	cp1252(
		lines(
			'Ville;Date;Température;Ventes €;Part',
			'Paris;01.02.2024;3,5;1.234,50;12,5%',
			'Lyon;15.02.2024;6,25;980,00;8%',
			'Marseille;29.02.2024;11,0;2.410,75;15,25%',
			'Nantes;13.03.2024;12,75;450,10;3,5%',
			'Besançon;31.03.2024;-1,5;12.000,00;40%',
			'Zürich;02.04.2024;4,0;7.500,40;21%',
		),
	),
);

// 4. UTF-8 with BOM, CRLF line endings
write('04-utf8-bom-crlf.csv', '﻿' + ['id,name,score', '1,Ama,88', '2,Kofi,92.5', '3,Esi,79', '4,Yaw,85'].join('\r\n') + '\r\n');

// 5. UTF-16 LE with BOM, tab-delimited (Excel "Unicode text")
{
	const text = ['Country\tPopulation\tArea km²', 'Ghana\t33475870\t238535', 'Nigeria\t223804632\t923768', 'Côte d’Ivoire\t28873034\t322463', 'Togo\t9053799\t56785'].join('\r\n') + '\r\n';
	write('05-utf16le-tabs.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
}

// 6. mixed date formats in one column + an ambiguous column resolved by evidence
write(
	'06-mixed-dates.csv',
	lines(
		'event,when,us_style,amount',
		'Launch,2024-01-05,01/05/2024,100',
		'Review,"Jan 12, 2024",01/12/2024,250',
		'Audit,15/01/2024,01/15/2024,175',
		'Sync,20 Feb 2024,02/20/2024,90',
		'Retro,2024-03-01T09:30:00Z,03/01/2024,300',
		'Planning,March 8 2024,03/08/2024,120',
	),
);

// 7. duplicate / empty / whitespace headers
write(
	'07-duplicate-empty-headers.csv',
	lines(' Name ,,Value,Value, value ,Notes', 'a,1,10,100,1000,x', 'b,2,20,200,2000,y', 'c,3,30,300,3000,z'),
);

// 8. ragged rows, blank lines, quoted fields with commas/newlines/escaped quotes, trailing delimiters
write(
	'08-ragged-quoted.csv',
	'name,city,amount,comment\n' +
		'Ama,Accra,120,"Paid, on time"\n' +
		'\n' +
		'Kofi,Kumasi,80\n' +
		'Esi,"Cape Coast",95,"Said ""thanks""\nand left early"\n' +
		'Yaw,Tamale,60,ok,EXTRA\n' +
		',,,\n' +
		'Abena,Ho,140,\n' +
		'Kwame,Accra,110,"late"\n',
);

// 9. no header row
write('09-no-header.csv', lines('1,2.5,10', '2,3.1,12', '3,2.9,15', '4,3.8,11', '5,4.2,18', '6,4.0,21'));

// 10. title lines above header, notes and a Total row at the bottom
write(
	'10-preamble-footer.csv',
	lines(
		'Quarterly Sales Report',
		'Generated: 2024-04-02',
		'',
		'Quarter,Region,Sales,Target',
		'Q1,North,1200,1000',
		'Q1,South,950,1100',
		'Q2,North,1300,1150',
		'Q2,South,1010,1100',
		'Total,,4460,4350',
		'',
		'Source: internal finance system',
	),
);

// 11. only text: long free-text comments plus ids
write(
	'11-text-only.csv',
	lines(
		'ticket,comment',
		'T-1001,"The upload page froze when I chose a large file and nothing happened for a minute"',
		'T-1002,"Charts look great but I could not find how to change the axis labels on mobile"',
		'T-1003,"Please add Excel support because our finance team exports everything as xlsx"',
		'T-1004,"Dates from our system are day-first and they showed up in the wrong order"',
		'T-1005,"Export to PNG would make it much easier to paste charts into our reports"',
		'T-1006,"The pie chart had too many slices to read when I picked the customer column"',
		'T-1007,"Love the tool, the type detection got our currency column right first time"',
		'T-1008,"Could not tell which column was being used for the x axis after plotting"',
		'T-1009,"It would be nice to choose colours for each series instead of defaults"',
		'T-1010,"Loading a file with a semicolon delimiter worked perfectly, thank you"',
	),
);

// 12. empty file and header-only file
write('12-empty.csv', '');
write('13-header-only.csv', 'a,b,c\n');

// 14. single numeric column
write('14-single-column.csv', lines('reaction_time_ms', ...Array.from({ length: 200 }, (_, i) => String(Math.round(250 + 80 * Math.sin(i * 1.7) + (i % 13) * 6)))));

// 15. Excel workbook renamed to .csv (zip signature)
write('15-excel-renamed.csv', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]), Buffer.alloc(64, 0x00)]));

// 16. ids and codes: leading zeros, phone numbers, customer ids, booleans
write(
	'16-ids-codes-booleans.csv',
	lines(
		'customer_id,zip,phone,active,plan,spend',
		'1001,00501,024 123 4567,Yes,Basic,120.5',
		'1002,02134,020 555 0101,No,Pro,340',
		'1003,10001,027 888 1234,yes,Pro,295.75',
		'1004,07030,024 000 9999,no,Basic,80',
		'1005,30301,050 222 3333,Yes,Team,1200',
		'1006,00601,055 333 4444,Yes,Basic,60.25',
	),
);

// 17. epoch milliseconds like the legacy prototype's day_time column
{
	const start = Date.UTC(2023, 5, 1);
	const r = ['day_time,temperature,humidity'];
	for (let i = 0; i < 48; i++) r.push(`${start + i * 3600000},${(18 + 6 * Math.sin(i / 4)).toFixed(1)},${60 + (i % 10)}`);
	write('17-epoch-ms.csv', r.join('\n') + '\n');
}

// 18. year column + pipe delimiter + many categories
{
	const r = ['year|country|value'];
	const countries = Array.from({ length: 75 }, (_, i) => `Country ${String(i + 1).padStart(2, '0')}`);
	for (let y = 2015; y <= 2023; y++) for (const [i, c] of countries.entries()) r.push(`${y}|${c}|${(i * 37 + y * 3) % 500}`);
	write('18-years-pipe-many-categories.csv', r.join('\n') + '\n');
}

// 19. negative values (pie must refuse) and a column with one value
write('19-negatives.csv', lines('account,balance,currency', 'Cash,1500,GHS', 'Loan,-4000,GHS', 'Savings,2200,GHS', 'Card,-350,GHS'));

// 20. Excel's sep= hint line with a semicolon file using dot decimals
write('20-sep-hint.csv', lines('sep=;', 'item;price;qty', 'Pen;1.50;10', 'Book;12.99;2', 'Bag;45.00;1'));

console.log(`fixtures written to ${dir}`);

if (process.argv.includes('--large')) {
	const gdir = join(root, 'generated');
	mkdirSync(gdir, { recursive: true });
	const n = 500000;
	const parts = ['timestamp,sensor,reading,status'];
	const t0 = Date.UTC(2024, 0, 1);
	for (let i = 0; i < n; i++) {
		const t = new Date(t0 + i * 60000).toISOString().replace('.000Z', 'Z');
		parts.push(`${t},S${i % 20},${(50 + 10 * Math.sin(i / 500) + (i % 7)).toFixed(2)},${i % 97 === 0 ? 'ALERT' : 'OK'}`);
	}
	writeFileSync(join(gdir, 'large-500k.csv'), parts.join('\n') + '\n');
	console.log(`large file written to ${gdir}`);
}
