import type { Metadata, Viewport } from 'next';
import '@fortawesome/fontawesome-free/css/fontawesome.min.css';
import '@fortawesome/fontawesome-free/css/brands.min.css';
import '@/styles/globals.css';
import { Footer } from '@/components/site/Footer';
import { Navbar } from '@/components/site/Navbar';

export const metadata: Metadata = {
	title: { default: 'VisualizeX', template: '%s | VisualizeX' },
	description: 'Upload a data file, understand its columns and get a correct, good-looking chart. Your data stays in your browser.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#055160' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<body className="flex min-h-screen flex-col">
				<a
					href="#main"
					className="sr-only z-[100] rounded-md bg-brand-dark px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
				>
					Skip to content
				</a>
				<Navbar />
				<div id="main" className="flex flex-1 flex-col pt-14" tabIndex={-1}>
					{children}
				</div>
				<Footer />
			</body>
		</html>
	);
}
