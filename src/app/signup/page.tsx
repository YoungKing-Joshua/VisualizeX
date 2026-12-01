import type { Metadata } from 'next';
import { WaitlistForm } from '@/components/site/WaitlistForm';

export const metadata: Metadata = {
	title: 'Join the waitlist',
	description: 'Get notified when VisualizeX accounts open.',
};

export default function SignupPage() {
	return (
		<main className="flex-1 bg-cover bg-center px-4 py-10 sm:px-[12%] sm:py-16" style={{ backgroundImage: "url('/images/hero-data-vis.jpg')" }}>
			<div className="mx-auto max-w-2xl overflow-hidden rounded-2xl bg-white/95 shadow-[var(--shadow-pop)] backdrop-blur">
				<div className="bg-brand-deep px-6 py-5 text-center">
					<h1 className="text-2xl font-bold text-white sm:text-3xl">Join the VisualizeX waitlist</h1>
					<p className="mt-1 text-sm text-white/90">Be the first to know when accounts open. The visualizer is free to use now, no account needed.</p>
				</div>
				<WaitlistForm />
			</div>
		</main>
	);
}
