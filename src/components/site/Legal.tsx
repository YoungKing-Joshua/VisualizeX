/**
 * Visible markers for content that is not final. Every placeholder and legal-review
 * item is also listed in docs/legal-review.md so nothing is missed before launch.
 */

/** A value still to be supplied by the owner, e.g. the contact email. */
export function Placeholder({ children }: { children: React.ReactNode }) {
	return (
		<mark className="rounded bg-warn-wash px-1 font-semibold text-warn ring-1 ring-warn-line" data-placeholder>
			[{children}]
		</mark>
	);
}

/** A passage that must be written or approved by a lawyer before launch. */
export function LegalReview({ children }: { children: React.ReactNode }) {
	return (
		<div className="my-4 rounded-lg border-l-4 border-warn-line bg-warn-wash px-4 py-3 text-[0.95rem]" data-legal-review>
			<p className="mb-1 text-xs font-bold tracking-wide text-warn uppercase">Needs legal review</p>
			<div className="text-ink">{children}</div>
		</div>
	);
}

export function DraftNotice({ updated }: { updated: string }) {
	return (
		<div className="mb-8 rounded-lg border border-line bg-canvas px-4 py-3 text-sm text-muted">
			<strong className="text-ink">Draft, not yet in force.</strong> This page describes how VisualizeX works today. Highlighted items are
			still to be confirmed or written with a lawyer. Last updated {updated}.
		</div>
	);
}

export function PageHeader({ title, lead }: { title: string; lead?: string }) {
	return (
		<header className="bg-teal-strong px-4 py-10 text-center">
			<h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">{title}</h1>
			{lead && <p className="mx-auto mt-2 max-w-2xl text-white/95">{lead}</p>}
		</header>
	);
}
