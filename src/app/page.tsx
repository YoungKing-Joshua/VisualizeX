import Image from 'next/image';
import Link from 'next/link';
import { SampleChart } from '@/components/site/SampleChart';
import { SAMPLES } from '@/config/samples';

const CORE = [
	{ img: '/images/integrate-img-02.png', w: 150, h: 150, title: 'Integrate Your Data', alt: '' },
	{ img: '/images/analytic-01.png', w: 200, h: 150, title: 'Visualize', alt: '' },
	{ img: '/images/growth-03.png', w: 200, h: 150, title: 'Influence Growth', alt: '' },
];

const COMMENTS: Record<string, string> = {
	'ocean-nutrients': 'Explore the ocean nutrients data for the past year.',
	'staff-attendance': 'Monitor Staff attendance and performance.',
	'food-industries': 'Visualize how food industries are distributed across regions.',
};

export default function HomePage() {
	return (
		<div className="text-center">
			{/* Hero */}
			<section className="relative bg-black bg-cover bg-center px-[6%] py-16 sm:px-[15%] sm:py-[6%]" style={{ backgroundImage: "url('/images/hero-data-vis.jpg')", minHeight: '60vh' }}>
				<div className="mx-auto max-w-4xl rounded-sm bg-white/45 px-6 py-10 backdrop-blur-[1px] sm:px-10">
					<h1 className="text-4xl font-bold tracking-tight text-brand-navy sm:text-5xl">Welcome to VisualizeX</h1>
					<p className="mt-3 text-lg font-bold text-brand-navy sm:text-xl">Your Ultimate Source for Data Visualizations</p>
					<Link
						href="/visualize/"
						className="mt-6 inline-flex min-h-12 items-center rounded-lg bg-gradient-to-b from-brand-deep to-[#11999e] px-6 text-lg font-semibold text-[#eaf6f6] shadow-sm transition hover:text-white hover:brightness-110"
					>
						Visualize Data
					</Link>
				</div>
			</section>

			{/* Core areas */}
			<section className="bg-[#f9fafc] px-4 py-14 sm:px-[10%]" aria-label="What VisualizeX does">
				<div className="mx-auto grid max-w-6xl gap-6 sm:grid-cols-3">
					{CORE.map((c) => (
						<div key={c.title} className="rounded-lg bg-white px-6 py-8 shadow-[0_4px_8px_rgba(0,0,0,0.1)] transition-transform duration-200 hover:-translate-y-2.5 motion-reduce:hover:translate-y-0">
							<Image src={c.img} alt={c.alt} width={c.w} height={c.h} className="mx-auto h-auto max-w-full" />
							<h2 className="mt-4 text-2xl font-semibold text-[#111]">{c.title}</h2>
						</div>
					))}
				</div>
			</section>

			{/* Featured visualizations: live charts of bundled sample data */}
			<main className="px-4 py-14 sm:px-[10%]">
				<section id="featured-visualizations" aria-labelledby="featured-h" className="mx-auto max-w-6xl">
					<h2 id="featured-h" className="mb-10 text-3xl font-bold text-brand-navy">
						Featured Visualizations
					</h2>
					<div className="grid gap-6 lg:grid-cols-3">
						{SAMPLES.map((s) => (
							<article key={s.id} className="flex flex-col overflow-hidden rounded-lg border border-line bg-white">
								<header className="border-b border-line bg-[#f7f7f7] px-4 py-4">
									<h3 className="text-2xl font-medium text-ink">{s.title}</h3>
								</header>
								<div className="flex flex-1 flex-col px-4 pt-4 pb-5">
									<SampleChart sample={s} />
									<p className="mt-3 text-[0.98rem] text-ink">{COMMENTS[s.id]}</p>
									<p className="mt-auto pt-3 text-xs text-muted">
										Sample data ·{' '}
										<Link href={`/visualize/?sample=${s.id}`} className="font-medium text-teal-strong underline underline-offset-2 hover:text-brand-dark">
											Open in the visualizer
										</Link>
									</p>
								</div>
							</article>
						))}
					</div>
				</section>
			</main>
		</div>
	);
}
