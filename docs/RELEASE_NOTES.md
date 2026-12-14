# Release notes — current engineering status

## Phase 1: shared-link ingestion repair

Implemented on branch `fix/shared-link-ingestion-phase-1`:

- split local HTML/payload parsing from remote retrieval;
- recognize the reported `#__WEB_MOBILE_DATA__` protocol-2 envelope for supported message records;
- normalize `linear_conversation` alongside `mapping/current_node`;
- concatenate multi-chunk React Router Turbo Stream enqueue strings before parsing;
- parse simple deferred graph lines;
- raise the bounded parser and opt-in retrieval ceiling from 2 MB to 8 MB;
- classify 404/410, upstream 5xx, too-large, unsupported format, and invalid payload separately;
- make server-side share retrieval disabled by default;
- update browser capture to copy the embedded payload when present, otherwise a DOM-only snapshot that may be partial;
- add deterministic compatibility regression tests.

The existing PDF renderer, print route, and print controls are intentionally preserved.


## Phase 2: bounded long-thread browser capture

Implemented on branch `feat/phase-2-long-thread-capture`:

- upgrade the one-shot DOM fallback into a user-visible collector modeled on the extension's reliability helpers;
- use primary role selectors first and `data-turn` fallbacks only when primary markers are absent;
- discover stable per-message IDs, role-scoped group keys, turn IDs and source ordinals;
- traverse virtualized history with overlapping windows and stable order merging;
- wait for mutations and refresh previously captured records when lazy content grows;
- verify the newest tail and oldest beginning with repeated stable passes;
- detect missing ordinal ranges and retry suspected jumps with rollback plus smaller overlapping recovery windows;
- preserve the user's original scroll position using a stable visible anchor and positional fallback;
- add progress/cancel controls, HTML file fallback, and bounded message/byte/duration budgets;
- pass capture diagnostics into the importer and downgrade count mismatches, weak IDs, cancellations and unresolved gaps to `known-partial`;
- add unit, importer and Playwright virtualized-history/cancellation tests.

The complete Phase 2 behavior and its limits are documented in [Phase 2 long-thread capture](PHASE_2_FULL_CAPTURE.md).


## Phase 3: import-to-print parity acceptance

Implemented on branch feat/phase-3-import-print-parity:

- add a manifest-driven validator for fixture classification, detected source protocol, expected message count/order/roles/IDs, content markers/digests, and rich-block types;
- validate the print-job normalization boundary to ensure it preserves the normalized transcript;
- add a clearly labelled synthetic protocol-2 fixture and regression tests for repeated messages, ordering, and integrity mismatches;
- add a Playwright import-to-PDF test through the website's local HTML file-import UI;
- document the sanitized-live-fixture contract and a --require-live gate.

This phase establishes reproducible integration evidence. It does not claim live compatibility because no complete sanitized current ChatGPT share HTML was available in the repository during implementation.

## Phase 4: typed import failures and recovery guidance

Implemented on branch feat/phase-4-import-failure-guidance:

- add a typed error catalogue for server share import and local capture;
- make disabled server retrieval explicit in the API response;
- preserve HTTP status and validate API/model responses at the browser boundary;
- show distinct guidance for upstream outage/timeout, missing shares, blocked requests, unsupported formats, malformed payloads, size/complexity limits, invalid links, and local capture failures;
- add a deliberate retry action only for transient failures;
- map request timeout to UPSTREAM_TIMEOUT;
- add unit/API/Playwright coverage for separate error states and retry recovery.

Server-side retrieval remains disabled by default. A sanitized current live share fixture is still required before claiming compatibility with undocumented response variants.

## Not yet production-certified

- The complete mobile message schema is not confirmed by a sanitized real ChatGPT response fixture.
- The website collector is a bounded bookmarklet adaptation, not a permanent guarantee against future ChatGPT DOM/virtualization changes.
- Upstream ChatGPT share URLs may return 503; parser changes cannot recover a transcript that was not returned.
- Live share-to-PDF end-to-end behavior and manual PDF visual inspection remain outstanding.
- Server-side retrieval must not be enabled on Vercel without explicit confirmation that the hosting policy permits it.

Run `npm run check` and `npm run test:browser` in CI. A green deterministic CI run does not establish compatibility with every live ChatGPT share format.
