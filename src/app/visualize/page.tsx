import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Visualizer } from '@/components/visualizer/Visualizer';

export const metadata: Metadata = {
	title: 'Visualize Data',
	description: 'Upload a CSV, Excel, JSON or Parquet file and turn it into a chart. Your data stays in your browser.',
};

export default function VisualizePage() {
	return (
		<>
			<header className="bg-teal-strong px-4 py-8 text-center sm:py-10">
				<p className="text-3xl font-bold tracking-tight text-white sm:text-4xl">VisualizeX Analysis Hub</p>
				<p className="mt-2 text-white/95">From a data file to a clear chart in three steps. Your data never leaves this device.</p>
			</header>
			<main className="flex-1 bg-canvas px-3 py-6 sm:px-5 sm:py-8">
				<Suspense fallback={null}>
					<Visualizer />
				</Suspense>
			</main>
		</>
	);
}
