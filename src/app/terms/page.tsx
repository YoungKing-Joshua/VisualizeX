import type { Metadata } from 'next';
import Link from 'next/link';
import { DraftNotice, LegalReview, PageHeader, Placeholder } from '@/components/site/Legal';

export const metadata: Metadata = {
	title: 'Terms of Use',
	description: 'The terms for using VisualizeX.',
};

export default function TermsPage() {
	return (
		<>
			<PageHeader title="Terms of Use" />
			<main className="mx-auto w-full max-w-3xl px-5 py-10">
				<DraftNotice updated="1 December 2026" />
				<div className="prose-vx">
					<h2>About these terms</h2>
					<p>
						These terms cover your use of the VisualizeX website, operated by <Placeholder>legal entity name</Placeholder>. Questions about them can be sent
						to <Placeholder>contact email</Placeholder>.
					</p>
					<LegalReview>
						<p>Confirm how users accept these terms, and the minimum age for using the service (currently <Placeholder>minimum age</Placeholder>).</p>
					</LegalReview>

					<h2>What VisualizeX does</h2>
					<ul>
						<li>
							It reads data files you open (currently CSV and other delimited text, Excel and OpenDocument spreadsheets, JSON and Parquet) and turns them into
							charts. Macros in spreadsheets are never run.
						</li>
						<li>
							Your files are processed in your browser and are not uploaded to us. See the <Link href="/privacy/">Privacy Policy</Link>.
						</li>
						<li>You can download charts as images (PNG, SVG) and download the numbers behind a chart as CSV.</li>
						<li>No account is needed. Accounts are not available yet; the waitlist only collects your interest.</li>
					</ul>

					<h2>Early development</h2>
					<p>
						VisualizeX is still being built. Features may change, and the service may be unavailable at times. VisualizeX detects column types and
						summarises data automatically. It explains what it did, but you should check charts before relying on them for important decisions.
					</p>

					<h2>Your data and your charts</h2>
					<LegalReview>
						<p>
							State who owns the data people open and the charts they create, and confirm that VisualizeX claims no rights over them. Add any rules
							about acceptable use.
						</p>
					</LegalReview>

					<h2>Warranties and liability</h2>
					<LegalReview>
						<p>Disclaimer of warranties and limitation of liability, to be written by a lawyer.</p>
					</LegalReview>

					<h2>Governing law</h2>
					<LegalReview>
						<p>These terms are intended to be governed by the laws of Ghana. A lawyer should confirm the final wording, including where disputes are heard.</p>
					</LegalReview>

					<h2>Changes</h2>
					<p>If these terms change, we will update this page and the date at the top.</p>
				</div>
			</main>
		</>
	);
}
