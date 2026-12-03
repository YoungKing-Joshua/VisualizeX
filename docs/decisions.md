# Decisions

Each entry: what we chose, why, and what would make us revisit it.

## 2026-12-01 · Framework: Next.js 16 (App Router), static export

- Required by CLAUDE.md. `output: 'export'` because nothing needs a server while data stays in the browser.
- **Revisit when** accounts or an API arrive: remove `output: 'export'` and deploy to a Node host. Nothing else in the app
  assumes it is static.

## 2026-12-01 · Charts: Apache ECharts 6 (over Vega-Lite)

| Criterion | ECharts | Vega-Lite |
|---|---|---|
| Typed fields | We do typing/validation ourselves; ECharts takes plain arrays | Built-in quantitative/temporal/nominal: appealing, but duplicates our own layer |
| Large data | Canvas renderer, `large` scatter mode, LTTB line sampling, progressive rendering; comfortable at 100k–1M points | Dataflow overhead; noticeably slow beyond ~50k marks |
| Export | PNG built in (toolbox); SVG via the SVG renderer | PNG/SVG built in |
| Bundle | Tree-shakeable (`echarts/core` + only the charts we use) | vega + vega-lite + vega-embed together are heavy |
| Control over look | Full control over every mark | Good, but more opinionated |

Phase 4 (scale) and Phase 2 (export) both favour ECharts. Plotly (used by the prototype) was ruled out for bundle size
(~3 MB).

Rendering rules we follow (from the data-viz guidelines): one y-axis only (no dual axes), thin marks, recessive grid,
a legend whenever there are 2+ series, tooltips on every mark, at most 8 series (a 9th folds into "Other"), and
`useUTC: true` because all dates are stored as UTC wall-clock times.

**Palette** (fixed order, slot 1 is the brand teal):
`#1da2b2, #f47230, #6a4ce2, #f2a600, #ee7fac, #008a17, #257de0, #ec4647`. It passes the lightness band, chroma floor,
colour-blind separation (worst adjacent ΔE 16.7) and normal-vision floor checks. Orange, yellow and pink are below 3:1
contrast on white, so values are never shown by colour alone: tooltips, legends and the data preview table carry them.

## 2026-12-01 · CSV tokenising: Papa Parse, run in our own Web Worker

- Papa handles quoting, escaped quotes and embedded newlines correctly. We run it with `step` (row callback) inside our
  own worker (`src/workers/table.worker.ts`) instead of Papa's `worker: true`, which bundles poorly with Next.
