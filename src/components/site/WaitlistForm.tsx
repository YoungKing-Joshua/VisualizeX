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
			<div className="px-6 py-10 text-center" role="status" data-testid="waitlist-done">
				<h2 className="text-xl font-bold text-brand-dark">Thank you, you&apos;re on the list.</h2>
				<p className="mt-2 text-muted">We&apos;ll email you when accounts open.</p>
				<Link href="/visualize/" className="btn-primary mt-6">
					Try the visualizer now
				</Link>
			</div>
		);
	}

	return (
		<form
			className="px-6 py-6 sm:px-8"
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
				<div className="mb-6 rounded-lg border border-warn-line bg-warn-wash px-4 py-3 text-sm" role="note" data-testid="waitlist-closed">
					<strong>The waitlist isn&apos;t open yet.</strong> Sign-ups are not being collected at the moment, so this form is switched off. You can already use
					the{' '}
					<Link href="/visualize/" className="font-semibold text-teal-strong underline underline-offset-2">
						visualizer
					</Link>{' '}
					without an account.
				</div>
			)}

			<fieldset disabled={!open || status.kind === 'sending'} className="grid gap-5 disabled:opacity-70">
				<legend className="mb-1 text-lg font-bold text-[#015958]">Let&apos;s start with the basic information</legend>
				<div className="grid gap-4 sm:grid-cols-2">
					<div>
						<label className="field-label text-brand-navy" htmlFor="firstName">
							First name <span className="font-normal text-muted">(required)</span>
						</label>
						<input name="firstName" id="firstName" type="text" className="input" autoComplete="given-name" required />
					</div>
					<div>
						<label className="field-label text-brand-navy" htmlFor="lastName">
							Last name
						</label>
						<input name="lastName" id="lastName" type="text" className="input" autoComplete="family-name" />
					</div>
				</div>
				<div>
					<label className="field-label text-brand-navy" htmlFor="email">
						Email <span className="font-normal text-muted">(required)</span>
					</label>
					<input name="email" id="email" type="email" className="input" autoComplete="email" required />
				</div>

				<fieldset>
					<legend className="field-label text-brand-navy">
						What is your career field? <span className="font-normal text-muted">(tick any that apply)</span>
					</legend>
					<div className="mt-1 flex flex-wrap gap-2">
						{FIELDS.map((f) => (
							<label key={f} className="flex items-center gap-2 rounded-full border border-line-strong px-3 py-1.5 text-sm has-[:checked]:border-teal-strong has-[:checked]:bg-teal-wash">
								<input type="checkbox" name="careerField" value={f} className="size-4 accent-[#055160]" />
								{f}
							</label>
						))}
					</div>
				</fieldset>

				{status.kind === 'error' && (
					<div className="rounded-lg border border-danger-line bg-danger-wash px-4 py-3 text-sm text-danger" role="alert">
						{status.message}
					</div>
				)}

				<div>
					<button type="submit" className="btn-primary min-h-12 w-full text-base sm:w-auto sm:px-8">
						{status.kind === 'sending' ? 'Sending…' : 'Join the waitlist'}
					</button>
					<p className="mt-3 text-xs text-muted">
						We only use your details to tell you when VisualizeX accounts open. See our{' '}
						<Link href="/privacy/" className="font-semibold text-teal-strong underline underline-offset-2">
							privacy policy
						</Link>
						.
					</p>
				</div>
			</fieldset>
		</form>
	);
}
