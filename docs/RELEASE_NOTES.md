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

## Not yet production-certified

- The complete mobile message schema is not confirmed by a sanitized real ChatGPT response fixture.
- DOM-only browser capture does not yet implement the extension's full scroll-and-verify collector for virtualized long conversations.
- Upstream ChatGPT share URLs may return 503; parser changes cannot recover a transcript that was not returned.
- Live share-to-PDF end-to-end behavior and manual PDF visual inspection remain outstanding.
- Server-side retrieval must not be enabled on Vercel without explicit confirmation that the hosting policy permits it.

Run `npm run check` and `npm run test:browser` in CI. A green deterministic CI run does not establish compatibility with every live ChatGPT share format.
