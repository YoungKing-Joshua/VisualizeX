import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/site/Legal';

export const metadata: Metadata = {
	title: 'About',
	description: 'VisualizeX turns a table of data into a clear, correct chart, and explains itself when it can’t.',
};

const STEPS = [
	{
		n: 1,
		title: 'Upload',
		body: 'Drop in a CSV, Excel, OpenDocument, JSON or Parquet file. Messy is fine: currency symbols, European decimals, odd encodings, title rows above the header, merged cells and nested JSON are all handled.',
	},
	{
		n: 2,
		title: 'Review columns',
		body: 'VisualizeX works out whether each column holds numbers, dates, categories, yes/no values, IDs or free text, and tells you why. If a guess is wrong, change it.',
	},
	{
		n: 3,
		title: 'Build and export',
		body: 'Start from a suggested chart, adjust it, then download it as PNG or SVG, or download the numbers behind it.',
	},
];

const PRINCIPLES = [
	{ title: 'It never fails silently', body: 'If something can’t be charted, you see exactly why and what to do about it. Never a blank chart.' },
	{ title: 'Your data stays with you', body: 'Files are read in your browser. Nothing is uploaded, stored or shared.' },
	{ title: 'Only sensible choices', body: 'Each part of a chart only offers columns that make sense there, so a text column never ends up on a numeric axis.' },
	{ title: 'Honest numbers', body: 'Values that can’t be read are counted and shown, not quietly turned into zeros.' },
];

export default function AboutPage() {
	return (
		<>
			<PageHeader title="About VisualizeX" lead="Give it almost any table of data and it will not silently fail." />
			<main className="mx-auto w-full max-w-4xl px-5 py-12">
				<section className="prose-vx max-w-3xl">
					<p className="text-lg">
						VisualizeX turns a table of data into a clear, correct chart. It is built for analysts, students, teachers and anyone with a spreadsheet and
						a question, with no setup, no account and no instructions needed.
					</p>
					<p>
						It started as a student portfolio project that often failed: axes that didn&apos;t appear, numbers treated as text, charts that never rendered.
						VisualizeX is the rebuild, designed around one promise: you always get a chart or a clear explanation.
					</p>
				</section>

				<section aria-labelledby="how-h" className="mt-12">
					<h2 id="how-h" className="text-2xl font-bold text-brand-dark">
						How it works
					</h2>
					<ol className="mt-5 grid gap-4 sm:grid-cols-3">
						{STEPS.map((s) => (
							<li key={s.n} className="panel p-5">
								<span className="grid size-8 place-items-center rounded-full bg-brand-dark text-sm font-bold text-white" aria-hidden="true">
									{s.n}
								</span>
								<h3 className="mt-3 font-bold text-ink">{s.title}</h3>
								<p className="mt-1 text-sm text-muted">{s.body}</p>
							</li>
						))}
					</ol>
				</section>

				<section aria-labelledby="principles-h" className="mt-12">
					<h2 id="principles-h" className="text-2xl font-bold text-brand-dark">
						What we care about
					</h2>
					<ul className="mt-5 grid gap-4 sm:grid-cols-2">
						{PRINCIPLES.map((p) => (
							<li key={p.title} className="rounded-lg border-l-4 border-brand bg-canvas px-5 py-4">
								<h3 className="font-bold text-ink">{p.title}</h3>
								<p className="mt-1 text-sm text-muted">{p.body}</p>
							</li>
						))}
					</ul>
				</section>

				<section aria-labelledby="status-h" className="prose-vx mt-12 max-w-3xl">
					<h2 id="status-h">Where it&apos;s heading</h2>
					<p>
						VisualizeX is in active development. Today it reads CSV and other delimited text, Excel and OpenDocument workbooks (with a sheet picker),
						JSON and Parquet, and handles files with millions of rows in the browser. Charts of large data say plainly when they show a summary or a
						sample.
					</p>
					<p>
						Want to hear when accounts open? <Link href="/signup/">Join the waitlist</Link>.
					</p>
				</section>

				<div className="mt-10">
					<Link href="/visualize/" className="btn-primary min-h-12 px-6 text-base">
						Try it with your data
					</Link>
				</div>
			</main>
		</>
	);
}
