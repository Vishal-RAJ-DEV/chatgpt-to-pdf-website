# Incremental implementation roadmap

The owner advances the project one chunk at a time. Work only in this repository. The original [newGptTopdf](https://github.com/Akash1xe/newGptTopdf) remains read-only.

1. **Foundation** — Next.js 16 + TypeScript + Tailwind 4, website shell, docs, CI, health endpoint. Completed.
2. **Shared-link feasibility** — completed initial evidence review and public-share validation; unattended server-side fetching remains unproven and disabled by default (see feasibility report).
3. **Conversation model** — complete: port extension-compatible content/conversation/settings shapes, add bounded runtime validation, statistics, preferences, filtering and automated tests.
4. **ChatGPT extraction** — implemented inert user-provided HTML parsing with semantic role/identity discovery, ordered messages, text, headings, lists, blockquotes, links, tables and basic code. Completeness is always marked partial for static DOM snapshots.
5. **Code and math** — implemented syntax tokens, fallback highlighting, languages, source whitespace, LaTeX annotation recovery, MathML whitelist, KaTeX rendering preparation and fallback text.
6. **Images and diagrams** — implemented static HTML image sources, captions, dimensions, whitelisted SVG serialization, canvas snapshot or placeholder, dangerous URI rejection and regression tests. Remote image download and browser canvas pixel capture remain unavailable.
7. **Rich visuals** — implemented safe static HTML card/grid/flex layouts, available borders/background and inline text colors, column ratios and static control snapshots; computed CSS and true PDF rendering remain future limitations.
8. **PDF rendering** — implemented the extension's semantic document renderer, KaTeX/MathML, images/SVG, highlighted code, tables, layouts, appearance preferences and print CSS. Browser-local print tab with same-origin one-time handoff; no server content storage. Printable DOM/CSS regression tests added.
9. **PDF quality assurance** — browser-driven Chromium Playwright regression tests for real A4/Letter PDF generation, selectable-text extraction, page count, long conversation pagination, fonts, code, KaTeX, table headers, SVG/raster images, color themes and missing-media fallbacks. CI preserves PDF/screenshot artifacts. Cross-browser print parity remains unverified.
10. **Other input methods** — implemented local ChatGPT `conversations*.json` and ZIP export selection, active-path-only branch parsing, GFM Markdown with code/tables/links, TXT and role-separated paste, static HTML uploads; bounded parsing, missing-asset fallbacks, validation and regression tests.
11. **Reliability and security** — implemented ZIP size/ratio and entry-count guards, owned-key active branch handling, Markdown fence-aware role parsing, cumulative export text budgets, defensive page headers, realistic HTML/JSON fixtures and 1,200-message test, mobile-width Chrome import/print checks and direct-print isolation. Firefox/Safari print parity remains unverified; see security notes.
12. **Production readiness** — release-candidate audit, external-image opt-in privacy safeguard, import size limits, privacy page, verified Vercel framework configuration, release checklist and acceptance tests. Actual Vercel deployment and public release require explicit owner approval.

## Shared-link follow-up

### Phase 1 — importer repair
Implemented local share-page parsing for the supported mobile envelope, split Turbo Stream strings, `mapping/current_node` and `linear_conversation` roots, bounded size/depth/graph handling, and validation. Server retrieval remains disabled by default.

### Phase 2 — bounded browser capture
Implemented the user-initiated bookmarklet collector: embedded payload preference, virtualized scroll/overlap, mutation settling, stable identities, continuity checks, gap recovery, repeated top/tail verification, progress/cancellation, byte/time/message bounds, and scroll restoration. Synthetic Playwright tests cover a 48-message virtualized thread, skipped-window recovery, cancellation and scroll restoration.

### Phase 3 — import-to-print parity
Implemented a fixture manifest validator and Chromium import-to-print/PDF integration test. The committed protocol-2 fixture is synthetic, not a live ChatGPT capture. Sanitized live evidence and manual transcript/preview/PDF comparison remain open.

### Phase 4 — typed failure guidance
Implemented stable error codes and distinct recovery guidance for upstream failures, unavailable shares, unsupported formats, malformed data, size limits, disabled retrieval and local capture errors. Manual retry is user-controlled and offered only for transient failures.

### Phase 5 — hosting-policy guard and documentation alignment
Implemented a fail-closed guard that blocks optional server-side share retrieval on Vercel even when the opt-in flag is set. The API exposes the reason, tests prove no outbound fetch occurs in Vercel mode, and the feasibility/architecture/README documentation now agrees with the actual browser-local collector and hosting boundary.

### Phase 6 — P0 live-fixture intake and sanitization
Implemented a local-only intake tool for the observed `__WEB_MOBILE_DATA__` protocol-2 envelope. It strips unrelated HTML/scripts, sanitizes conversation values and identifiers while retaining structural fields and selected Markdown block shapes, creates a digest-pinned manifest template, and can capture a sanitized `not_found` error fixture with its observed status. The validator now checks expected-error fixtures separately from successful conversation/print fixtures.

The community report publishes only a simplified protocol envelope and anonymized status measurements, not a complete HAR or full successful response. Therefore, this phase prepares the real-fixture workflow but does not claim that a live capture has been obtained.

## Open acceptance gates

- A complete sanitized current live successful share fixture is still required. Synthetic data must not be relabeled as live evidence.
- A sanitized live `not_found`/503 response should be captured separately when available; it must preserve only the error shape and observed status.
- Manually compare a live successful fixture's message count/order, preview, and generated PDF against the original share before setting the manual-check flags.
- Actual Vercel deployment, independent host-policy review, Firefox/Safari print validation, and public release need explicit owner approval.
