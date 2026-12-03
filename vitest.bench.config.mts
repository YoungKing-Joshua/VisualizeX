// Benchmarks (not part of `npm test`). Run e.g.:
//   $env:BENCH_FILE="test-data/generated/big-1m.csv"; npx vitest run -c vitest.bench.config.mts -t baseline
// Results are printed to the console and recorded by hand in docs/decisions.md.
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
	resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
	test: {
		include: ['scripts/bench/**/*.measure.ts'],
		environment: 'node',
		testTimeout: 30 * 60 * 1000,
		pool: 'forks',
		execArgv: ['--expose-gc', '--max-old-space-size=4096'],
		fileParallelism: false,
		silent: false,
	},
});
