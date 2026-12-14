# Phase 4 — typed import failures and recovery guidance

**Scope:** make shared-link and local-capture failures explicit from the inspection API through the website UI. This phase does not change the transcript schema, PDF renderer, or server-retrieval policy.

## Why this phase exists

The repository audit called for separate user-facing states for upstream failures, unavailable/deleted shares, unsupported payloads, oversized input, malformed streams, and normalized-conversation failures. The API already returned several machine-readable error codes, but the website mostly rendered the same generic “Automatic import unavailable” heading. Local capture failures also surfaced as untyped text.

The extension provides a useful architectural reference: its content-script boundary returns a discriminated success/error response with a stable error code and direct message. The website now uses a similar explicit error catalogue without importing Chrome-specific code or coupling the site to extension runtime types.

## What changed

- Add src/lib/extractors/shared-import-errors.ts, a pure mapping from stable error codes to failure category, user-facing title/explanation, concrete next step, and whether a deliberate retry is useful.
- Make the API return SERVER_RETRIEVAL_DISABLED when the URL is valid but server retrieval is disabled.
- Preserve API HTTP status in the browser's error presentation.
- Validate the inspection response shape and the returned ConversationData before accepting a successful API response.
- Show distinct UI messages for upstream 503/timeout, missing or unshared links, blocked responses, unsupported share formats, malformed payloads, oversized captures, invalid links, disabled retrieval, and invalid API/model responses.
- Offer a manual retry only for transient transport/upstream failures. Unsupported formats, missing shares, oversized inputs, and malformed data do not offer a pointless retry.
- Give local HTML-file/clipboard failures their own guidance, including a capture-source mismatch.
- Map the 15-second remote request timeout to UPSTREAM_TIMEOUT rather than generic IMPORT_FAILED.

## Error contract

The API code remains the stable machine-readable value. UI text is derived from the code; server-provided messages are retained as specific details. HTTP status is supplementary evidence and does not overwrite a more precise code.

| Code | Meaning | Expected recovery |
|---|---|---|
| UPSTREAM_UNAVAILABLE / UPSTREAM_TIMEOUT | ChatGPT did not return a transcript in time | Deliberate retry, then browser capture/export |
| SHARE_NOT_FOUND | Share is unavailable, deleted, unshared, or restricted | Check or recreate the share |
| SHARE_UNAVAILABLE | Request was blocked or refused | Open the share directly; use local capture |
| UNSUPPORTED_SHARE_FORMAT | Page returned successfully but parser does not support its structure | Local capture/export; preserve a sanitized fixture |
| SHARE_TOO_LARGE / SHARE_TOO_COMPLEX | A safety budget was reached | Local capture/export; do not silently truncate |
| INVALID_SHARE_PAYLOAD / INVALID_CONVERSATION_PAYLOAD | Data could not be decoded or normalized | Recapture/export and preserve a sanitized failing fixture |
| SERVER_RETRIEVAL_DISABLED | URL is syntactically valid, but no remote request was made | Use browser-local capture or ChatGPT export |

## Tests

- Unit tests assert that upstream, not-found, unsupported, malformed and oversized failures have different categories and recovery advice.
- API tests assert the disabled state and timeout code.
- Playwright tests assert the visible UI for upstream, not-found, unsupported, malformed, oversized, disabled, and invalid-link states.
- The retry test verifies that an explicit user retry can recover into a validated conversation preview.
- A local capture test verifies that a file from a different share is rejected with a specific explanation.

Run:

~~~bash
npm run check
npm run test:browser
~~~

## Boundaries

- This phase does not turn server-side retrieval on. SHARED_LINK_SERVER_FETCH_ENABLED remains disabled by default.
- It does not claim that an HTTP 503 can be fixed by parser changes.
- It does not claim live compatibility for undocumented message variants. The sanitized-live fixture requirement in Phase 3 remains open.
- It does not request ChatGPT credentials, cookies, or private /c/ URLs.
- A manual retry is user-controlled and bounded to a single request per click; no automatic retry loop is introduced.

## References

- Repository audit, findings E and recommendations P3/P5.
- Website API error contract: src/app/api/shared-link/inspect/route.ts.
- Website parser errors: src/lib/extractors/shared-page-import.ts and shared-link-import.ts.
- Extension discriminated response pattern: src/types/messages.ts and src/content/contentScript.ts.
