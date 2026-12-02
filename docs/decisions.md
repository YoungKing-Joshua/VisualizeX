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
strings plus 8 bytes per numeric cell, and the whole table is structured-cloned from the worker. **Revisit in Phase 4**
(as requested): candidates are keeping raw strings in the worker only, transferring typed arrays instead of cloning,
and DuckDB-WASM for very large files.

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

- **Parquet:** worth adding, in Phase 4. It's the format analysts increasingly get from data warehouses, and it's
  columnar, which suits large data. Do it with DuckDB-WASM (which Phase 4 is likely to adopt for scale anyway) or
  `hyparquet` (small, pure JS, actively maintained), so the decision can be made together.
- **Google Sheets links:** not recommended for now. Fetching a sheet means the browser contacts Google on the user's
  behalf. It only works for sheets shared publicly or published to the web, private sheets need Google sign-in
  (OAuth), and it changes the "everything stays on your device" story, so it should be a product decision. Today,
  File → Download → CSV or .xlsx in Google Sheets works with VisualizeX.
- **SPSS / Stata / SAS:** niche for this audience; they get a clear "export as CSV" message.
- **XML (generic) / fixed-width text:** rare and ambiguous to tabulate; not worth the complexity now.

## 2026-12-01 · Export

PNG is drawn off-screen at 1200×720 and 2x pixel ratio. SVG uses ECharts' SSR SVG renderer (no DOM). Both add the
chart title and drop interactive-only parts. "Chart data (CSV)" exports the same rows as the Data table tab.

## 2026-12-01 · Waitlist: endpoint from an environment variable

`NEXT_PUBLIC_WAITLIST_ENDPOINT` (Formspree-style JSON POST). With no endpoint the form is visibly switched off and says
sign-ups aren't being collected; it never pretends to succeed. The service is the owner's choice, still open.
