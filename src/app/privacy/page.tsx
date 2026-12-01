import type { Metadata } from 'next';
import Link from 'next/link';
import { DraftNotice, LegalReview, PageHeader, Placeholder } from '@/components/site/Legal';

export const metadata: Metadata = {
	title: 'Privacy Policy',
	description: 'How VisualizeX handles your data: files stay in your browser; waitlist details go to our sign-up service.',
};

export default function PrivacyPage() {
	return (
		<>
			<PageHeader title="Privacy Policy" lead="The short version: the files you chart never leave your device." />
			<main className="mx-auto w-full max-w-3xl px-5 py-10">
				<DraftNotice updated="1 December 2026" />
				<div className="prose-vx">
					<h2>Who we are</h2>
					<p>
						VisualizeX is operated by <Placeholder>legal entity name</Placeholder>, based in Ghana. You can contact us about privacy at{' '}
						<Placeholder>contact email</Placeholder>.
					</p>

					<h2>The files you chart</h2>
					<p>When you open a file in the visualizer:</p>
					<ul>
						<li>The file is read and processed entirely inside your web browser, on your device.</li>
						<li>It is not uploaded to VisualizeX or to anyone else. No part of its contents is sent over the internet.</li>
						<li>Nothing from the file is saved. Closing or reloading the page removes it from memory.</li>
						<li>Charts and data you export are downloaded straight to your device.</li>
					</ul>
					<p>Because we never receive your files, we cannot see, store, recover or share them.</p>

					<h2>The waitlist</h2>
					<p>If you join the waitlist, the details you enter are sent to the sign-up service we use to manage the list:</p>
					<ul>
						<li>your first name and, if you give it, your last name;</li>
						<li>your email address;</li>
						<li>the career fields you tick, if any.</li>
					</ul>
					<p>
						We use these details only to tell you when VisualizeX accounts open. The service is <Placeholder>name of the sign-up service</Placeholder>, and
						it processes them under its own privacy policy. You can ask us to remove you from the list at any time by writing to{' '}
						<Placeholder>contact email</Placeholder>.
					</p>
					<LegalReview>
						<p>
							To be written or confirmed: how long waitlist details are kept; the legal basis for collecting them; transfers outside Ghana if the
							sign-up service stores data abroad; and obligations under Ghana&apos;s Data Protection Act, 2012 (Act 843), including whether registration
							with the Data Protection Commission is required.
						</p>
					</LegalReview>

					<h2>Cookies, analytics and tracking</h2>
					<p>
						VisualizeX does not use cookies, analytics, advertising or tracking scripts. The site&apos;s fonts and code are served from the same place as
						the site itself, not from third-party networks.
					</p>

					<h2>Technical data from hosting</h2>
					<LegalReview>
						<p>
							The company that hosts the website may automatically record standard technical information when pages are requested (such as IP
							address, browser type and time of request). The hosting provider has not been chosen yet. Describe its logging and retention here
							once it is.
						</p>
					</LegalReview>

					<h2>Children</h2>
					<p>
						The waitlist is not intended for people under <Placeholder>minimum age</Placeholder>.
					</p>

					<h2>Your rights</h2>
					<LegalReview>
						<p>Describe the rights people have over their personal data (for example access, correction and deletion) and how to exercise them.</p>
					</LegalReview>

					<h2>Changes</h2>
					<p>If this policy changes, we will update this page and the date at the top.</p>

					<p className="mt-10">
						See also our <Link href="/terms/">Terms of Use</Link>.
					</p>
				</div>
			</main>
		</>
	);
}
