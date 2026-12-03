# VisualizeX

Upload a table of data, check how each column was understood, and get a correct, good-looking chart.
Files are processed in your browser and never uploaded.

## Run it

Requires Node 20+.

```bash
npm install
npm run dev          # http://localhost:3000
npm run build        # static site in out/
npm start            # serve out/ at http://localhost:3000
```

> Windows: run commands from the folder with its real casing (`...\Programming\VisualizeX`). A shell opened in
> `visualizeX` makes Node load React twice and the build fails.

## Test it

```bash
npm test                              # unit tests (Vitest)
npm run build && npm run test:e2e     # browser tests (Playwright); first time: npx playwright install chromium
node scripts/make-fixtures.mjs        # regenerate test-data/fixtures
node scripts/make-fixtures.mjs --large  # also a 500k-row file for the scale test (git-ignored)
node scripts/make-samples.mjs         # regenerate the bundled sample datasets in public/samples
node scripts/make-format-fixtures.mjs # regenerate spreadsheet / JSON / TSV / Parquet fixtures (--large: 200k-row files)

# Large files (Phase 4): generate, then measure
node scripts/bench/make-big.mjs 1000000 csv,ndjson,json,parquet   # 1M-row files in test-data/generated (git-ignored)
npm run test:scale                    # large-file browser tests, one at a time (needs a build)
$env:BENCH_FILE="test-data/generated/big-1m.csv"; npm run bench -- -t peak   # Node timings + peak memory
```

Every file placed anywhere in `test-data/` (except `generated/`) is checked by both suites: it must either chart
or fail with a clear explanation.

## Configure

Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_WAITLIST_ENDPOINT` to open the waitlist.
Social links live in `src/config/site.ts`.

## Layout

```
src/lib/parsers     file format -> RawTable: csv (incl. TSV; streaming), excel (xlsx/xls/ods via SheetJS),
                    json (incl. NDJSON; streaming), parquet (hyparquet),
                    grid (shared row handling), zipinfo (pre-checks for workbooks)
vendor/             SheetJS CE tarball from the SheetJS CDN (see docs/decisions.md for why not npm)
src/lib/profile     value readers + column type inference
src/lib/table       normalized Table, loading, type overrides
src/lib/charts      chart specs, suggestions, validation, ECharts options
src/workers         parsing runs here, off the main thread
src/components      site shell, chart renderer (lazy ECharts) and visualizer UI
src/styles          Tailwind v4 entry + design tokens
legacy/             the original prototype (reference only)
docs/               decisions.md, progress.md, legal-review.md
```

Originally an ALX portfolio project by Joshua Dei-Alorse.
