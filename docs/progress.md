# Progress

## Pending (carried across phases)
- [ ] **Validate against the owner's real files in `/test-data`.** Both test suites pick them up automatically.
  Failures come back as a fix round on the data engine (`src/lib`: parsers, profile, table, charts), which stays
  separate from the UI (`src/components`, `src/app`).

## Phase 2: App design and usability (in progress)
- Design direction proposed; waiting for owner approval before building.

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
- Bar labels on narrow phones skip some categories to avoid overlap (hover still shows every one). Phase 2.
- 2-digit years: `00–69` → 2000s, `70–99` → 1900s.
- A `-` cell counts as missing, not zero (accounting exports sometimes use it for zero).

### Next (Phase 2, after approval)
- Redesign the visualizer flow and states, SVG export, accessible table view, finish About/Privacy/Terms,
  live sample charts on the homepage, and decide Bootstrap vs Tailwind.
