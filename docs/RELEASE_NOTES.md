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


## Phase 5: hosting-policy guard and documentation alignment

Implemented on branch feat/phase-5-vercel-retrieval-policy-guard:

- add a fail-closed runtime guard that blocks optional server-side ChatGPT share retrieval when Vercel environment markers or the x-vercel-id request header are present;
- make Vercel detection override SHARED_LINK_SERVER_FETCH_ENABLED=true;
- preserve default-off behavior outside Vercel;
- expose the effective retrieval mode in the shared-link inspection API;
- align the README, architecture, roadmap and feasibility documents with the implemented browser-local collector and hosting boundary.

The Phase 5 PR passed Node tests, TypeScript, ESLint, production build, and the Chromium browser/print/PDF suite. The change is merged to main. See docs/PHASE_5_HOSTING_POLICY_GUARD.md.

## Phase 6: P0 live-fixture intake and sanitization

Implemented on branch feat/phase-6-live-fixture-intake:

- add a local-only sanitizer for the observed protocol-2 __WEB_MOBILE_DATA__ script;
- strip the surrounding HTML and unrelated scripts, replace identifiers, URLs, timestamps, asset pointers and transcript strings, and preserve the supported message envelope and selected rich-content structure;
- sanitize kind:not_found errors down to the protocol, error kind and observed failedEntity status;
- generate digest-pinned manifest templates with all manual acceptance flags initially false;
- extend validate:share-fixture to check expected live error responses separately from successful transcript/print handoff fixtures;
- add a clearly labelled synthetic mobile 503 fixture and sanitizer tests.

This phase adds the tools needed to create a safe representative fixture. It does not claim that a current live capture has been obtained. The original December 4, 2026 community report provides only simplified protocol/status evidence, not the raw successful HTML or complete live message schema. A user-authorized live fixture and manual source/preview/PDF comparison remain open.
