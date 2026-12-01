import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'About' };

export default function AboutPage() {
	return (
		<>
			<header className="header-section">
				<h1 className="main-heading">About VisualizeX</h1>
			</header>
			<main className="content-page">
				<p className="draft-banner">Placeholder page. Fuller content is coming in the next update.</p>
				<p>
					VisualizeX turns a table of data into a clear, correct chart. Upload a file, check that each column was understood the way you meant
					it, pick a chart, and adjust it until it says what you need.
				</p>
				<p>
					It is built for analysts, students and anyone who has a spreadsheet and a question. The promise is simple: give it almost any table of
					data and it will not silently fail. If something can&apos;t be charted, VisualizeX tells you why and what to do about it.
				</p>
				<p>Your files are read in your own browser and are never uploaded.</p>
				<p>
					<Link href="/visualize/" className="btn btn-vx">
						Try it with your data
					</Link>
				</p>
			</main>
		</>
	);
}
