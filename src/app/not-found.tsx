import Link from 'next/link';

export default function NotFound() {
	return (
		<main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 py-20 text-center">
			<p className="eyebrow">404</p>
			<h1 className="mt-2 text-3xl font-bold text-ink">Page not found</h1>
			<p className="mt-2 text-muted">That page doesn&apos;t exist, or it has moved.</p>
			<div className="mt-6 flex gap-3">
				<Link href="/" className="btn-secondary">
					Homepage
				</Link>
				<Link href="/visualize/" className="btn-primary">
					Open the visualizer
				</Link>
			</div>
		</main>
	);
}
