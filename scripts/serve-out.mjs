// Minimal static server for the exported site in out/ (no extra dependencies).
//   node scripts/serve-out.mjs [port]
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const root = join(import.meta.dirname, '..', 'out');
const port = Number(process.argv[2] ?? process.env.PORT ?? 3000);
const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.svg': 'image/svg+xml',
	'.ico': 'image/x-icon',
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.ttf': 'font/ttf',
	'.txt': 'text/plain; charset=utf-8',
};

if (!existsSync(root)) {
	console.error('out/ not found. Run "npm run build" first.');
	process.exit(1);
}

createServer((req, res) => {
	const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
	let path = normalize(join(root, url));
	if (!path.startsWith(root)) {
		res.writeHead(403).end();
		return;
	}
	if (existsSync(path) && statSync(path).isDirectory()) path = join(path, 'index.html');
	if (!existsSync(path)) {
		// Next's segment prefetches ask for "__next.a.b.__PAGE__.txt" but the export writes
		// "__next.a.b/__PAGE__.txt" (see docs/progress.md, deployment notes).
		const m = /^(.*[\\/])(__next\.[^\\/]+)\.([^.\\/]+\.txt)$/.exec(path);
		if (m && existsSync(join(m[1], m[2], m[3]))) path = join(m[1], m[2], m[3]);
	}
	if (!existsSync(path)) path = join(root, '404.html');
	const status = path.endsWith('404.html') && !url.endsWith('404.html') ? 404 : 200;
	res.writeHead(status, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
	res.end(readFileSync(path));
}).listen(port, () => console.log(`Serving out/ at http://localhost:${port}`));
