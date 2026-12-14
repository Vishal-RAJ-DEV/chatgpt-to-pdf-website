# Phase 3 — import-to-print parity and live-fixture acceptance

**Scope:** prove that a captured share-page fixture is normalized in the intended order and that the same messages reach the browser print/PDF pipeline. This phase does not rewrite the PDF renderer or enable server-side retrieval.

## Why this phase exists

The repository audit found that the mobile-payload tests were hand-authored compatibility fixtures and that the shared-link browser test stubbed the inspection API. Phase 1 added payload adapters and Phase 2 added long-thread DOM capture, but neither alone proved that a current share page retains the same message count and order from local import through print preview and PDF.

The December 4, 2026 community report describes a protocol-2 mobile-data envelope but deliberately omits a complete message schema and conversation content. That evidence is not an official API contract. This phase therefore does not guess an undocumented schema or label a hand-authored example as a live capture.

## What is included

- A fixture manifest format that classifies samples as synthetic or sanitized live captures.
- A validator command that invokes the actual local share-page importer.
- Assertions for detected source protocol, title, message count, role order, stable IDs, text markers or digests, and required rich-block types.
- A second validation through the existing print-job normalization boundary. It fails if message count, identity, role/order, plain text, or rich block structure changes before print.
- A synthetic protocol-2 regression fixture with consecutive same-role messages, repeated identical user prompts, assistant rich content, a list, and a code block.
- A synthetic `kind: "not_found"` / `failedEntity.status: 503` error fixture that verifies the upstream error contract separately from successful print handoff.
- A Chromium test that imports the HTML file through the real website input, opens the real print page, generates a PDF, and verifies selectable text and message order.

The committed samples are intentionally synthetic. They check the integration against the currently supported parser contract; they do not establish that a live ChatGPT share currently uses this exact schema.

## Run the fixture validator

Run the success fixture check:

~~~bash
npm run validate:share-fixture -- tests/fixtures/share-mobile-v2.synthetic.html tests/fixtures/share-mobile-v2.synthetic.manifest.json
~~~

Run the error fixture check:

~~~bash
npm run validate:share-fixture -- tests/fixtures/share-mobile-v2-not-found-503.synthetic.html tests/fixtures/share-mobile-v2-not-found-503.synthetic.manifest.json
~~~

Run the normal quality checks and browser suite:

~~~bash
npm run check
npm run test:browser
~~~

The validator prints JSON diagnostics with the detected source protocol, fixture SHA-256, message count and role sequence, unique identity count, per-message plain-text digests, rich-block types, parser warning count, and print-handoff result. For error fixtures it reports the expected importer code and the source status; PDF handoff is correctly marked not applicable.

## Sanitized live fixture contract

A successful live manifest uses:

- schemaVersion: 1;
- classification: sanitized-live-share;
- sourceProtocol matching the detected HTML format;
- fixtureSha256 matching the exact sanitized HTML bytes;
- sourceEvidence.capturedAt as an ISO timestamp;
- sourceEvidence.captureMethod describing the user-initiated browser capture;
- sourceEvidence.responseStatus containing the observed HTTP 2xx document response;
- sourceEvidence.manualChecks.messageCountAndOrder: true;
- sourceEvidence.manualChecks.previewReviewed: true;
- sourceEvidence.manualChecks.pdfReviewed: true;
- expected.title, expected.messageCount, and an ordered expected.messages array;
- each expected message's role and, where stable, its sanitized id;
- optional textIncludes, plainTextSha256, and requiredBlockTypes assertions.

A live error manifest uses classification sanitized-live-error and records expected.errorCode, expected.responseStatus, and (for a mobile `not_found` payload) expected.failedEntityStatus. It also requires sourceEvidence.responseStatus and a human-set sourceEvidence.manualChecks.responseStatusAndShape flag. It does not claim preview/PDF parity for an error page.

The manual-check fields are operator attestations, not cryptographic proof. The fixture digest pins the reviewed sanitized artifact; the ordered manifest records the comparison that was performed. Do not set a live classification or manual flags for a hand-authored, inferred, or guessed sample.

## Capturing and sanitizing responsibly

Only capture a conversation you are authorized to access. Prefer a public share page and a user-initiated save from your own browser. Do not provide ChatGPT cookies, passwords, session tokens, private `/c/` URLs, or private API responses.

For the observed protocol-2 mobile payload, run the local sanitizer:

~~~bash
npm run sanitize:share-fixture -- path/to/private-capture.html path/to/sanitized-share.html path/to/share.manifest.json --http-status 200 --captured-at 2026-12-14T10:00:00Z
~~~

For a captured `kind: "not_found"` response, pass the actual DevTools document status (for example, `--http-status 503`). The sanitizer emits only the protocol, `kind`, `failedEntity.kind`, and status for this error shape. It rejects a mismatch between the HTTP status and `failedEntity.status`.

The sanitizer is deliberately local-only and only accepts `#__WEB_MOBILE_DATA__` protocol 2. It strips the rest of the page, including unrelated scripts and metadata; replaces IDs, URLs, timestamps, asset pointers and text; and keeps message array order, role/channel metadata and selected Markdown structures. For unrecognized input formats, it refuses to guess. Keep the original capture private; only inspect, validate and commit the sanitized output.

The command creates a manifest with all manual-check flags set to false. Before changing them:

1. Compare the sanitized message count and role order to the original share.
2. Review the imported website preview against the original transcript.
3. Generate the PDF and check message order and readable/selectable text.
4. For an error fixture, compare the DevTools document status and preserved error shape.
5. Only then set the relevant manual-check flags to true and run the validator with `--require-live`.

## Acceptance checklist

A live successful fixture is accepted only after a human checks all of the following against the original share:

- imported message count matches the visible source transcript;
- role order matches, including consecutive same-role messages and repeated identical text;
- hidden/system/reasoning/tool-only messages are not misattributed;
- code, lists, tables, math, links, and supported media structures survive normalization where present;
- preview order matches the source transcript;
- generated PDF order and readable/selectable text match the imported transcript;
- unavailable media and unsupported variants are surfaced as warnings or placeholders.

A live error fixture is accepted only when the actual document status matches the recorded response status and the sanitized mobile error structure reproduces the corresponding importer failure.

The validator verifies the fixture manifest, normalized result, error mapping, and print handoff deterministically. It cannot independently inspect a human's original ChatGPT page; manual comparison remains necessary.

## Hosting and privacy boundary

The preferred architecture remains browser-local capture, local parsing, and browser print. Server-side share retrieval remains disabled by default and is blocked on Vercel. No ChatGPT credentials, cookies, session tokens, or private conversation URLs should enter a fixture.

## Reference implementations

- Repository audit report, especially P0 fixture requirements and the missing regression-test list.
- Website adapters in src/lib/extractors/shared-page-import.ts.
- Website collector contract in docs/PHASE_2_FULL_CAPTURE.md.
- Extension semantic selectors and identity rules in src/providers/chatgpt/chatgptSelectors.ts and chatgptDomUtils.ts.
- Extension history collection in src/providers/chatgpt/chatgptCollector.ts.
- Extension normalization in src/providers/chatgpt/chatgptExtractor.ts and chatgptParser.ts.
