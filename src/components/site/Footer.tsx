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
		<footer className="footer" id="footer-fin">
			{socials.length > 0 && (
				<div className="social-media">
					<h6>Contact us on our social media platforms</h6>
					{socials.map((k) => (
						<a key={k} className="link-icons" href={site.social[k]} target="_blank" rel="noopener noreferrer" aria-label={ICONS[k].label}>
							<i className={`fa-brands ${ICONS[k].icon}`} />
						</a>
					))}
				</div>
			)}

			<div className="privacy-terms-of-use">
				<span>
					<Link className="footer-links" href="/privacy/">
						Privacy Policy
					</Link>
				</span>
				<br />
				<span>
					<Link className="footer-links" href="/terms/">
						Terms of Use
					</Link>
				</span>
			</div>

			<p className="copyright-comment">© Copyright {new Date().getFullYear()}, VisualizeX. All rights reserved</p>
		</footer>
	);
}
