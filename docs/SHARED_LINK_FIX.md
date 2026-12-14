# Shared-link import — Phase 1 repair

**Status:** compatibility work implemented on `fix/shared-link-ingestion-phase-1`. This is not a claim of universal compatibility with every ChatGPT share response.

## Current supported flow

1. The user validates a public `https://chatgpt.com/share/<uuid>` URL.
2. Server-side retrieval is **disabled by default**. The UI offers the user-initiated ChatGPT browser bookmarklet instead.
3. The bookmarklet prefers an embedded `#__WEB_MOBILE_DATA__` payload when present. Otherwise it runs the Phase 2 bounded long-thread DOM collector, scanning overlapping windows and verifying continuity before reporting completeness.
4. The website parses the copied HTML locally, converts supported messages into the existing `ConversationData` model, validates the model and reuses the existing preview / print / PDF renderer.
5. The PDF is produced by the browser's native **Save as PDF** workflow.

The bookmarklet does not fetch a remote URL, read cookies, or send conversation content to the website server.

## Phase 1 parser changes

The parser is split into two modules:

- `src/lib/extractors/shared-page-import.ts` performs local, inert HTML parsing and normalization.
- `src/lib/extractors/shared-link-import.ts` contains the separately gated server fetch helper.

The local parser now:

- recognizes the reported `script#__WEB_MOBILE_DATA__` envelope when `conversationSourceProtocol` is `"2"` / `2`, `kind` is `conversation`, and a supported `conversation.messages` array is supplied;
- reports embedded `kind: "not_found"` server failures distinctly, including 503;
- supports `mapping/current_node` and `linear_conversation` roots;
- concatenates decoded `streamController.enqueue(...)` string chunks before parsing the Turbo Stream graph;
- handles simple deferred `P<index>:` lines when the deferred payload is a flattened graph;
- keeps repeated same-text messages separate by assigning source-position identities in the linear adapter;
- uses bounded HTML, graph, traversal, depth, and message limits;
- never evaluates JavaScript from the captured HTML.

**Important schema limitation:** the December 4, 2026 community report showed the mobile script envelope but did not publish a complete message schema. The adapter accepts the supported ChatGPT export-like message record form (`author.role` plus structured `content`) and returns an explicit unsupported-format error for other shapes. A sanitized real-world fixture is still required to verify all current message variants.

## Bounded limits

The local share HTML limit and the opt-in server helper's streamed response limit are 8,000,000 bytes/characters (the local tree/probe layers use an 8,000,000-character guard). These are deliberately bounded candidate limits informed by a reported 5.88 MB response, not an unlimited allowance. Other protections remain active: graph entry/read/depth limits, HTML node/depth limits, message limits, and the existing importer text budget.

## Server retrieval and hosting

`POST /api/shared-link/inspect` still validates the URL. A request with `retrieve: true` does **not** contact ChatGPT unless `SHARED_LINK_SERVER_FETCH_ENABLED=true` is explicitly set.

Do not enable that flag on Vercel without written confirmation that this use is permitted under the applicable hosting policy. Vercel's Acceptable Use Policy lists scraping and proxying among prohibited activities. A public URL is not, by itself, permission to use a hosting provider as a remote-page retrieval proxy.

The feature flag exists for controlled testing or a hosting environment that has approved the use. It is not the recommended production path.

## Error handling

The fetcher distinguishes:

- `SHARE_NOT_FOUND`: HTTP 404/410;
- `UPSTREAM_UNAVAILABLE`: HTTP 5xx or a mobile payload with `failedEntity.status >= 500`;
- `SHARE_UNAVAILABLE`: other non-success responses;
- `SHARE_TOO_LARGE`: response exceeds the bounded limit;
- `UNSUPPORTED_SHARE_FORMAT`: a successful page uses an unknown envelope/schema;
- `INVALID_SHARE_PAYLOAD` / `INVALID_CONVERSATION_PAYLOAD`: malformed payload or a conversation that cannot be normalized.

No parser change can recover a transcript the upstream service did not return (for example, a 503 error page). The UI should direct the user to browser capture or a ChatGPT data export.

## Tests added / extended

- Mobile envelope happy path with text, Markdown lists and code;
- mobile `not_found` / 503 mapping;
- unsupported protocol and unknown message shape;
- `linear_conversation` wrappers and direct message arrays;
- repeated identical user text remains separate;
- multi-chunk Turbo Stream decoding;
- permitted local and server fixtures above the former 2 MB limit;
- server fetch 404/410/5xx and size-limit errors;
- server-fetch feature flag defaults to disabled.

These are deterministic fixtures. They do not replace a sanitized capture from a current live share or a manual end-to-end browser acceptance test.


## Phase 2 — long-thread browser capture

