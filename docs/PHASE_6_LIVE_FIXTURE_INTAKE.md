# Phase 6 — P0 real-fixture intake and sanitization

**Status:** intake tooling implemented; live-source evidence still pending.

The original repository audit prioritizes real sanitized fixtures before production certification. It asks for a successful current share response, a protocol-2 mobile-data response, and a failed 503 response with all conversation content, identifiers, tokens, request IDs and personal information removed. It also calls for separate split Turbo Stream and `linear_conversation` cases. The existing compatibility suite already covers split enqueue chunks, deferred lines, `linear_conversation`, the 8 MB boundary, and a synthetic protocol-2 success/503 envelope. This phase does not duplicate those tests.

## What this phase adds

- A local-only `sanitize:share-fixture` command for `script#__WEB_MOBILE_DATA__` with `conversationSourceProtocol: "2"`.
- A minimal sanitized output document that drops the rest of the original HTML and unrelated scripts/metadata.
- Recursive replacement of conversation IDs, message IDs, request identifiers, URLs, asset pointers, timestamps, and transcript strings while retaining supported role/channel/content metadata and array order.
- Markdown-aware placeholders for headings, lists, tables, code fences, links, images and math, so the sanitized import still exercises representative renderer structures.
- Safe handling for `kind: "not_found"`: output keeps only protocol, kind, failedEntity.kind, and the observed status.
- A generated manifest template with SHA-256 and observed response status. Human review flags always start false.
- An error-fixture mode in `validate:share-fixture`, which checks expected parser failures separately from successful transcript/print fixtures.
- A synthetic protocol-2 503 fixture for deterministic regression coverage. It is explicitly synthetic.

## Capture and sanitize

Only use a public share or response that you are authorized to inspect. Capture the HTML locally with the website bookmarklet or save the document response body from DevTools. Do not upload a raw HAR, browser profile, cookies, or unredacted page into GitHub.

For a successful protocol-2 response:

~~~bash
npm run sanitize:share-fixture -- path/to/private-capture.html path/to/sanitized-share.html path/to/share.manifest.json --http-status 200 --captured-at 2026-12-14T10:00:00Z
~~~

For a captured 503 error document:

~~~bash
npm run sanitize:share-fixture -- path/to/private-error.html path/to/sanitized-error.html path/to/error.manifest.json --http-status 503 --captured-at 2026-12-14T10:05:00Z
~~~

The HTTP status must be the observed DevTools document response status. For `kind: "not_found"`, it must also match `failedEntity.status`; inconsistent evidence is rejected. A successful but unsupported mobile message shape is retained as a sanitized live-error fixture with the actual importer error code, rather than silently discarded.

The tool refuses non-protocol-2 input. That is intentional: generic redaction can destroy unknown fields or leave secrets behind. A different observed protocol needs its own versioned sanitizer and fixture contract.

## Human acceptance

The generated manifest pins the sanitized bytes but sets manual checks to false. For a successful fixture, compare the sanitized count/order against the original source, then check the website preview and generated PDF before setting `messageCountAndOrder`, `previewReviewed`, and `pdfReviewed` to true. For an error fixture, verify DevTools status and sanitized error structure, then set `responseStatusAndShape` to true. Run the fixture validator with `--require-live` only after those checks.

A manifest flag is an operator attestation, not proof. The validator cannot recover the original transcript or independently certify that the redaction preserved every semantic feature.

## Current evidence limitation

The December 4, 2026 OpenAI Developer Community report publishes response measurements and a simplified protocol-2 envelope, but not the complete successful HTML/message schema or raw HAR. It reports a 200 response around 5.88 MB with 144 messages and two 503 responses with a `not_found` payload. That is useful observed evidence, not a fixture. The current checked-in 503 file is synthetic, and there is still no sanitized live successful or failed response in the repository.

Source: [Community report — ChatGPT shared conversation links returning HTTP 503](https://community.openai.com/t/chatgpt-shared-conversation-links-returning-http-503-har-analysis-and-reproducible-bug-report/1424892).

## Phase 6 validation

- Sanitizer tests assert removal of private-looking IDs, URLs, request/session values and transcript strings while preserving normalized order and rich block types.
- Error sanitizer tests assert that the `not_found` output contains only the protocol/error/status fields.
- Validator tests cover a synthetic 503 fixture and the live-error manifest requirements.
- Existing `npm run check` and Chromium `npm run test:browser` remain the required regression gates.

The live fixture requirement itself remains open until an authorized current share capture is supplied and manually compared. Do not mark the website live-compatible based only on this tooling or CI.
