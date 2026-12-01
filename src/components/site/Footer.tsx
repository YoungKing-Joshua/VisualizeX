import Link from 'next/link';
import { site } from '@/config/site';

const ICONS: Record<keyof typeof site.social, { icon: string; label: string }> = {
	facebook: { icon: 'fa-facebook', label: 'Facebook' },
	instagram: { icon: 'fa-instagram', label: 'Instagram' },
	twitter: { icon: 'fa-twitter', label: 'Twitter' },
};

export function Footer() {
	const socials = (Object.keys(site.social) as (keyof typeof site.social)[]).filter((k) => site.social[k]);
	return (
		<footer id="footer-fin" className="bg-brand-dark px-4 py-8 text-center text-white">
			{socials.length > 0 && (
				<div className="mb-4">
					<h2 className="mb-2 text-sm font-semibold">Contact us on our social media platforms</h2>
					<div className="flex justify-center gap-3 text-lg">
						{socials.map((k) => (
							<a key={k} className="text-white hover:text-brand-bright" href={site.social[k]} target="_blank" rel="noopener noreferrer" aria-label={ICONS[k].label}>
								<i className={`fa-brands ${ICONS[k].icon}`} aria-hidden="true" />
							</a>
						))}
					</div>
				</div>
			)}
			<nav aria-label="Legal" className="flex flex-col items-center gap-1 text-[0.95rem]">
				<Link className="text-[#f3f3f3] hover:text-brand-bright" href="/privacy/">
					Privacy Policy
				</Link>
				<Link className="text-[#f3f3f3] hover:text-brand-bright" href="/terms/">
					Terms of Use
				</Link>
			</nav>
			<p className="mt-4 text-sm text-[#c3ccfb]">© Copyright {new Date().getFullYear()}, VisualizeX. All rights reserved</p>
		</footer>
	);
}
