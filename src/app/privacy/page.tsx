import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy Policy' };

export default function PrivacyPage() {
	return (
		<>
			<header className="header-section">
				<h1 className="main-heading">Privacy Policy</h1>
			</header>
			<main className="content-page">
				<p className="draft-banner">
					<strong>Draft:</strong> this page describes how the app currently works. It has not been reviewed as a legal document yet.
				</p>

				<h2>Your data files</h2>
				<p>
					Files you open in the visualizer are read and processed entirely inside your web browser. They are not uploaded to VisualizeX or to anyone
					else, and nothing from them is stored after you close or reload the page.
				</p>

				<h2>The waitlist</h2>
				<p>
					If you join the waitlist, the name, email address and career field you enter are sent to the sign-up service we use to manage the list.
					We use them only to tell you when accounts open. You can ask to be removed at any time.
				</p>

				<h2>Cookies and tracking</h2>
				<p>VisualizeX does not currently use cookies, analytics or advertising trackers.</p>
			</main>
		</>
	);
}
