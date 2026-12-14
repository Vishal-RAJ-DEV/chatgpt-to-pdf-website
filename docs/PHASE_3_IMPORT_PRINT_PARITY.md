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
- A Chromium test that imports the HTML file through the real website input, opens the real print page, generates a PDF, and verifies selectable text and message order.

The committed sample is intentionally synthetic. It checks the integration against the currently supported parser contract; it does not establish that a live ChatGPT share currently uses this exact schema.

## Run the fixture validator

Run the command on the committed synthetic fixture:

~~~bash
npm run validate:share-fixture -- tests/fixtures/share-mobile-v2.synthetic.html tests/fixtures/share-mobile-v2.synthetic.manifest.json
~~~

Run the normal quality checks and browser suite:

~~~bash
npm run check
npm run test:browser
~~~

The validator prints JSON diagnostics with the detected protocol, fixture SHA-256, message count and role sequence, unique identity count, per-message plain-text digests, rich-block types, parser warning count, and print-handoff result. It does not print conversation message bodies.

Use the live gate with a sanitized capture:

~~~bash
npm run validate:share-fixture -- path/to/sanitized-share.html path/to/share.manifest.json --require-live
~~~

The command exits non-zero when supplied a synthetic fixture or a live manifest missing the required evidence.

## Sanitized live fixture contract

A live manifest uses:

- schemaVersion: 1;
- classification: sanitized-live-share;
- sourceProtocol matching the detected HTML format;
- fixtureSha256 matching the exact sanitized HTML bytes;
- sourceEvidence.capturedAt as an ISO timestamp;
- sourceEvidence.captureMethod describing the user-initiated browser capture;
- sourceEvidence.manualChecks.messageCountAndOrder: true;
- sourceEvidence.manualChecks.previewReviewed: true;
- sourceEvidence.manualChecks.pdfReviewed: true;
- expected.title, expected.messageCount, and an ordered expected.messages array;
- each expected message's role and, where stable, its sanitized id;
- optional textIncludes, plainTextSha256, and requiredBlockTypes assertions.

The manual-check fields are operator attestations, not cryptographic proof. The fixture digest pins the reviewed sanitized artifact; the ordered manifest records the comparison that was performed. Do not set the live classification or manual flags for a hand-authored, inferred, or guessed sample.

## Capturing and sanitizing responsibly

Only capture a conversation you are authorized to access. Prefer a public share page and a user-initiated save from your own browser. Do not provide ChatGPT cookies, passwords, session tokens, private /c/ URLs, or private API responses.

Before committing a fixture:

1. Preserve the actual script envelope, relevant message-field names, array order, content structure, and representative rich-content types.
2. Replace message text with neutral markers while preserving structure and relevant string/array types.
3. Replace conversation IDs, message IDs, share IDs, account identifiers, asset pointers, external URLs, timestamps, request IDs, and personal data.
4. Remove unrelated analytics, cookies, tracking identifiers, and unrelated scripts.
5. Recalculate the manifest SHA-256 after sanitization.
6. Compare the original transcript to the sanitized fixture before setting the manual-check flags. Preserve enough ordered markers to prove each distinct message remains represented.

Do not flatten the fields whose compatibility is being tested. If sanitization makes the fixture unrepresentative, do not classify it as live evidence.

## Acceptance checklist

A live fixture is accepted only after a human checks all of the following against the original share:

- imported message count matches the visible source transcript;
- role order matches, including consecutive same-role messages and repeated identical text;
- hidden/system/reasoning/tool-only messages are not misattributed;
- code, lists, tables, math, links, and supported media structures survive normalization where present;
- preview order matches the source transcript;
- generated PDF order and readable/selectable text match the imported transcript;
- unavailable media and unsupported variants are surfaced as warnings or placeholders.

The validator verifies the fixture manifest, normalized result, and print handoff deterministically. It cannot independently inspect a human's original ChatGPT page; manual comparison remains necessary.

## Hosting and privacy boundary

The preferred architecture remains browser-local capture, local parsing, and browser print. Server-side share retrieval remains disabled by default. Do not enable remote share retrieval on Vercel without written clarification from the hosting provider.

## Reference implementations

- Repository audit report and its Phase 3 acceptance criteria.
- Website adapters in src/lib/extractors/shared-page-import.ts.
- Website collector contract in docs/PHASE_2_FULL_CAPTURE.md.
- Extension semantic selectors and identity rules in src/providers/chatgpt/chatgptSelectors.ts and chatgptDomUtils.ts.
- Extension history collection in src/providers/chatgpt/chatgptCollector.ts.
- Extension normalization in src/providers/chatgpt/chatgptExtractor.ts and chatgptParser.ts.