- Around Papa we handle: encodings (UTF-8/BOM, UTF-16 LE/BE with or without BOM, Windows-1252 fallback with our own
  decoder because Node's TextDecoder treats windows-1252 as Latin-1), delimiter sniffing by consistency (`, ; tab |`),
  Excel's `sep=` line, title lines above the header, footer notes, a trailing `Total` row, header detection, ragged
  rows, blank lines, and detection of Excel/PDF/image files uploaded by mistake.

## 2026-12-01 · Type inference: our own code

No library infers column types with confidence and explanations, and this is the product's core, so it is ours and
heavily tested (`src/lib/profile`).

- Decisions are made per **column** from evidence across values: decimal comma vs dot ("1.234,5" vs "3.25"), day-first
  vs month-first ("15/01" proves day-first). With no evidence we fall back to hints: `;`-delimited files suggest a
  decimal comma; the browser locale suggests the date order. The UI says when a column was ambiguous.
- A type needs ≥ 80% of non-missing values to fit. Values that don't fit are counted, shown as examples and left out
  of charts (never silently turned into 0).
- ID detection: leading zeros (zip codes), ID-like names with unique integers, unique codes with digits.
  Epoch timestamps and bare years become dates only when the column name says so.

## 2026-12-01 · Table layout: columnar, raw strings kept

Each column keeps its raw strings plus parsed values (`Float64Array` for number/date/boolean, `string | null` otherwise).
Keeping raw strings makes type overrides instant without re-reading the file. **Cost:** memory is roughly the raw
strings plus 8 bytes per numeric cell, and the whole table is structured-cloned from the worker. **Revisited in Phase
4**: see "Phase 4 · Table memory" below.

## 2026-12-01 · Styling: Bootstrap 5 + ported legacy CSS (Phase 1; replaced in Phase 2)

Kept the homepage port faithful with minimal change in Phase 1.

## 2026-12-01 · Phase 2 styling: Tailwind v4 + Radix UI (approved by owner)

- **Tailwind v4.** Tokens live in `src/styles/globals.css` (`@theme`): the legacy palette plus `teal-strong`
  (`#0b7c89`) for text, borders and focus rings that must meet contrast (`#1da2b2` on white is about 2.9:1, so it is
  decorative only). It matches the owner's other projects, and the visualizer needed custom components that
  Bootstrap fought.
- **Radix UI** (`radix-ui` package) for components that need correct keyboard and screen-reader behaviour: popover
  (file settings), dropdown menu (export), tabs, dialog (mobile bottom sheet). Native `<select>` stays for pickers
  because it works best on phones.
- **Inter** via `@fontsource-variable/inter`: self-hosted, with no request to Google at runtime. This matters for the
  privacy statement.

## 2026-12-01 · Previews and lazy loading

- Suggestion thumbnails are drawn from at most 2,000 evenly spaced rows (`sampleTable`), so the Review step stays
  fast on large files. The UI says so whenever sampling applies.
- ECharts and the data engine load through `import()`: the homepage downloads them only when a sample chart scrolls
  into view, and the visualizer only when the first chart is shown.

## 2026-12-02 · Excel library: SheetJS CE 0.20.3, vendored from the SheetJS CDN

**The problem with `npm install xlsx`.** The `xlsx` package on the npm registry is stuck at 0.18.5 (SheetJS stopped
publishing there). That version has two published vulnerabilities, both triggered by reading a crafted file, which
is exactly what an upload tool does:
- CVE-2023-30533, prototype pollution: affects ≤ 0.19.2, fixed in 0.19.3.
- CVE-2024-22363, ReDoS: affects ≤ 0.20.1, fixed in 0.20.2.

**What we use.** SheetJS CE 0.20.3 from the official SheetJS CDN (the SheetJS docs call the CDN the authoritative
source). It is newer than both fixes, and the SheetJS advisories page lists no other CVEs.
- Following SheetJS's own recommendation, the tarball is vendored at `vendor/xlsx-0.20.3.tgz` and installed with
  `"xlsx": "file:vendor/xlsx-0.20.3.tgz"`. Builds never fetch it from the network, and the lockfile pins its sha512.
- SHA-256 of the tarball: `8DC73FC3B00203E72D176E85B50938627C7B086E607C682E8D3C22C02BB99FE8`.
- Inspected before installing: Apache-2.0, **zero dependencies**, **no install/preinstall/postinstall scripts**.

**Alternatives considered.**
- ExcelJS (npm 4.4.0, last published Dec 2024): xlsx only (no .xls/.ods), many transitive dependencies, larger
  attack surface.
- read-excel-file: actively maintained, but .xlsx only, with no merged-cell or multi-format support.
- Unofficial npm republishes of SheetJS (e.g. `@keep-lts/xlsx`): third-party re-uploads of someone else's code.
  That is the supply-chain risk we want to avoid.

**How we use it defensively.**
- Parsing runs only in the Web Worker, so a hostile file can at worst stall or crash the worker, not the page.
- Read options: `bookVBA: false` (macros never extracted), `cellStyles: false`, `WTF: false`.
- A cheap read of the zip directory runs before SheetJS: refuse more than 1.5 GB unpacked or ZIP64, and detect
  macros so we can say they were ignored.
- Sheets are capped at 20M cells.
- Every SheetJS error is mapped to a plain-language TableLoadError.
- SheetJS (with its codepage tables) is a separate ~800 KB chunk loaded only by the parsing worker. The homepage and
  page bundles don't include it.

**Revisit when** SheetJS publishes a release with new advisories (check https://cdn.sheetjs.com/advisories). To
update, download the new tarball into `vendor/`, inspect it the same way, update `package.json` and this note.

## 2026-12-02 · JSON shapes and flattening

Only plain JSON (`JSON.parse`) is used. There's no third-party parser to vet, and parsed keys go into `Map`s, so a
`__proto__` key is just data. For shape detection and flattening rules, see the header of
`src/lib/parsers/json.ts`.

## 2026-12-02 · Formats not added (recommendations for the owner)

- **Parquet:** added in Phase 4 with `hyparquet` (see "Phase 4 · DuckDB-WASM vs a lighter engine").
- **Google Sheets links:** not recommended for now. Fetching a sheet means the browser contacts Google on the user's
  behalf. It only works for sheets shared publicly or published to the web, private sheets need Google sign-in
  (OAuth), and it changes the "everything stays on your device" story, so it should be a product decision. Today,
  File → Download → CSV or .xlsx in Google Sheets works with VisualizeX.
- **SPSS / Stata / SAS:** niche for this audience; they get a clear "export as CSV" message.
- **XML (generic) / fixed-width text:** rare and ambiguous to tabulate; not worth the complexity now.

## 2026-12-03 · Phase 4 · How it was measured

- **Machine:** the reference laptop is an Intel Core i5-7200U (2 cores / 4 threads, 2016) with 7.8 GB RAM, of which
  only 0.4–2 GB was free during the runs. Windows 10, Node 22.21, Chromium from Playwright 1.65. A deliberately
  modest machine; the timings below are noisy (±30%) because other apps competed for memory.
- **Files:** `node scripts/bench/make-big.mjs <rows> csv,ndjson,json,parquet` writes the same synthetic sensor table
  (7 columns: ISO timestamp, 40 sensors, 5 regions, a decimal reading, an integer count, a status flag, a mostly-empty
  note) in each format. Workbook: `node scripts/make-format-fixtures.mjs --large` (200k rows × 6 columns).
- **Node numbers:** `npm run bench -- -t <name>` (see `scripts/bench/engine.measure.ts`). Peak memory is the growth in
  peak resident memory of a fresh process while loading through the worker's loader (`loadBlob`), so it includes
  every working buffer, not just the JS heap.
- **Browser numbers:** `npm run test:scale` (`e2e/scale.spec.ts`) in Chromium. Each test logs its timings.

## 2026-12-03 · Phase 4 · DuckDB-WASM vs a lighter engine (chose the lighter engine)

Measured on the same 1M-row files (DuckDB-WASM 1.32.0, the latest stable; its npm `latest` tag points to a dev build):

| | DuckDB-WASM | Our engine (+ hyparquet for Parquet) |
|---|---|---|
| Extra download before the first chart | 4.9 MB (brotli) / 7.3 MB (gzip) of WebAssembly | none for CSV; hyparquet 59 KB, only when a Parquet file is opened |
| Start-up | 4.6 s to instantiate | none |
| Load 1M-row CSV (46 MB) | 3.4 s, using **its own** type detection | 7.7 s, with our messy-data handling (currencies, decimal commas, title rows, …) |
| Load 1M-row Parquet (7 MB) | 3.7 s (+4.6 s start-up) | 2.1 s (hyparquet) |
| Memory after loading the CSV | +401 MB, and WebAssembly memory is never returned | 134 MB retained |
| Sum by category / mean by 2 keys / median | 161 / 243 / 167 ms | 74 / 223 / 278 ms |
| Group by day | 5,394 ms (time-zone-aware timestamps) | 113 ms |
| Histogram | 102 ms | 431 ms |

DuckDB's raw speed advantage is in loading, and it comes from skipping our type detection. Reading everything as text
and casting it through our rules would give that back. For the chart queries we need, plain JavaScript over typed
arrays is as fast or faster. **Decision:** no DuckDB. **Revisit** if users need joins, SQL, or tables far beyond 10M
rows, where its compressed columnar storage would matter.

## 2026-12-03 · Phase 4 · Table memory (the raw-strings-plus-values design, revisited)

Measured on 1M rows × 7 columns:

| Layout of the original text | Memory |
|---|---|
| Rows of strings straight from the parser (`string[][]`) | 317 MB |
| One JS string per cell, column by column (Phase 1–3) | 218 MB |
| Interned (repeated values share one string) | 130 MB |
| **Dictionary codes for repeating columns + UTF-8 bytes for unique ones (chosen)** | **80 MB** |

What changed (`src/lib/table/store.ts`):
- The original text is still kept, so any column can be re-typed at any time, but compactly: `DictRaw` (Uint32 code per
  row + the distinct strings) switches to `Utf8Raw` (one byte array + offsets) once a column is shown to be mostly
  unique. Parquet number columns keep the numbers themselves (`NumberRaw`).
- Category values are dictionary codes (`DictValues`). Text/ID values are read from the original text on demand
  (`LazyValues`). Numbers and dates stay `Float64Array`.
- Columns are filled while parsing (streaming), so the 317 MB row array never exists.
- **The table stays in the worker.** The page receives only column descriptions with 100 preview rows, and
  chart-ready results. The copy to the page (2.8 s / 136 MB for 1M rows before) no longer happens.

Speed fixes found while measuring: plain numbers and ISO dates skip the general messy-format parsers (results are
identical: equivalence tests over thousands of generated values). Repeating columns are parsed once per distinct
value. Typed-array sorts replace comparator sorts for medians and histograms.

**Bug found by the benchmarks:** the automatic histogram bin count (Freedman–Diaconis) multiplied by ∛n where it
should divide, so large columns got the 5-bin minimum. Fixed, with a test.

## 2026-12-03 · Phase 4 benchmarks

**Before and after, 1M-row CSV (46 MB), Node:**

| | Phase 3 | Phase 4 |
|---|---|---|
| Load (parse + profile) | 23.7 s (5.9 + 17.8) | 7.7–8.1 s |
| Memory held by the table | 318 MB (incl. file bytes) | 116–134 MB |
| Copy to the page | 2.8 s, 136 MB | none (stays in the worker) |
| Peak while parsing | ≈ 317 MB rows + the whole file as one string | ≈ 62 MB above baseline (streamed) |

**Per format: peak memory (whole process) and time, Node, one process per file:**

| File | Size | Rows | Parse | Profile | Total | Peak memory | Held after |
|---|---|---|---|---|---|---|---|
| CSV | 16 MB | 500k | 3.1 s | 2.1 s | 5.2 s | +124 MB | 75 MB |
| CSV | 46 MB | 1M | 4.3 s | 3.8 s | 8.1 s | +202 MB | 116 MB |
| CSV | 137 MB | 3M | 12.8 s | 14.2 s | 27.0 s | +400 MB | 292 MB |
| JSON Lines | 118 MB | 1M | 8.8 s | 3.7 s | 12.5 s | +234 MB | 117 MB |
| JSON array (streamed) | 119 MB | 1M | 10.6 s | 5.5 s | 16.1 s | +163 MB | 119 MB |
| Parquet | 7 MB | 1M | 3.5 s | 3.3 s | 6.8 s | +301 MB | 104 MB |
| Parquet | 20 MB | 3M | 11.5 s | 10.1 s | 21.6 s | +741 MB | 256 MB |
| Excel (.xlsx, 40 MB of sheet XML) | 16 MB | 200k | 17.7 s | 2.1 s | 19.8 s | +363 MB | 76 MB |

**In the browser (Chromium, desktop):**

| | Time |
|---|---|
| 180-row CSV, file picked → chart drawn | 0.8–1.6 s (median 1.5 s, clicks included) |
| 1M-row CSV → ready to review | ≈15 s (the test's 19.7 s total minus its chart steps); longest pause of the page while loading: 66 ms |
| 1M rows: first chart / scatter (sampled) / raw line (simplified) | 1.6 s / 1.2 s / 1.0 s |
| 3M-row CSV → ready to review; first chart; histogram | 57 s; 1.7 s; 0.1 s |
| 1M-row Parquet → ready to review | 9.5–16 s |
| 1M-record JSON (119 MB) → ready to review | 22 s |
| 200k-row workbook → ready to review | ~18 s (progress shown as "can't be measured" + estimate) |
| File too big for the device → refusal shown | 0.6 s (nothing read) |

## 2026-12-03 · Phase 4 · Practical size limits

The memory check (`src/lib/table/budget.ts`) refuses a file before reading it when its **estimated peak** exceeds
the device's **budget**:

- **Estimated peak**, from the measured ratios above, rounded up for safety:
  - CSV: 5 × file size;
  - JSON Lines / streamed JSON arrays: 2.5 × file size;
  - whole-document JSON (records nested in a wrapper object): 6 × file size;
  - Excel: 8 × unpacked sheet XML, read from the zip directory before loading;
  - Parquet: 45 bytes per cell, from the footer before loading;
  - plus a fixed 40–60 MB.
- **Budget:** the smaller of 70% of the browser's script memory limit (where reported) and 35% of device memory
  (25% on phones). Without either figure, 2 GB on computers and 0.75 GB on phones.

| Format | Desktop (≈2.8 GB budget: Chrome on an 8 GB+ machine) | Mid-range phone (≈1 GB budget: 4 GB RAM) |
|---|---|---|
| CSV | ≈550 MB file ≈ 12M rows of the 7-column test table (**tested: 3M rows, 57 s**) | ≈190 MB ≈ 4M rows |
| JSON Lines / JSON array | ≈1.1 GB ≈ 9M records (**tested: 1M, 22 s**) | ≈380 MB ≈ 3M records |
| JSON with records inside a wrapper object | ≈460 MB (browsers can't hold one string much above that) | ≈160 MB |
| Parquet | ≈60M cells ≈ 8M rows × 7 (**tested: 3M rows in Node, 1M in the browser**) | ≈21M cells ≈ 3M rows × 7 |
| Excel (.xlsx) | ≈340 MB of sheet XML ≈ 1.7M rows × 6, and at most 20M cells (**tested: 200k rows, ~18 s**) | ≈115 MB of sheet XML ≈ 570k rows × 6 |

**What these limits are and aren't:**
- Desktop limits beyond the tested sizes are **extrapolated** from the measured ratios. They are memory limits; at
  those sizes loading takes minutes on a laptop like the reference one (CSV ≈ 9 s per million rows in Node and
  ≈ 15–19 s in the browser; Excel ≈ 100 s per million rows).
- **No phone was available to test on.** The phone column is derived from the budget formula for a 4 GB device and the
  same ratios; it is not a measurement. Phone CPUs of the mid-range class are roughly comparable to the reference
  laptop's, so similar or slower load times are likely. Validating on a real device is listed as pending in
  `docs/progress.md`.
- For Excel, **saving the sheet as CSV** is the practical route for anything over a few hundred thousand rows: CSV
  streams at about 10× the speed and a fraction of the memory.

## 2026-12-03 · Phase 4 · Large-data charts

- Bar, pie and histogram charts are always summaries; lines that combine rows are summaries too. The chart says
  "Summary of N rows: each bar is the sum for its group".
- A line with more than 2,000 points per series is simplified with **LTTB** (keeps peaks, dips and trends): "Simplified
  for display: 2,000 of 1,000,000 points are drawn…".
- A scatter plot with more than 20,000 points shows a **fixed random sample** (same sample every time, each series
  keeps its share): "Showing a random sample of 20,000 of 1,000,000 points…".
- The Data table and chart-data CSV say when they hold only the drawn points.
- All of this runs in the worker, so only the drawn points cross to the page.

## 2026-12-03 · Phase 4 · Excel progress

SheetJS parses a sheet in one synchronous call with no progress callback, and every way to get real progress (our
own streaming XML reader) would mean replacing the library. Instead the loading screen says plainly that this step
can't report progress. It shows the elapsed time and an **estimate**: the unpacked sheet size (read from the zip
directory before parsing) divided by the measured 2.3 MB/s. It is labelled as typical for a laptop, longer on phones.
There is no invented percentage.

## 2026-12-01 · Export

PNG is drawn off-screen at 1200×720 and 2x pixel ratio. SVG uses ECharts' SSR SVG renderer (no DOM). Both add the
chart title and drop interactive-only parts. "Chart data (CSV)" exports the same rows as the Data table tab.

## 2026-12-01 · Waitlist: endpoint from an environment variable

`NEXT_PUBLIC_WAITLIST_ENDPOINT` (Formspree-style JSON POST). With no endpoint the form is visibly switched off and says
sign-ups aren't being collected; it never pretends to succeed. The service is the owner's choice, still open.
