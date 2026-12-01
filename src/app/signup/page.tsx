import type { Metadata } from 'next';
import { WaitlistForm } from '@/components/site/WaitlistForm';
import '@/styles/signup.css';

export const metadata: Metadata = {
	title: 'Join the waitlist',
	description: 'Get notified when VisualizeX accounts open.',
};

export default function SignupPage() {
	return (
		<div className="signup">
			<section id="banner-page-container">
				<div className="signup-container">
					<div className="form-header">
						<h3 className="header-heading">Join the VisualizeX waitlist</h3>
					</div>
					<WaitlistForm />
				</div>
			</section>
		</div>
	);
}
