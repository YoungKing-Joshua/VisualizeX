import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Terms of Use' };

export default function TermsPage() {
	return (
		<>
			<header className="header-section">
				<h1 className="main-heading">Terms of Use</h1>
			</header>
			<main className="content-page">
				<p className="draft-banner">
					<strong>Placeholder:</strong> the terms of use are being written and will be published here before accounts open.
				</p>
				<p>
					VisualizeX is in early development. It is provided as-is, and charts should be checked before they are relied on for important
					decisions.
				</p>
			</main>
		</>
	);
}
