# Progress

## Pending (carried across phases)
- [ ] **Validate against the owner's real files in `/test-data`.** Both test suites pick them up automatically.
  Failures come back as a fix round on the data engine (`src/lib`: parsers, profile, table, charts), which stays
  separate from the UI (`src/components`, `src/app`).
- [ ] **Check large files on a real mid-range phone.** No phone was available. The phone size limits in
  `docs/decisions.md` are derived from the memory-budget formula, not measured.

## Phase 4: Scale (built; waiting for owner review)

Benchmarks, size limits and the reasoning behind each choice are in `docs/decisions.md` (the "Phase 4" sections).

### Done
- **Measured, then chose the lighter engine over DuckDB-WASM.** DuckDB needs a 4.9–7.3 MB download, 4.6 s to start
  and memory it never gives back, and skips our type detection. Plain JavaScript over typed arrays matched or beat it
  on the chart queries.
- **Table memory redesigned:**
  - the original text is kept compactly (dictionary codes / UTF-8 bytes / numbers), still allowing any column to be
    re-typed;
  - category values are stored as codes;
  - 1M rows × 7 columns: 318 MB → ~120 MB.
- **The table stays in the worker.** The page gets column descriptions, 100 preview rows and chart-ready results. The
  2.8 s / 136 MB copy to the page is gone.
- **Streaming readers:**
  - CSV is read from disk 4 MB at a time, decoded incrementally and fed to Papa Parse's stream interface. Peak while
    parsing is ~62 MB for 1M rows. Tested equal to the in-memory reader at 7-byte chunks.
  - JSON top-level arrays and JSON Lines stream record by record.
  - Parquet is read column chunk by column chunk with `hyparquet`.
- **Parquet support** (`src/lib/parsers/parquet.ts`):
  - typed number columns;
  - timestamps read as dates;
  - 64-bit IDs kept exact as text;
  - an integrity check that every row arrived;
  - clear errors for damaged or fake files.
- **Faster engine:**
  - fast paths for plain numbers and ISO dates (proven identical to the general parsers);
  - repeating values parsed once;
  - typed-array sorts;
  - integer date bucketing.
  - 1M-row CSV load: 23.7 s → ~8 s (Node). Slowest chart on 1M rows: 1.5 s → 0.43 s.
- **Memory check before reading:** a file whose estimated peak exceeds the device's budget is refused in under a
  second. The message gives the sizes and what to do; nothing is read, so nothing crashes.
- **Honest progress:**
  - CSV/JSON/Parquet report real progress by bytes or cells read, and profiling reports per column.
  - Excel parsing (one synchronous SheetJS call) shows an indeterminate bar with elapsed time and a labelled
    estimate. No invented percentage.
- **Large-data charts:**
  - LTTB simplification above 2,000 points per line;
  - a fixed random sample above 20,000 scatter points;
  - every chart says plainly whether it is a Summary, a Sample or Simplified;
  - the data table / CSV say when they hold only the drawn points.
- **Lazy loading kept:** SheetJS (790 KB), hyparquet (59 KB) and the engine load only inside the worker, and only for
  the format being opened. Neither page loads them, nor ECharts' core, up front. Small files: 0.8–1.6 s from file to
  drawn chart.
- **Bug fixed:** histogram bin count (Freedman–Diaconis formula was inverted; large columns got 5 bins).
- **Tests:**
  - 321 unit tests (streaming equivalence, JSON streaming, Parquet, chunk order, memory check, display reduction);
  - 69 browser tests;
  - a separate large-file suite (`npm run test:scale`, which needs the generated files).

### Known issues / limits
- **Large loads are slow on modest hardware.** On the reference laptop (a 2016 i5 with little free RAM):
  - 1M-row CSV ≈ 15 s in the browser; 3M rows ≈ 57 s;
  - 200k-row Excel ≈ 18 s.
  
  Profiling after parsing is now as large a share as parsing itself.
- **Excel stays the heaviest format** (≈8× the unpacked sheet in memory, ≈2.3 MB of XML per second). Very large
  workbooks are better saved as CSV; the refusal message says so.
- **The memory estimate is an estimate.** Ratios were measured on one synthetic table shape and rounded up. A file
  with very different content (e.g. long unique text in every cell) could need more than estimated, and a worker
  that runs out of memory takes the data with it. The page then says so and asks for a reload rather than freezing.
- **Phone limits are derived, not measured** (see Pending).
- **64-bit integers** in JSON (not Parquet) still lose precision in `JSON.parse`.

