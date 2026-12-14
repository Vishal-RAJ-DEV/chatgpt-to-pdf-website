# ChatGPT to PDF — Web

A browser-based tool for importing a ChatGPT conversation, reviewing its structured content, and saving it as a selectable-text PDF through the browser's native print dialog.

This is an independent project and is not affiliated with or endorsed by OpenAI.

## Current shared-conversation workflow

The recommended flow is user-initiated and browser-local:

1. Paste a public `https://chatgpt.com/share/<uuid>` link into the website.
2. Open that share in ChatGPT.
3. Activate the **Capture ChatGPT** bookmarklet from the website.
4. Return to the website and choose **Import captured conversation**.
5. Review the imported messages and warnings, then open the print preview and choose **Save as PDF**.

The bookmarklet prefers the embedded `#__WEB_MOBILE_DATA__` conversation payload when available. If that payload is absent, it captures the currently mounted message DOM. DOM-only capture can be incomplete for long, virtualized conversations; the UI warns about this.

**Server-side share retrieval is disabled by default.** The API validates links without fetching them. A remote-fetch helper remains behind `SHARED_LINK_SERVER_FETCH_ENABLED=true` for controlled testing or a hosting provider that has explicitly permitted this use. Do not enable that feature on Vercel without resolving its Acceptable Use Policy restrictions on scraping/proxying.

No ChatGPT cookies, passwords, or session tokens are requested or forwarded. The bookmarklet does not fetch remote content or send conversation data to the website server.

## Import compatibility

The local, inert HTML parser supports:

- `#__WEB_MOBILE_DATA__` with protocol version 2 and a supported `conversation.messages` schema;
- React Router Turbo Stream data, including concatenated `streamController.enqueue(...)` string chunks and supported deferred graph lines;
- `mapping/current_node` and `linear_conversation` message roots;
- legacy `__NEXT_DATA__` JSON;
- static role-marked HTML as a fallback.

Imported messages are converted into the website's normalized `ConversationData` model and validated before preview/print. Unknown payload versions and unrecognized message shapes return explicit errors instead of pretending that an empty transcript was imported.

The full current ChatGPT mobile message schema is not an official stable API and has not yet been confirmed with a complete sanitized live fixture. This parser therefore supports known, tested forms and rejects unknown forms explicitly.

## PDF output

The PDF renderer is kept separate from ChatGPT-specific ingestion. It renders normalized conversation content such as:

- headings, paragraphs, emphasis, links, lists, quotes and tables;
- code blocks, language labels and syntax tokens;
- LaTeX / KaTeX and supported MathML;
- supported images, SVG diagrams, layouts and static controls;
- light/dark page themes, A4/Letter, margins, fonts and code wrapping.

The website opens a same-origin print page and invokes the browser print dialog. It does not generate a server-side binary PDF file. Remote image loading is disabled by default and requires explicit user consent.

## Relationship to the browser extension

The working reference implementation is [FINAL-chatgpt-to-pdf-version](https://github.com/Vishal-RAJ-DEV/FINAL-chatgpt-to-pdf-version).

The extension can inspect the active ChatGPT tab DOM, use semantic selectors, detect streaming, and scroll through virtualized history with overlapping captures, mutation waits, stable message identities, continuity checks and scroll restoration. The website cannot access the user's active tab from its server. Its bookmarklet currently prefers embedded transcript data and otherwise captures a one-time DOM snapshot; it is not yet equivalent to the extension's full long-thread collector.

The website reuses the extension's provider-neutral conversation model and semantic PDF-rendering approach where practical. The renderer is not the primary cause of shared-link retrieval failures.

## Bounded parsing and limitations

The local HTML parser and opt-in fetch helper use an 8 MB ceiling. Independent graph entry/read/depth budgets, HTML node/depth limits, message limits and normalized importer text budgets remain active.

Some public shares may return HTTP 503 or other upstream failures before a transcript is supplied. No parser can recover content the upstream service did not return. The website distinguishes upstream failure, missing share, oversized input, unsupported format and invalid payload.

The current bookmarklet's DOM fallback may omit older virtualized messages. Use the extension or an official ChatGPT data export for long conversations that cannot be verified from a captured page.

## Development

Requirements: Node.js 22.12+ and npm.

```bash
npm ci
npm run dev
```

Open http://localhost:3000.

Quality checks:

```bash
npm run check
npx playwright install chromium
npm run test:browser
```

`npm run check` runs unit tests, TypeScript, ESLint and the Next.js production build. `npm run test:browser` runs Playwright browser/print/PDF coverage.

## API routes

- `/` — landing page and conversation import workflows.
- `/api/health` — service health.
- `/api/shared-link/inspect` — strict public-share URL validation; remote retrieval stays disabled unless explicitly configured.
- `/print` — isolated browser-side printable document.
- `/privacy` — privacy notes.

## Deployment

The repository includes Next.js/Vercel configuration, but a green build is not deployment approval. In particular, server-side ChatGPT share retrieval must remain disabled on Vercel unless the hosting provider confirms the use is permitted. Prefer local capture and official user exports.

## License

No open-source license has been selected for this repository.