The initial one-shot DOM fallback has been upgraded. When the embedded transcript is unavailable, `src/lib/extractors/shared-page-capture-script.ts` runs a user-visible collector adapted from the extension's `chatgptCollector.ts`, `chatgptSelectors.ts`, and `chatgptDomUtils.ts`.

It includes:
- primary semantic selector precedence, with `data-turn` fallback only when primary role markers are absent;
- stable per-message IDs, role-scoped turn keys, turn IDs and ordinals;
- overlapping viewport capture and order merging;
- mutation-observer waits and lazy-content refresh;
- tail and beginning stability checks;
- continuity and ordinal-gap detection;
- rollback and repeated smaller recovery windows after a suspected gap;
- cancellation, duration/message/byte limits, progress reporting, and original scroll restoration.

The capture writes bounded diagnostics to a local HTML meta tag. The importer accepts `complete` only when the reported count matches the parsed message count, all message identities are strong, top/tail and continuity checks passed, and no unresolved gaps remain. Count mismatches, weak IDs, cancellations, timeouts and unresolved gaps are downgraded to `known-partial`.

See [Phase 2 long-thread capture](PHASE_2_FULL_CAPTURE.md) for the collector and verification contract. This remains a client-side DOM adaptation, not a guarantee that every future ChatGPT renderer can be collected.



## Phase 3 — import-to-print parity acceptance

Phase 3 adds a manifest-driven validator and Chromium integration test. The validator runs the existing local parser and print preparation boundary against the same fixture, checking ordered IDs and roles, content markers or digests, rich-block types, and transcript preservation into the print payload. The browser test imports a captured HTML file through the local file-import UI and checks the generated PDF for duplicate-message preservation, rich code/list content, and ordered markers.

The committed protocol-2 fixture is deliberately **synthetic**. It is not a captured ChatGPT page and is not evidence of current live schema compatibility. A sanitized live capture must be compared against the original source transcript and reviewed in the preview/PDF before it can pass the live gate. See [Phase 3 import-to-print parity](PHASE_3_IMPORT_PRINT_PARITY.md).

Run the fixture check with:

~~~bash
npm run validate:share-fixture -- tests/fixtures/share-mobile-v2.synthetic.html tests/fixtures/share-mobile-v2.synthetic.manifest.json
~~~

Use --require-live with a sanitized capture and its manifest to enforce the evidence requirements.

## Phase 4 — typed import failures and recovery guidance

The inspection API now reports SERVER_RETRIEVAL_DISABLED when a URL is valid but no server fetch is attempted. The UI maps stable API/parser error codes to distinct categories and recovery steps: upstream failure/timeout, missing share, blocked response, unsupported format, malformed payload, size/complexity limit, invalid link, and model/API validation failure. It also distinguishes local capture file errors and mismatched share-source markers.

A manual retry is shown only for transient upstream/network failures. No automatic retry loop was added, and server-side retrieval remains disabled by default. See [Phase 4 typed import failures](PHASE_4_IMPORT_FAILURE_GUIDANCE.md).


## Phase 5 — hosting-policy guard

Server-side ChatGPT share retrieval is blocked whenever Vercel environment markers or the x-vercel-id request header are present, even when SHARED_LINK_SERVER_FETCH_ENABLED=true is configured. Retrieval remains disabled by default outside Vercel. This app therefore uses the browser-local import flow on Vercel. See docs/PHASE_5_HOSTING_POLICY_GUARD.md.

## Phase 6 — P0 live-fixture intake

The original audit requires real sanitized successful and failing source fixtures before claiming live compatibility. The current committed mobile success and 503 samples remain synthetic.

Phase 6 adds a local-only sanitizer for protocol-2 __WEB_MOBILE_DATA__ captures:

~~~bash
npm run sanitize:share-fixture -- path/to/private-capture.html path/to/sanitized-share.html path/to/share.manifest.json --http-status 200 --captured-at 2026-12-14T10:00:00Z
~~~

For a captured not_found payload with an observed HTTP 503 document response, pass --http-status 503. The sanitizer requires the payload failedEntity.status to match the observed response status and emits only the error envelope/status. It rejects non-protocol-2 payloads rather than applying unsafe blind redaction.

The tool removes the original surrounding page and unrelated scripts, replaces identifiers, URLs, assets, timestamps and transcript strings, and retains only the supported envelope/structure needed by the importer. It writes a digest-pinned manifest with manual checks false. It never changes the private input. Keep raw captures and HAR files off GitHub; commit only the reviewed sanitized HTML and its manifest.

Run npm run validate:share-fixture with --require-live only after manually checking the source message count/order, website preview, and generated PDF. For an error fixture, verify the observed status and preserved error shape first. A green synthetic test does not satisfy the live-fixture requirement. See docs/PHASE_6_LIVE_FIXTURE_INTAKE.md.
