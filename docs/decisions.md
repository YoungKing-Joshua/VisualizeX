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

## 2026-12-01 · Styling: Bootstrap 5 + ported legacy CSS (for now)

Keeps the homepage port faithful with minimal change. The owner uses Tailwind elsewhere; **Phase 2 may switch**.
Visualizer styles are isolated in `src/styles/visualize.css`, so a switch doesn't touch the data layer.

## 2026-12-01 · Waitlist: endpoint from an environment variable

`NEXT_PUBLIC_WAITLIST_ENDPOINT` (Formspree-style JSON POST). With no endpoint the form is visibly switched off and says
sign-ups aren't being collected; it never pretends to succeed. The service is the owner's choice, still open.
