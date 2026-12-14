# Shared-link feasibility and deployment decision

**Updated:** 14 December 2026

## What a shared URL does and does not guarantee

A `https://chatgpt.com/share/<uuid>` URL identifies a public share page when the share is available. It is not a documented, stable transcript API. The share can be unavailable, access-restricted, deleted, blocked, or returned in a changing internal page format. Private `/c/<id>` conversations are not accessible to this website merely from a URL.

The website must not request ChatGPT passwords, cookies, or session tokens.

## Evidence and remaining uncertainty

The repository audit records a December 4, 2026 community HAR report describing:

- a `#__WEB_MOBILE_DATA__` script with `conversationSourceProtocol: "2"`;
- a `kind: "conversation"` envelope and a `conversation.messages` collection;
- a successful page response reported at approximately 5.88 MB;
- separate requests that returned HTTP 503 and a `kind: "not_found"` payload.

This is community-provided implementation evidence, not an official OpenAI API contract. The report does not provide a complete message schema. The Phase 1 adapter therefore normalizes only the supported export-like message records and deliberately returns `UNSUPPORTED_SHARE_FORMAT` for unfamiliar variants.

## Chosen product architecture

**Preferred:** user-initiated browser-local capture or ChatGPT's own data export, followed by local parsing and browser print.

The capture bookmarklet:

1. runs only when the user activates it while viewing a ChatGPT share page;
2. copies the embedded mobile payload if present;
3. otherwise copies the visible, currently mounted DOM;
4. does not fetch a URL, access cookies, or transmit conversation data to the website server.

The DOM fallback is potentially partial because the website bookmarklet does not yet port the extension's long-thread scroll / overlap / continuity collector.

**Server-side retrieval:** disabled by default. It exists only behind `SHARED_LINK_SERVER_FETCH_ENABLED=true` for controlled use on a hosting provider that has explicitly permitted it. Do not enable it on Vercel without resolving the policy question first.

Vercel's Acceptable Use Policy lists scraping and proxying among prohibited activities: https://vercel.com/legal/acceptable-use-policy. The website's deployment architecture must be reviewed against the current policy before using any remote share-page fetch.

## Parser compatibility implemented in Phase 1

- `__WEB_MOBILE_DATA__` protocol envelope version 2;
- `mapping/current_node` and `linear_conversation` roots;
- concatenation of split `streamController.enqueue(...)` chunks;
- bounded handling of simple deferred Turbo Stream graph lines;
- explicit errors for upstream failure, too-large input, unsupported format, and invalid normalized conversation.

The old 2 MB ceiling was raised to a bounded 8 MB candidate limit in the local parser and opt-in fetch path, with node/graph/depth/message limits preserved.

## What is not yet verified

- A complete sanitized current live `__WEB_MOBILE_DATA__` response has not yet been committed as a fixture.
- Every current ChatGPT share message variant is not guaranteed to normalize.
- Browser capture of DOM-only virtualized long conversations is not yet equivalent to the extension's full collector.
- Real share URLs may still return 503; this is upstream availability, not a parser defect.
- A live end-to-end share-to-PDF test was not part of the deterministic CI suite.

## Revisit criteria

Do not call automatic share-link conversion production-ready until a sanitized current share fixture is tested, imported counts/order are compared to the visible source, PDF content is inspected, upstream failure handling is verified, and the hosting/deployment approach is approved.


## Phase 3 acceptance status

A reproducible fixture validator now checks the actual local importer and print-job handoff, and a Chromium test exercises the local HTML-file import through generated PDF. The committed protocol-2 fixture is synthetic. It is intentionally not presented as evidence of a current ChatGPT response schema. A sanitized live capture with a matching SHA-256 manifest and manual message-count/order, preview, and PDF review remains an outstanding acceptance requirement. See PHASE_3_IMPORT_PRINT_PARITY.md.


## Phase 4 failure presentation

The API now labels disabled retrieval distinctly and the browser maps stable error codes to separate recovery guidance for upstream outages/timeouts, missing shares, blocked requests, unsupported formats, malformed payloads, safety limits, and invalid data. Manual retry is user-triggered and offered only for transient failures. This improves diagnosis but does not make a 503 recoverable or establish live payload compatibility. The Phase 3 sanitized-live fixture and manual transcript/PDF comparison remain outstanding.

See docs/PHASE_4_IMPORT_FAILURE_GUIDANCE.md.
