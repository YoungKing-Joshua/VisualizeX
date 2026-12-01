import type { Metadata, Viewport } from 'next';
import 'bootstrap/dist/css/bootstrap.min.css';
import '@fortawesome/fontawesome-free/css/fontawesome.min.css';
import '@fortawesome/fontawesome-free/css/brands.min.css';
import '@/styles/site.css';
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
			<body>
				<Navbar />
				<div className="page-body">{children}</div>
				<Footer />
			</body>
		</html>
	);
}
