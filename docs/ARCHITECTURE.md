# Website architecture

## Product boundary

The website converts user-supplied conversation data into a normalized semantic model, lets the user review it, and prints that model through a same-origin browser print route.

It is separate from the Manifest V3 browser extension. The extension can inspect the active ChatGPT tab DOM; the website cannot access that tab from its own server.

## Current conversion flow

```text
User opens a ChatGPT share in their browser
    |
    +-- User activates the capture bookmarklet
    |      |
    |      +-- embedded __WEB_MOBILE_DATA__ payload, when available
    |      +-- otherwise bounded long-thread DOM collector
    |             overlap / settle / identity / continuity / top-tail verification
    |
    v
Clipboard HTML snapshot
    |
    v
Local inert parser (parse5; no scripts executed)
    |
    +-- versioned envelope / Turbo Stream / mapping / linear_conversation
    |
    v
Normalized and validated ConversationData
    |
    v
Client-side preview and export settings
    |
    v
Same-origin /print route -> semantic renderer -> browser Save as PDF
```

The website's normal shared-link flow does not fetch ChatGPT from the server. The API validates a share URL and reports that automatic retrieval is disabled unless an explicit environment flag is enabled.

## Import modules

- `src/lib/extractors/shared-page-import.ts`: inert HTML parsing, mobile payload envelope handling, Turbo Stream chunk concatenation, conversation discovery, and normalization.
- `src/lib/extractors/shared-link-import.ts`: isolated server-fetch helper, disabled at the API boundary by default.
- `src/lib/extractors/chatgpt-html-extractor.ts`: static role-marked DOM fallback.
- `src/lib/import/export-conversation.ts`: `mapping/current_node` branch normalization into the provider-neutral conversation model.
- `src/lib/conversation/validation.ts`: runtime validation before the renderer sees imported content.

The local adapter never evaluates page JavaScript. It treats script contents as inert text, parses supported JSON formats, and validates the normalized output.

## Bounded parsing

Phase 1 uses an 8 MB HTML guard at local and opt-in server retrieval boundaries. Independent graph, read-budget, depth, traversal, message-count, HTML-node and HTML-depth limits remain in place. Unknown schema variants are explicit errors, not silently treated as empty chats.

The complete message schema for the reported mobile payload is not yet confirmed from a full sanitized live fixture. The parser supports the documented envelope plus export-like message records and will reject unknown message shapes.

## Relationship to the extension

The working extension repository remains a reference for semantic selectors, the normalized message model, code/math/media parsing, and print rendering.

The extension's `chatgptCollector.ts` is the reference implementation for the website's bounded bookmarklet collector. The website port now supports these user-initiated browser behaviors:

- controlled upward scrolling through virtualized history;
- overlapping viewport captures and stable order merging;
- mutation waits and lazy hydration refresh;
- stable message identity and role-scoped group keys;
- continuity / missing-ordinal checks and smaller recovery steps after a suspected gap;
- two-pass tail verification and three-pass beginning verification;
- progress / cancellation, bounded work, and scroll-position restoration.

The website implementation is not a byte-for-byte copy of extension code and does not make remote requests. A DOM capture is marked complete only when its diagnostics and parsed message count agree, strong identities remain stable, both ends are verified, and no gaps remain. Otherwise it is visibly marked partial. See `docs/PHASE_2_FULL_CAPTURE.md`.

## Server retrieval policy

`SHARED_LINK_SERVER_FETCH_ENABLED` defaults to `false`. It may be enabled only in a hosting environment that has explicitly confirmed this type of remote share-page retrieval is allowed. Vercel's Acceptable Use Policy lists scraping and proxying among prohibited activities, so do not enable this path on Vercel without policy confirmation.

No ChatGPT credentials or cookies are forwarded or requested.

## Shared-link failure contract

The inspection route returns stable parser/import error codes. src/lib/extractors/shared-import-errors.ts maps those codes to user-facing categories and recovery guidance. The browser validates the inspection response and normalized ConversationData before displaying a successful result. Transient upstream/network errors may be retried by an explicit user action; unsupported formats, invalid payloads, missing shares, and safety-limit failures are not automatically retried. This follows the extension's typed ExtensionResponse pattern without importing Chrome runtime types.

SERVER_RETRIEVAL_DISABLED means the public URL validated but the website did not make a server-side fetch. It is not evidence that the share was accessible. Server-side retrieval remains disabled by default.

## PDF and print path

The existing semantic PDF renderer and same-origin print page remain unchanged in Phase 1. They consume validated `ConversationData`, apply the existing settings, and use the native browser Save as PDF dialog. The PDF renderer is not the primary cause of the reported share-link failures.