## Phase 3: More formats (approved 2026-12-03)

### Done
- **New parsers, all producing the same RawTable:**
  - `src/lib/parsers/excel.ts`: .xlsx, .xlsm, .xlsb, .xls, .ods, via SheetJS CE 0.20.3, vendored.
  - `src/lib/parsers/json.ts`: JSON and NDJSON / JSON Lines.
  - TSV and other delimited text keep using the CSV parser.
  - The row-handling stage was moved out of the CSV parser into `src/lib/parsers/grid.ts`, so every format gets the
    same title-row, header, blank-row, footer, Total-row and ragged-row handling. CSV behaviour is unchanged; every
    Phase 1 test still passes.
- **Routing by content:**
  - Zip and OLE containers go to the spreadsheet reader, whatever their name, so an Excel file named `.csv` opens.
  - HTML/XML "spreadsheets" and CSV saved with an `.xls` name are handled.
  - `.txt`, `.dat` and extension-less files are checked for JSON.
  - Parquet, SPSS, Stata, SAS, R, SQLite and Access get a clear "export it as CSV or Excel" message.
- **Spreadsheets:**
  - sheet picker with size, a preview and hidden/empty markers ("Change sheet" later); a one-sheet workbook skips it;
  - header found below title rows;
  - merged cells filled (title banners left alone);
  - formulas shown as their saved results, with those lacking one reported;
  - dates read from date-formatted cells, including the 1904 system, with no time-zone shifts;
  - percent and currency formats kept;
  - zero-padded codes keep their zeros;
  - Excel error values treated as missing.
- **JSON:**
  - arrays of objects;
  - records nested in a wrapper (largest array within 3 levels, path reported);
  - keyed objects, columnar objects, arrays of arrays, arrays of values, and single objects;
  - nested objects flattened to `a.b.c`, lists of values joined with `; `, lists of records kept as text (reported);
  - NDJSON with bad lines skipped and reported;
  - syntax errors give the line number and the likely cause.
- **Safety:**
  - macros are never read or run (the user is told they were ignored);
  - zip directories are checked before unpacking (refused above 1.5 GB unpacked, or ZIP64);
  - sheets and JSON are capped at 20M cells, with a clear message;
  - damaged, password-protected, empty and not-a-workbook files each get a specific error;
  - random bytes never crash.
- **Fixtures** (`scripts/make-format-fixtures.mjs`): 13 spreadsheet, 11 JSON and 1 TSV files, plus optional
  200k-row workbook and JSON files (`--large`, git-ignored).

### Known issues / limits
- **Large workbooks are slow to parse:** 200k rows × 6 columns took about 12 s, nearly all inside SheetJS's XML
  parser, against about 2 s for the same data as JSON. It runs in the worker, so the page stays responsive, but the
  progress bar can't move during that step. Phase 4 should look at a streaming reader or suggesting CSV for huge
  sheets.
- **Formulas need a saved result:** workbooks written by tools that don't store results (some generators) show those
  cells blank, with a note. We don't recalculate.
- **Fixture provenance:** the workbook fixtures were written by SheetJS. Real Excel files differ in detail (styles,
  shared strings and formulas, rich text), so the owner's real files remain the final check. The `.ods` fixture lost
  its date formats when written (a SheetJS writer limitation), so ODS dates are tested less than xlsx/xls dates.
- **Time-only cells** (e.g. `09:30`) come through as text, not times.
- **JSON integers above 2^53** (e.g. 64-bit IDs written as numbers) lose precision in `JSON.parse`. IDs written as
  strings are fine.
- **Apple Numbers (`.numbers`)** is routed to SheetJS but not tested and not advertised in the file picker.

## Phase 2: App design and usability (approved 2026-12-02)

### Done
- **Styling:** Bootstrap removed. Tailwind v4 with design tokens (legacy palette, plus a darker "teal-strong" for
  accessible text and focus); Inter bundled with the site; Radix UI for the popover, export menu, tabs and mobile
  bottom sheet.
- **Homepage (light touch):** same layout, copy and palette, with tidier spacing and type. The three screenshots are
  now live charts of bundled sample datasets (`public/samples/`, generated by `scripts/make-samples.mjs`, labelled
  "Sample data"). The charting code and engine are only downloaded when the charts scroll into view.
