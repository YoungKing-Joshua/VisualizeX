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

function isActive(pathname: string | null, href: string): boolean {
	if (href.startsWith('#') || !pathname) return false;
	if (href === '/') return pathname === '/';
	return pathname.startsWith(href.replace(/\/$/, ''));
}

export function Navbar() {
	const [open, setOpen] = useState(false);
	const pathname = usePathname();
	return (
		<header className="fixed inset-x-0 top-0 z-50 border-b border-line/70 bg-[#f8f9fa]/95 backdrop-blur">
			<nav className="mx-auto flex h-14 max-w-[1400px] items-center justify-between px-4" aria-label="Main">
				{/* Brand wordmark keeps the legacy #00b4d8; logotypes are exempt from WCAG 1.4.3 (excluded in the axe test). */}
				<Link href="/" data-logo className="text-xl font-bold tracking-tight text-brand-bright transition-colors hover:text-brand-navy">
					VisualizeX
				</Link>
				<button
					type="button"
					className="grid size-10 place-items-center rounded-lg border border-line-strong text-brand-deep lg:hidden"
					aria-controls="main-menu"
					aria-expanded={open}
					aria-label="Toggle navigation"
					onClick={() => setOpen((o) => !o)}
				>
					<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
						{open ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
					</svg>
				</button>
				<ul
					id="main-menu"
					className={`${open ? 'flex' : 'hidden'} absolute inset-x-0 top-14 flex-col gap-1 border-b border-line bg-[#f8f9fa] p-3 shadow-[var(--shadow-pop)] lg:static lg:flex lg:flex-row lg:items-center lg:gap-1 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none`}
				>
					{LINKS.map((l) => {
						const active = isActive(pathname, l.href);
						const cls = `block rounded-md px-3 py-2 text-[0.95rem] transition-colors hover:text-brand-bright ${
							active ? 'font-semibold text-brand-dark' : 'text-brand-deep'
						}`;
						return (
							<li key={l.href}>
								{l.href.startsWith('#') ? (
									<a className={cls} href={l.href} onClick={() => setOpen(false)}>
										{l.label}
									</a>
								) : (
									<Link className={cls} href={l.href} aria-current={active ? 'page' : undefined} onClick={() => setOpen(false)}>
										{l.label}
									</Link>
								)}
							</li>
						);
					})}
				</ul>
			</nav>
		</header>
	);
}
