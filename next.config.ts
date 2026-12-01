import type { NextConfig } from 'next';

// Static export: the app is pure client-side (data never leaves the browser).
// To add accounts or an API later, remove `output: 'export'` and deploy to a
// Node-capable host; nothing else in the app depends on being static.
const nextConfig: NextConfig = {
	output: 'export',
	trailingSlash: true,
	images: { unoptimized: true },
};

export default nextConfig;