- **Visualizer:** a three-step flow (Upload → Review columns → Build chart) with a step bar you can jump back with.
  - **Upload:** drop area, "Try a sample" cards, and `?sample=<id>` links from the homepage.
  - **Loading:** stage and progress, Cancel, and a placeholder of the next screen. Load errors say what happened and
    what to do, with "Try another file" and "Use a sample instead".
  - **Review:** one card per column, problems first, with type and format fixes on the card; a Rows tab.
    Suggested charts appear as live thumbnails drawn from ≤2,000 sampled rows (the full chart uses every row).
  - **Chart:** controls beside the chart on desktop, in a bottom sheet on mobile. Custom title. Chart / Data table
    tabs. Export: PNG (2x, title included), SVG (vector, title included) and the chart's data as CSV. Errors show in
    the chart area with a "Review columns" action.
- **Accessibility:**
  - skip link, keyboard-operable everywhere, visible focus;
  - focus moves to the step heading when the step changes;
  - a spoken summary of the chart (`aria-live`), and a data table for every chart;
  - reduced-motion support;
  - automated axe checks (WCAG 2.2 AA) on every page and step.
- **Content:** About written. Privacy and Terms describe only what the app does; placeholders and legal-review items
  are highlighted on the pages and listed in `docs/legal-review.md`.
- **Engine changes (bug fixes only, in `src/lib/charts/option.ts`):**
  - long y-axis names were clipped;
  - the x-axis name overlapped the legend;
  - pie labels were truncated, and the pie legend paged at 4 slices.

### Known issues / limits
- The brand wordmark (`#00b4d8` on the light nav) is below normal text contrast. Logotypes are exempt under WCAG
  1.4.3, so it keeps the legacy colour and is excluded from the contrast check.
- The visualizer page header is now the darker teal (`#0b7c89`) instead of `#1da2b2`, because white text on
  `#1da2b2` fails contrast.
- No dark mode (not in scope).

## Phase 1: Foundation + reliable CSV (approved 2026-12-01, pending real-file validation)

### Done
- Prototype moved to `legacy/`; pages that only existed in git history restored to `legacy/history/`.
- Next.js 16 + TypeScript, static export. Homepage ported (layout, palette, copy) with fixes only:
  - backslash paths
  - duplicate/RTL Bootstrap
  - dead links
  - copyright year and mojibake
  - fixed navbar hiding content on phones
  - 7680px / 2.4 MB hero image reduced to 1920px / 134 KB
  - search box and empty social icons hidden (social links render when URLs are set in `src/config/site.ts`)
  - "Food Industries Distribution" caption corrected.
- About / Privacy / Terms: simple placeholder pages, clearly marked as drafts.
- Waitlist page (`/signup/`), with the destination set by `NEXT_PUBLIC_WAITLIST_ENDPOINT`.
- CSV pipeline: parse → profile → suggest → validate → render, with parsing in a Web Worker. See `docs/decisions.md`.
- Visualizer: upload (drag & drop), progress + cancel, clear load errors, file summary with delimiter/header
  overrides, suggested charts, chart builder that only offers valid columns, column review with type/format overrides,
  data preview, PNG download. Controls stay on screen after plotting.
- Tests:
  - 187 unit tests (Vitest) covering value readers, the profiler, the CSV parser on 20 edge-case fixtures, the chart
    layer, and a pipeline test over every file in `test-data/`.
  - 32 browser tests (Playwright): every test-data file charts or explains itself; iteration flow; 500k-row file loads
    without freezing; no dead links; no sideways scroll on mobile.

### Waiting on
- **Owner's real files in `/test-data`.** Both test suites pick them up automatically. Phase 1 is not done until they pass.

### Known issues / limits
- **Very large files:** the whole file is read into memory, and the table is cloned from the worker to the page. The
  500k-row (~22 MB) test file takes several seconds. Type overrides re-parse that column on the main thread, which may
  pause briefly on files with millions of rows. Phase 4 covers this.
- **Static hosting quirk:** Next's prefetch requests `__next.<route>.__PAGE__.txt`, but the export writes
  `__next.<route>/__PAGE__.txt`. Our `npm start` server maps between them. Other static hosts will log harmless
  prefetch 404s; navigation still works. Check this when choosing a host.
- **Windows path casing:** the folder is `VisualizeX`. Building from a shell opened in `visualizeX` (lower-case v)
  loads React twice, and the build fails with "Cannot read properties of null (reading 'useState')".
- Bar labels on narrow phones skip some categories to avoid overlap. Hovering still shows every one, and the Data
  table tab (Phase 2) lists them all.
- 2-digit years: `00–69` → 2000s, `70–99` → 1900s.
- A `-` cell counts as missing, not zero (accounting exports sometimes use it for zero).

