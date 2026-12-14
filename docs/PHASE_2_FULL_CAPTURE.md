# Phase 2 — bounded long-thread browser capture

**Scope:** port the extension's long-thread collection guarantees into the user-initiated website bookmarklet, without changing the PDF renderer or enabling server-side ChatGPT retrieval.

## User workflow

1. Validate a public `https://chatgpt.com/share/<uuid>` link in the website.
2. Open that share in ChatGPT and activate the **Capture ChatGPT** bookmarklet.
3. If ChatGPT exposes the supported `#__WEB_MOBILE_DATA__` transcript, the bookmarklet copies that payload directly.
4. Otherwise, the bookmarklet opens a progress panel and collects the DOM through bounded overlapping scroll windows.
5. After the capture has been assembled and the original scroll position restored, copy the HTML from the ChatGPT page. If clipboard access fails, download the HTML fallback.
6. Import the HTML in the website. The website validates capture provenance, parses it locally, shows message count/completeness warnings, and reuses the existing PDF preview/print flow.

The bookmarklet does not call `fetch`, inspect cookies, use private ChatGPT endpoints, or transmit conversation content to the website server.

## Collector behavior

The implementation in `src/lib/extractors/shared-page-capture-script.ts` is based on the extension's `chatgptCollector.ts`, `chatgptSelectors.ts`, and `chatgptDomUtils.ts`.

- **Semantic discovery:** prefers the same role selectors as the extension and uses `data-turn="user|assistant"` only when the primary semantic selectors find no messages.
- **Stable identity:** prefers per-message IDs, role-scoped turn keys, turn IDs, and conversation-turn ordinals. Contextual position IDs are a fallback for a single snapshot and do not qualify a virtualized export as complete.
- **Tail verification:** begins at the newest messages and requires two stable passes at the bottom.
- **Overlapping traversal:** scrolls upward in windows sized relative to the viewport, captures each mounted window, and merges message identities around the overlap.
- **Hydration settling:** observes DOM mutations, waits after scrolling, and refreshes records when previously captured content expands during lazy hydration.
- **Continuity checks:** compares stable IDs and reliable ordinals. Missing ordinal ranges or non-overlapping batches trigger a rollback to the previous safe position and smaller recovery steps.
- **Beginning verification:** requires three stable passes at the top, with no new messages, no oldest-message change, and no material scroll-height change.
- **Safety stops:** the scan is bounded to 10,000 messages, 8 MB of captured HTML, and 10 minutes. It stops on cancellation, timeout, page navigation, streaming restart, lost scroll container, no progress, or load limits.
- **Scroll restoration:** remembers the user's original scroll position, bottom offset and a visible stable-message anchor. It restores the anchor where possible, with a bounded positional fallback.
- **Visible diagnostics:** a progress panel reports captured message count, scroll passes, top/tail stability and suspected gaps. The user can cancel the scan; cancelled output remains partial.

## Completeness contract

A DOM capture is marked `complete` only when all of these conditions hold:

- the tail was verified with the configured stable passes;
- the top was verified with the configured stable passes;
- every imported message has a strong, stable identity;
- the final message count matches the collector's captured count;
- no ordinal gaps or unresolved recovery gaps remain;
- tail messages remain present in the final ordered collection;
- the parser can recover the complete captured message set.

If any condition fails, the importer marks the conversation `known-partial`, retains the capture reason and adds visible warnings. A cancelled or timed-out scan is not silently presented as a complete transcript. The PDF renderer itself is unchanged; it receives the validated conversation model and its completeness metadata.

The completeness metadata is diagnostic evidence from a user-supplied HTML file, not a cryptographic attestation. Users should still review the imported transcript against the source conversation.

## Bounded behavior and privacy

- No private `/c/` URL support is introduced.
- No ChatGPT authentication cookies, credentials, session tokens or private APIs are used.
- The extension's active-tab APIs are not copied into the website; the bookmarklet runs only after the user activates it on the public share page.
- The HTML payload remains local to the user's browser and clipboard/download flow.
- Existing 8 MB HTML and parser budgets remain active. The collector's message count and duration have separate limits.
- When the embedded mobile transcript is available, the collector prefers it. That route is still subject to the supported message-schema limitation documented in `docs/SHARED_LINK_FIX.md`.

## Verification

Phase 2 adds:

- unit checks that the collector is bounded and does not call remote APIs or read credentials;
- importer tests for verified-complete diagnostics, cancellation, and count-mismatch downgrades;
- a Chromium virtualized-history fixture with 48 ordered messages;
- stable identity coverage for grouped turns where a user prompt and assistant response share a turn key;
- assertions for message order, content markers, continuity diagnostics, top/tail verification and scroll restoration;
- a cancellation browser test proving that cancelled output stays `known-partial`.

These tests use a deterministic browser fixture, not a live ChatGPT share. ChatGPT can change its DOM, selectors and virtualization behavior; real-page acceptance should still be performed after deployment or in a controlled manual browser test.
