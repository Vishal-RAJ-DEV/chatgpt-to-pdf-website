# Shared-link feasibility and deployment decision

**Updated:** 14 December 2026

## What a shared URL does and does not guarantee

A `https://chatgpt.com/share/<uuid>` URL identifies a public share page when the share is available. It is not a documented, stable transcript API. A share can be unavailable, access-restricted, deleted, blocked, or returned in a changing internal page format. Private `/c/<id>` conversations are not accessible to this website merely from a URL.

The website must not request ChatGPT passwords, cookies, or session tokens.

## Evidence and remaining uncertainty

The repository audit records a December 4, 2026 community HAR report describing:

- a `#__WEB_MOBILE_DATA__` script with `conversationSourceProtocol: "2"`;
- a `kind: "conversation"` envelope and a `conversation.messages` collection;
- a successful page response reported at approximately 5.88 MB;
- separate requests that returned HTTP 503 and a `kind: "not_found"` payload.

This is community-provided implementation evidence, not an official OpenAI API contract. The report does not provide a complete message schema. The Phase 1 adapter therefore normalizes only supported export-like message records and deliberately returns `UNSUPPORTED_SHARE_FORMAT` for unfamiliar variants.

## Chosen product architecture

**Preferred:** user-initiated browser-local capture or ChatGPT's own data export, followed by local parsing and browser print.

The capture bookmarklet:

1. runs only after the user activates it while viewing a ChatGPT public share page;
2. copies the embedded mobile payload when the supported protocol and message collection are present;
3. otherwise performs a bounded scroll/overlap collection through the page's virtualized DOM;
4. waits for DOM mutations and lazy hydration, merges snapshots using stable message identities, checks continuity and ordinal gaps, and uses smaller recovery steps after a suspected gap;
5. verifies the newest tail and oldest beginning in repeated stable passes;
6. supports visible progress, cancellation, an 8 MB / 10,000-message / 10-minute work bound, and restoration of the user's original scroll position;
7. marks output as partial when identity, continuity, beginning, tail, or time-limit evidence is insufficient.

The website port follows the extension's collector strategy but is not a byte-for-byte copy. It is local to the current browser page and does not fetch URLs, read cookies, or send conversation data to the website server. Deterministic Playwright tests cover a virtualized 48-message page, gap recovery, cancellation, and scroll restoration. These are synthetic browser fixtures, not live ChatGPT evidence.

## Parser compatibility implemented

- `__WEB_MOBILE_DATA__` protocol envelope version 2, for the supported export-like message schema;
- React Router Turbo Stream data, including concatenated `streamController.enqueue(...)` chunks and supported deferred graph lines;
- `mapping/current_node` and `linear_conversation` message roots;
- legacy `__NEXT_DATA__` JSON;
- static role-marked HTML as a fallback.

The parser treats scripts as inert text, applies independent byte, graph, depth, node, message and text budgets, validates the normalized conversation, and rejects unknown shapes explicitly.

## What is not yet verified

- A complete sanitized current live `__WEB_MOBILE_DATA__` response has not yet been committed as a fixture.
- Every current ChatGPT share message variant is not guaranteed to normalize.
- A live end-to-end share-to-preview-to-PDF comparison against a manually checked transcript has not been completed.
- Real share URLs may still return HTTP 503; this is upstream availability, not a parser defect.
- Firefox and Safari print parity are not established by the current Chromium CI suite.

The checked-in protocol-2 fixture remains synthetic. Its integration tests verify the local parser and print handoff, not today's live ChatGPT response schema.

## Deployment and hosting policy

Vercel's current Acceptable Use Policy, last updated April 21, 2026, lists scraping and proxying among prohibited activities: https://vercel.com/legal/acceptable-use-policy. The project therefore does not rely on Vercel server functions to retrieve ChatGPT share pages.

Phase 5 adds a fail-closed runtime guard: server-side shared-page retrieval is blocked when Vercel system environment markers or the `x-vercel-id` request header are present, even if `SHARED_LINK_SERVER_FETCH_ENABLED=true` is configured. The browser-local bookmarklet, uploaded HTML, and ChatGPT data-export paths remain available.

Outside Vercel, server-side retrieval remains disabled by default. The opt-in flag is intended only for controlled testing or a host whose rules have been independently reviewed and explicitly permit the exact use. A green CI run is not hosting-provider approval.

## Phase 3 acceptance status

A manifest-driven fixture validator exercises the actual local importer and print handoff, and Chromium tests import a fixture through the website UI and verify generated PDF text/order. The committed protocol-2 sample is synthetic. A sanitized live capture with a matching SHA-256 manifest and manual message-count/order, preview, and PDF review remains an outstanding acceptance requirement. See `docs/PHASE_3_IMPORT_PRINT_PARITY.md`.

## Phase 4 failure handling

Stable error codes distinguish upstream outages/timeouts, missing shares, blocked requests, unsupported formats, malformed payloads, safety limits, invalid data, disabled retrieval, and local-capture failures. Retry is manual and offered only for transient errors. This improves diagnosis but does not make a 503 recoverable or establish live payload compatibility. See `docs/PHASE_4_IMPORT_FAILURE_GUIDANCE.md`.

## Phase 5 deployment guard

The API reports one of three runtime retrieval states:

- `disabled-by-default`: the opt-in flag is not set;
- `enabled-by-configuration`: the opt-in flag is set and no Vercel marker is present;
- `blocked-by-vercel-policy`: Vercel is detected via an environment marker or request header; this always takes precedence over the opt-in flag.

The Vercel guard is covered at the policy-helper and API levels, including an assertion that no remote fetch occurs when Vercel is detected.


## Phase 6 — real fixture intake and outstanding evidence

The original audit's P0 requirement is still open: the repository does not yet contain a complete sanitized current successful share response or a sanitized live not_found/503 response. The available December 4, 2026 community report is simplified evidence, not an actual share-page fixture and not a complete schema specification.

The project now includes a local-only sanitizer for the observed protocol-2 mobile-data script and a validator mode for sanitized live-error fixtures. The sanitizer strips unrelated page HTML/scripts, replaces identifiers/URLs/assets/timestamps/text, preserves the supported message envelope and selected rich-content structure, and generates a digest-pinned manifest with human-review flags false. It refuses unrecognized formats rather than guessing how to redact them.

No live compatibility status changes as a result of adding this tooling. A successful authorized capture must still be imported using the actual adapter, compared with the original transcript, reviewed in preview and PDF, and only then accepted with manual manifest checks. A live error fixture must match its observed browser network status and the sanitized error shape. See docs/PHASE_6_LIVE_FIXTURE_INTAKE.md.
