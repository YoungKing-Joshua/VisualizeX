================================================================
PATH: CLAUDE.md
================================================================

# VisualizeX

## What this is

VisualizeX is a web app where someone uploads a data file, understands its columns, chooses how to use them, and gets a
correct, good-looking chart. It started as a mediocre plain-HTML prototype (see /legacy) that often failed: axes not
showing, wrong axes offered, text treated as numbers, charts not rendering. The goal now is a reliable, pleasant,
production-quality tool that handles many file types and large data without arbitrary limits.

The owner is a data analyst and instructor. Users range from analysts to students to non-technical people. The core
promise: "Give it almost any table of data and it will not silently fail."

## Why the legacy version failed (learn from it, don't repeat it)

- No type checking: every CSV value stayed a string, so sorting, axes and plots broke on numbers, dates and categories.
- Any column could be assigned to any axis, including invalid choices.
- It used a d3 v4/v5-style callback with d3 v7, so axes and charts frequently never appeared.
- The UI was destroyed after plotting; users couldn't adjust and re-plot.
- Failures were silent or alert() popups instead of clear explanations.
- Windows-style backslash paths, duplicate Bootstrap loads, broken nav links.

## Core design idea

Pipeline: parse -> profile -> suggest -> map -> validate -> render.

- Every file format is parsed into ONE normalized table shape (columns with inferred types + rows). Everything
  downstream only ever sees that shape. Adding a new format later means adding a parser, nothing else.
- Column types are inferred with confidence and are user-overridable (number, date, category, text, boolean, ID).
  Handle messy reality: thousands separators, currency symbols, percentages, N/A/blank tokens, mixed date formats,
  European decimals, BOMs, odd delimiters, duplicate or empty headers.
- Suggest sensible chart types for the data; only offer columns valid for each role.
- Validate before rendering. When something cannot be plotted, say exactly why and what the user can do. Never show a
  blank chart without an explanation.
- The controls stay on screen after plotting so users can iterate.

## Phases (work through them in order; stop at the end of each for owner review)

### Phase 1 - Foundation + reliable CSV

Goal: a Next.js (App Router) + TypeScript project with the existing homepage ported over, and a CSV visualizer that is
genuinely reliable.

- Port the homepage faithfully (layout, palette, copy). Fix only what is broken: backslash paths, duplicate/RTL
  Bootstrap, dead links, outdated copyright. Do NOT redesign it.
- Build the normalized table layer, type profiler, chart suggestions, column mapping, validation and rendering for CSV.
- Parsing must not freeze the page on large files.
- Sign-up: a simple waitlist/email-capture page for now. No real accounts or backend auth yet.
- Done when: every file in /test-data loads and either charts correctly or fails with a clear, helpful message;
  the profiler and parsers have automated tests; the app builds and runs cleanly.

### Phase 2 - App design and usability

Goal: make the visualizer and the other pages appealing and easy to use, while keeping the homepage's identity.

- Redesign the visualizer experience: clear upload -> review columns -> choose chart -> adjust -> export flow,
  good empty/loading/error states, responsive, accessible, chart export (PNG/SVG at minimum).
- Build the remaining pages (about, privacy, terms, etc.) consistent with the site.
- Homepage: light touch only - spacing, typography, live sample charts instead of static screenshots. Keep layout,
  palette and tone recognisable.
- Done when: a first-time user can go from file to chart without instructions, on desktop and mobile.

### Phase 3 - More formats

Goal: Excel (multiple sheets, sheet picker), JSON, TSV and other common tabular formats via new parsers feeding the same
normalized table layer. Handle odd Excel layouts (header not on row 1, merged cells, blank rows) gracefully.
Done when: the same quality bar as CSV holds for each added format, with tests and fixtures.

### Phase 4 - Scale

Goal: handle large datasets without limits that users hit in practice: Web Workers, aggregation/downsampling before
render, and DuckDB-WASM (or equivalent) if needed for SQL-style operations on very large files.
Done when: files in the hundreds of thousands to millions of rows remain usable, with honest progress feedback.

## Constraints

- Data stays in the browser. No uploading user data to a server unless the owner explicitly decides otherwise.
- TypeScript throughout. Prefer well-maintained libraries over hand-rolled parsing/charting.
- Suggested starting points, not mandates - evaluate and record the decision: Papa Parse (CSV), SheetJS (Excel),
  Vega-Lite or Apache ECharts (charts), DuckDB-WASM (scale). Pick the charting library on how well it handles typed
  fields, large data and export; document why in docs/decisions.md.
- Keep the old teal palette (#055160, #1da2b2, #00b4d8) and VisualizeX branding unless told otherwise.
- Don't delete /legacy; it's reference material.
- Use your judgment on structure, tooling and implementation details. Ask the owner only about decisions that are
  expensive to reverse or that change the product's direction.

## Working agreements

- Keep docs/progress.md current: what's done, what's next, known issues.
- Commit at logical points, and at the end of each phase.
- At the end of each phase: summarize what changed, how to run it, what you tested, and what you'd flag. Then wait for
  the owner's approval before starting the next phase.
- Be honest about problems and trade-offs; don't paper over failures.
