# ChatGPT to PDF — Web

A browser-based tool for importing a ChatGPT conversation, reviewing its structured content, and saving it as a selectable-text PDF through the browser's native print dialog.

This is an independent project and is not affiliated with or endorsed by OpenAI.

## Current shared-conversation workflow

The recommended flow is user-initiated and browser-local:

1. Paste a public `https://chatgpt.com/share/<uuid>` link into the website.
2. Open that share in ChatGPT.
3. Activate the **Capture ChatGPT** bookmarklet from the website.
4. Return to the website and choose **Import captured conversation**.
5. Review the imported messages and warnings, then open the print preview and choose **Save as PDF**.

The bookmarklet prefers the embedded `#__WEB_MOBILE_DATA__` conversation payload when available. Otherwise it runs a bounded browser-local long-thread collector: overlapping scroll windows, DOM-mutation settling, stable message identities, continuity and ordinal-gap checks, beginning/tail verification, cancellation, and scroll-position restoration. Captures that cannot satisfy the completeness checks remain visibly marked as partial. See [Phase 2 long-thread capture](docs/PHASE_2_FULL_CAPTURE.md).

**Server-side share retrieval is disabled by default and blocked on Vercel deployments, even when the opt-in environment flag is set.** The API still validates public-share URL syntax. Outside Vercel, the optional remote-fetch helper is available only for controlled testing or a hosting provider whose policy has been explicitly checked. Prefer local capture and ChatGPT's own data export.

No ChatGPT cookies, passwords, or session tokens are requested or forwarded. The bookmarklet does not fetch remote content or send conversation data to the website server.

## Import compatibility

The local, inert HTML parser supports:

- `#__WEB_MOBILE_DATA__` with protocol version 2 and a supported `conversation.messages` schema;
- React Router Turbo Stream data, including concatenated `streamController.enqueue(...)` string chunks and supported deferred graph lines;
- `mapping/current_node` and `linear_conversation` message roots;
- legacy `__NEXT_DATA__` JSON;
- static role-marked HTML as a fallback.

Imported messages are converted into the website's normalized `ConversationData` model and validated before preview/print. Unknown payload versions and unrecognized message shapes return explicit errors instead of pretending that an empty transcript was imported.

The full current ChatGPT mobile message schema is not an official stable API and has not yet been confirmed with a complete sanitized live fixture. This parser therefore supports known, tested forms and rejects unknown forms explicitly.

## Phase 3 acceptance and parity checks

Phase 3 adds a manifest-driven fixture validator and a browser test that carries a local share-page HTML file through the website import UI, print preview, and generated PDF. It checks ordered roles/IDs, content markers and rich-block types, then verifies that the print handoff and PDF retain the message sequence. The committed sample is explicitly synthetic; a sanitized current share capture is still required before claiming live compatibility. See [Phase 3 import-to-print parity](docs/PHASE_3_IMPORT_PRINT_PARITY.md).

Run the fixture check with:

```bash
npm run validate:share-fixture -- tests/fixtures/share-mobile-v2.synthetic.html tests/fixtures/share-mobile-v2.synthetic.manifest.json
```

## Phase 4 failure handling

Shared-link and local-capture errors are presented by type, not collapsed into a generic import failure. Upstream outages/timeouts, missing shares, blocked requests, unsupported formats, malformed payloads, size limits, invalid links, and disabled server retrieval each show a different explanation and next step. A manual retry is offered only for transient failures. See [Phase 4 typed import failures](docs/PHASE_4_IMPORT_FAILURE_GUIDANCE.md).

## Phase 5 hosting-policy guard

A fail-closed runtime check blocks server-side ChatGPT share retrieval whenever Vercel system environment markers or the `x-vercel-id` request header are present. This remains true even when `SHARED_LINK_SERVER_FETCH_ENABLED=true` is configured. The inspection endpoint reports the blocked reason. Browser-local capture, uploaded HTML and ChatGPT JSON export are unaffected. See [Phase 5 hosting-policy guard](docs/PHASE_5_HOSTING_POLICY_GUARD.md).

## Phase 6 real-fixture intake

