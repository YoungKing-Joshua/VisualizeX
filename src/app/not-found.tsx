import Link from 'next/link';

export default function NotFound() {
	return (
		<main className="content-page text-center">
			<h1 className="h3 mt-4">Page not found</h1>
			<p>That page doesn&apos;t exist.</p>
			<p>
				<Link href="/" className="btn btn-vx">
					Go to the homepage
				</Link>
			</p>
		</main>
	);
}
