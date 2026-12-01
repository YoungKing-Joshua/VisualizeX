'use client';

import Link from 'next/link';
import { useState } from 'react';
import { site } from '@/config/site';

const FIELDS = ['Student', 'Developer', 'Researcher', 'Entrepreneur'];

type Status = { kind: 'idle' } | { kind: 'sending' } | { kind: 'done' } | { kind: 'error'; message: string };

export function WaitlistForm({ endpoint = site.waitlistEndpoint }: { endpoint?: string }) {
	const [status, setStatus] = useState<Status>({ kind: 'idle' });
	const open = endpoint.trim().length > 0;

	if (status.kind === 'done') {
		return (
			<div className="form-body" role="status" data-testid="waitlist-done">
				<h4 className="intro-text">Thank you, you&apos;re on the list.</h4>
				<p>We&apos;ll email you when accounts open.</p>
			</div>
		);
	}

	return (
		<form
			className="form-body"
			noValidate={false}
			onSubmit={async (e) => {
				e.preventDefault();
				if (!open) return;
				const form = new FormData(e.currentTarget);
				const payload = {
					firstName: String(form.get('firstName') ?? '').trim(),
					lastName: String(form.get('lastName') ?? '').trim(),
					email: String(form.get('email') ?? '').trim(),
					careerFields: form.getAll('careerField').map(String),
				};
				setStatus({ kind: 'sending' });
				try {
					const res = await fetch(endpoint, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
						body: JSON.stringify(payload),
					});
					if (!res.ok) throw new Error(`The sign-up service answered with an error (${res.status}).`);
					setStatus({ kind: 'done' });
				} catch (err) {
					setStatus({
						kind: 'error',
						message: `${err instanceof Error ? err.message : 'Could not reach the sign-up service.'} Your details were not saved; please try again later.`,
					});
				}
			}}
		>
			{!open && (
				<div className="alert alert-warning text-start" role="note" data-testid="waitlist-closed">
					<strong>The waitlist isn&apos;t open yet.</strong> Sign-ups are not being collected at the moment, so this form is switched off. You can
					already use the <Link href="/visualize/">visualizer</Link> without an account.
				</div>
			)}

			<fieldset disabled={!open || status.kind === 'sending'}>
				<h4 className="intro-text">
					<span style={{ textDecoration: 'underline' }}>Let&apos;s start with the basic information</span>
				</h4>
				<div className="form-group-container text-start">
					<div className="mb-3">
						<label className="label-text form-label" htmlFor="firstName">
							First Name <small>(required)</small>
						</label>
						<input name="firstName" id="firstName" type="text" className="form-control" placeholder="Enter your first name" autoComplete="given-name" required />
					</div>
					<div className="mb-3">
						<label className="label-text form-label" htmlFor="lastName">
							Last Name
						</label>
						<input name="lastName" id="lastName" type="text" className="form-control" placeholder="Enter your family name" autoComplete="family-name" />
					</div>
					<div className="mb-3">
						<label className="label-text form-label" htmlFor="email">
							Email <small>(required)</small>
						</label>
						<input name="email" id="email" type="email" className="form-control" placeholder="Enter your email" autoComplete="email" required />
					</div>
				</div>

				<fieldset>
					<legend className="intro-text h4">
						What is your career field? <small>(tick any that apply)</small>
					</legend>
					<div className="d-flex flex-wrap justify-content-center gap-4 my-3">
						{FIELDS.map((f) => (
							<div className="form-check choice" key={f}>
								<input className="form-check-input visx-checkbox" type="checkbox" name="careerField" value={f} id={`career-${f}`} />
								<label className="form-check-label" htmlFor={`career-${f}`}>
									{f}
								</label>
							</div>
						))}
					</div>
				</fieldset>

				{status.kind === 'error' && (
					<div className="alert alert-danger text-start" role="alert">
						{status.message}
					</div>
				)}

				<div className="form-group-btn">
					<button type="submit" className="btn submit-btn">
						{status.kind === 'sending' ? 'Sending…' : 'Join the waitlist'}
					</button>
				</div>
				<p className="small text-muted mt-2">
					We only use your details to tell you when VisualizeX accounts open. See our <Link href="/privacy/">privacy policy</Link>.
				</p>
			</fieldset>
		</form>
	);
}
