# Private PDFs

Print preview and local Save as PDF work without an account. Signing in or closing the print dialog never triggers an upload. **Save to My Files** independently creates a PDF with the current filters and print settings, so there is no need to upload a downloaded file.

## Setup

1. Configure [authentication](authentication.md) using the Supabase project URL and publishable key. Rebuild after changing these values. No service key is needed.
2. Run [202612180001_private_pdfs.sql](../supabase/migrations/202612180001_private_pdfs.sql) once in that project's SQL editor. It creates a private PDF bucket and user-scoped policies. Keep the bucket private.
3. Run [the organization migration](../supabase/migrations/202612200001_pdf_library.sql) for folder editing and account quotas.
4. Install packages with `npm ci`. On a local server install Chrome, Edge or Playwright Chromium. Set `CLOUD_PDF_CHROMIUM_PATH` only for a nonstandard executable. Vercel builds include serverless Chromium.
5. Start the production build with `npm run build` and `npm run start`. The renderer uses the configured port on loopback or the Vercel deployment URL. If deployment protection or a custom port prevents access, set `CLOUD_PDF_ORIGIN` to the trusted origin of this same deployment. The renderer needs direct access to /print and static assets without redirects. Never point it at another site.

## Privacy and limits

The browser filters the messages before sending them over HTTPS in production. The server verifies the account, validates the document and uses the website print renderer in an isolated browser. External images are requested by the server and can differ from a local preview if the host denies access. Review any missing image or diagram warnings after saving. The original label is encoded in the storage key. A private versioned database row stores folders and display names separately. See [production setup](production.md).

Requests are limited to 4 MiB after optional gzip compression, 40 million bytes after decompression and 50 MiB per PDF. The project storage limit can be lower. The service limits concurrent rendering per process. Set deployment rate limits and monitor storage usage before a public launch. After a timeout check My Files before retrying.

## Verification

Save a small PDF in a folder such as `Courses / Unit 1`. Reload My Files, search for Unit 1, switch views and download it. Confirm an excluded prompt is absent. Verify a different account cannot see the file. Delete it from the first account and refresh. My Files supports explicit empty folders and implicit paths. Implicit paths disappear with the last file unless created explicitly. Use the actions button or right-click to rename and move items. Multi-selection applies to visible search matches.

The browser tests use a simulated Supabase project and real PDF bytes. The PostgreSQL policy test uses an isolated database. Neither changes the live project.
