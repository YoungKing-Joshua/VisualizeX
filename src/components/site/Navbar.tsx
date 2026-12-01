'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

const LINKS = [
	{ href: '/', label: 'Home' },
	{ href: '/about/', label: 'About' },
	{ href: '/visualize/', label: 'Visualizations' },
	{ href: '#footer-fin', label: 'Contact' },
	{ href: '/signup/', label: 'Join the waitlist' },
];

export function Navbar() {
	const [open, setOpen] = useState(false);
	const pathname = usePathname();
	return (
		<section id="navigation-section">
			<nav className="navbar navbar-expand-lg navbar-light fixed-top bg-light" aria-label="Main">
				<div className="container-fluid">
					<Link className="navbar-brand logo-brand" href="/">
						VisualizeX
					</Link>
					<button
						className="navbar-toggler"
						type="button"
						aria-controls="navbarNav"
						aria-expanded={open}
						aria-label="Toggle navigation"
						onClick={() => setOpen((o) => !o)}
					>
						<span className="navbar-toggler-icon" />
					</button>
					<div className={`collapse navbar-collapse justify-content-end${open ? ' show' : ''}`} id="navbarNav">
						<ul className="navbar-nav">
							{LINKS.map((l) => {
								const active = l.href !== '#footer-fin' && (l.href === '/' ? pathname === '/' : pathname?.startsWith(l.href.replace(/\/$/, '')));
								return (
									<li className="nav-item" key={l.href}>
										{l.href.startsWith('#') ? (
											<a className="nav-link" href={l.href} onClick={() => setOpen(false)}>
												{l.label}
											</a>
										) : (
											<Link className={`nav-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} href={l.href} onClick={() => setOpen(false)}>
												{l.label}
											</Link>
										)}
									</li>
								);
							})}
						</ul>
					</div>
				</div>
			</nav>
		</section>
	);
}
