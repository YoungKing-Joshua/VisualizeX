import Image from 'next/image';
import Link from 'next/link';
import '@/styles/home.css';

const CORE = [
	{ img: '/images/integrate-img-02.png', w: 150, h: 150, title: 'Integrate Your Data', alt: 'Data sources joined in one place' },
	{ img: '/images/analytic-01.png', w: 200, h: 150, title: 'Visualize', alt: 'Charts on an analytics dashboard' },
	{ img: '/images/growth-03.png', w: 200, h: 150, title: 'Influence Growth', alt: 'Rising growth chart' },
];

const FEATURED = [
	{
		title: 'Nutrient Concentration',
		img: '/images/histogram-chart-1.png',
		w: 237,
		h: 200,
		alt: 'Histogram of ocean nutrient concentration',
		comment: 'Explore the ocean nutrients data for the past year.',
	},
	{
		title: 'Staff Record Attendance',
		img: '/images/pie-chart-3.png',
		w: 267,
		h: 200,
		alt: 'Pie chart of staff attendance',
		comment: 'Monitor Staff attendance and performance.',
	},
	{
		title: 'Food Industries Distribution',
		img: '/images/scatter-diagram-1.png',
		w: 199,
		h: 200,
		alt: 'Scatter diagram of food industries',
		comment: 'Visualize how food industries are distributed across regions.',
	},
];

export default function HomePage() {
	return (
		<div className="home">
			<section className="banner banner-hero">
				<div className="hero-container">
					<h1 className="banner-text">Welcome to VisualizeX</h1>
					<p className="banner-text-p">Your Ultimate Source for Data Visualizations</p>
					<Link href="/visualize/" className="btn btn-lg top-button">
						Visualize Data
					</Link>
				</div>
			</section>

			<section className="core-areas" aria-label="What VisualizeX does">
				<div className="row">
					{CORE.map((c) => (
						<div className="col-md core-areas-box" key={c.title}>
							<Image src={c.img} alt={c.alt} width={c.w} height={c.h} />
							<div className="col-text-holder">
								<h3>{c.title}</h3>
							</div>
						</div>
					))}
				</div>
			</section>

			<main className="main-content">
				<section id="featured-visualizations">
					<h2 className="feat-vis-heading">Featured Visualizations</h2>
					<div className="row g-4">
						{FEATURED.map((f) => (
							<div className="col-lg-4" key={f.title}>
								<div className="card visualization-card h-100">
									<div className="card-header">
										<h3>{f.title}</h3>
									</div>
									<div className="card-body">
										<Image src={f.img} alt={f.alt} width={f.w} height={f.h} />
										<p className="visualization-comment">{f.comment}</p>
									</div>
								</div>
							</div>
						))}
					</div>
				</section>
			</main>
		</div>
	);
}
