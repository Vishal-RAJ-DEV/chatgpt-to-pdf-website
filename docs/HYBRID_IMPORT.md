# Importing shared chats and extension documents

## Local paste-to-PDF setup

1. Use Node 22.12 or newer and run `npm ci`. Install Chrome or Edge, or run `npx playwright install chromium` in the project directory.
2. Set `SHARED_LINK_SERVER_FETCH_ENABLED=true` in `.env.local`. Leave `NEXT_PUBLIC_SHARED_LINK_IMPORT_ORIGIN` empty for local testing. The importer tries Chrome, Edge and the Playwright browser in order. For a custom executable set `SHARED_LINK_CHROMIUM_PATH` to its absolute path.
3. Run `npm run dev` or rebuild with `npm run build` and then `npm start`. Open a public share through the form. Choose **Import conversation**. Review the transcript and options on the same page. Only **Open print preview / Save as PDF** opens a print tab. Choose **Print / Save as PDF** there.
4. Print settings are saved under `chatpdf.preferences.v1` on this device. Conversation text is excluded. Preview loads available images automatically. Extension file settings take precedence for that import. Reset to defaults restores all messages. The dark Trebuchet preset prints replies only and uses available system fonts.
5. Verify message order, code and formulas against the original. A public share represents a snapshot. Attachments and unavailable branches may be missing.

If the HTTP client sees only a link preview, the server opens the canonical share in a fresh Chromium instance with scripts disabled. Only the requested document is permitted. The importer reads the embedded public transcript, then closes the browser. The existing Vercel guard still applies. Use an isolated server with Chromium installed and sufficient resources for browser processes. Do not supply login cookies.

For an opt-in live test set `CHATPDF_TEST_SHARE` to a public test URL and `CHATPDF_TEST_MESSAGES` to the expected count. Run `npx playwright test tests/browser/live-public-import.spec.mjs` with the local importer enabled and Chromium installed. Set `CHATPDF_TEST_LONG=true` to require more than ten pages at 14 pt with relaxed spacing. The test checks the print request, generates a PDF in memory and reads its speaker labels. Use non-sensitive test data because browser test failure traces may capture page content.

## Choose a path

- Paste a public ChatGPT share URL. The website validates and canonicalizes it locally. Private chat URLs never go to the import service.
- If both requests return only a link preview, open the share and use Capture ChatGPT. The collector recognizes English speaker labels in the conversation list, including labels that exist only in aria-label. A snapshot without stable IDs stays marked as partial. Compare the beginning, end and message count with the original.
- With the companion extension build, open its print preview, dismiss the native print dialog and choose **Save for website**. Under **Import a file**, choose the downloaded conversation.chatpdf.json. The file includes message content, source URL, embedded media and print preferences. Treat it as private. The website validates it locally and loads online images when preview opens. The size limit is 35 MB.
- The standard ChatGPT ZIP and JSON import remains separate. Keep the .chatpdf.json suffix for extension documents.

## Optional separate importer

The same application can run as a second Next.js deployment on a host where public retrieval is permitted. Use HTTPS origins without a path. No ChatGPT credentials are needed.

| Deployment | Variable | Example |
| --- | --- | --- |
| Import server | SHARED_LINK_SERVER_FETCH_ENABLED | true |
| Import server | SHARED_LINK_FRONTEND_ORIGIN | https://gpttopdf.vercel.app |
| Website at build time | NEXT_PUBLIC_SHARED_LINK_IMPORT_ORIGIN | https://import.example.org |

1. Build and start the importer with npm ci, npm run build and npm start. Set the server variables before starting it. Replace both examples with the real trusted origins. Restrict access and rate limit requests at the hosting layer. The allowed browser origin is not authentication.
2. Check GET /api/shared-link/inspect on the importer. It should report enabled-by-configuration. The Vercel deployment keeps its existing retrieval guard.
3. Rebuild the frontend with the public import origin set. Confirm the form shows the correct host. Only the canonical share URL goes to that host. File imports stay local.
4. Confirm a supported share returns conversionReady and the expected messages. Check a preview-only response produces SHARE_PREVIEW_ONLY. HTTP 200 alone does not establish that a transcript exists.
5. To roll back, clear the public origin, rebuild the website and disable server retrieval.

This adapter does not run remote page scripts. A public URL that returns only metadata still requires browser capture or an export. Deploying a different server cannot guarantee access to the transcript.

## Checking print fidelity

Run npm test, npm run typecheck, npm run lint, npm run build and npm run test:browser. For the two builds, use the same browser, print settings and input. Compare page count, selectable text, code indentation, tables, images, formulas, light and dark themes and page breaks. The extension file preserves structured messages and preferences. Browser print options such as scaling and headers must also match.