The Phase 3 synthetic fixture remains a regression sample, not live compatibility evidence. Phase 6 adds a local-only sanitization command for the observed protocol-2 mobile-data script. It removes page scripts, identifiers, request data, URLs and transcript text while retaining the payload envelope, message order, role metadata, and supported rich-content structure. It also creates an incomplete manifest template for human review.

```bash
npm run sanitize:share-fixture -- ./private-capture.html ./sanitized-share.html ./share.manifest.json --http-status 200 --captured-at 2026-12-14T10:00:00Z
npm run validate:share-fixture -- ./sanitized-share.html ./share.manifest.json --require-live
```

For a captured `kind: "not_found"` response, pass the observed response status (for example, `--http-status 503`). The sanitizer outputs only the protocol, error kind and status. It supports only `#__WEB_MOBILE_DATA__` protocol 2; other formats are rejected rather than blindly redacted. Manual checks are initially false and must only be set true after comparing the sanitized artifact with the original source, preview and PDF. Keep the original capture private and never commit it. See [Phase 6 live-fixture intake](docs/PHASE_6_LIVE_FIXTURE_INTAKE.md).

## PDF output

The PDF renderer is kept separate from ChatGPT-specific ingestion. It renders normalized conversation content such as:

- headings, paragraphs, emphasis, links, lists, quotes and tables;
- code blocks, language labels and syntax tokens;
- LaTeX / KaTeX and supported MathML;
- supported images, SVG diagrams, layouts and static controls;
- light/dark page themes, A4/Letter, margins, fonts and code wrapping.

The website opens a same-origin print page and invokes the browser print dialog. It does not generate a server-side binary PDF file. Opening the preview loads online images automatically and contacts their hosts. Importing alone does not request those images.

## Relationship to the browser extension

The working reference implementation is [FINAL-chatgpt-to-pdf-version](https://github.com/Vishal-RAJ-DEV/FINAL-chatgpt-to-pdf-version).

The extension can inspect the active ChatGPT tab DOM, use semantic selectors, detect streaming, and scroll through virtualized history with overlapping captures, mutation waits, stable message identities, continuity checks and scroll restoration. The website cannot access the user's active tab from its server. Its user-initiated bookmarklet ports a bounded version of that collection strategy for public share pages. It remains deliberately conservative: unknown identities, unresolved gaps, timeouts and cancellations are reported as partial rather than certified complete.

The website reuses the extension's provider-neutral conversation model and semantic PDF-rendering approach where practical. The renderer is not the primary cause of shared-link retrieval failures.

## Bounded parsing and limitations

The local HTML parser and opt-in fetch helper use an 8 MB ceiling. Independent graph entry/read/depth budgets, HTML node/depth limits, message limits and normalized importer text budgets remain active.

Some public shares may return HTTP 503 or other upstream failures before a transcript is supplied. No parser can recover content the upstream service did not return. The website distinguishes upstream failure, missing share, oversized input, unsupported format and invalid payload.

The DOM collector is bounded to 10,000 messages, 8 MB of captured HTML and 10 minutes. It may still return a partial result when ChatGPT changes its DOM, stable IDs are missing, lazy history cannot be loaded, or continuity cannot be bridged. Review the completeness state and warnings; use the extension or an official ChatGPT data export when the page capture cannot be verified.

## Development

Requirements: Node.js 22.12+ and npm.

```bash
npm ci
npm run dev
```

Open http://localhost:3000.

Quality checks:

```bash
npm run check
npx playwright install chromium
npm run test:browser
```

`npm run check` runs unit tests, TypeScript, ESLint and the Next.js production build. `npm run test:browser` runs Playwright browser/print/PDF coverage.

## API routes

- `/` — landing page and conversation import workflows.
- `/api/health` — service health.
- `/api/shared-link/inspect` — strict public-share URL validation; remote retrieval stays disabled unless explicitly configured off Vercel.
- `/print` — isolated browser-side printable document.
- `/privacy` — privacy notes.

## Deployment

The repository includes Next.js/Vercel configuration, but a green build is not deployment approval. On Vercel, server-side ChatGPT share retrieval is blocked by the application regardless of its environment flag. Prefer local capture and official user exports.

## License

No open-source license has been selected for this repository.
