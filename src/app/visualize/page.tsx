import type { Metadata } from 'next';
import { Visualizer } from '@/components/visualizer/Visualizer';
import '@/styles/visualize.css';

export const metadata: Metadata = {
	title: 'Visualize Data',
	description: 'Upload a CSV file and turn it into a chart. Your data stays in your browser.',
};

export default function VisualizePage() {
	return (
		<>
			<header className="header-section">
				<h1 className="main-heading">VisualizeX Analysis Hub</h1>
				<p className="lead">Upload a file, check its columns, and choose a chart.</p>
			</header>
			<main className="vx-page">
				<Visualizer />
			</main>
		</>
	);
}
