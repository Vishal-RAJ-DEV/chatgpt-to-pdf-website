# Vercel release checklist

## Current status

**Source code is a validated release candidate, not a deployed or publicly approved production service.** The project is intentionally marked `robots: { index: false, follow: false }` until the owner explicitly approves publishing and indexing.

## Import the correct repository

1. Sign into [Vercel](https://vercel.com/) with your GitHub account and select **Add New → Project**.
2. Choose `Vishal-RAJ-DEV/chatgpt-to-pdf-website`. Verify the correct repository and branch before proceeding.
3. Framework Preset: **Next.js** (auto-detected, reinforced by `vercel.json`).
4. Root directory: **repository root** (`./`).
5. Build Command: use the framework default (project `npm run build` → `next build`).
6. Output directory: leave at the **Next.js framework default**; don't force static output or add `output: "export"`, since the app uses API routes.
7. Install command: use `npm ci` with the committed lockfile.
8. Node runtime: choose compatible **Node.js 22** in the project settings where available. The package requires Node 22.12 or newer.
9. No API keys or environment variables are required for core local file importing and browser printing. **Never** add ChatGPT session cookies or user conversation text to Vercel environment variables.

## Same-origin Vercel configuration

- Use `feat/cobalt-studio` for review. Verify the deployed commit before testing. Do not point production at the old homepage by accident.
- Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the appropriate Preview and Production environments before building. Register each exact HTTPS callback ending in `/auth/callback` in Supabase. Never deploy the service-role key.
- Set `SHARED_LINK_SERVER_FETCH_ENABLED=false`. Leave `NEXT_PUBLIC_SHARED_LINK_IMPORT_ORIGIN` and `SHARED_LINK_FRONTEND_ORIGIN` unset. The local inspection route validates link syntax only. A pasted URL alone cannot import a transcript on this deployment.
- Leave both Chromium path overrides unset. For cloud saving make sure the renderer can reach the same deployment's `/print` and static assets. If the deployment URL requires interactive authentication, verify the renderer separately before release. Never send account tokens to the print route.
- Leave `SITE_PUBLIC_URL` unset until indexing is intended. Rebuild after changes to public variables.

## Privacy and release gate

- HTML import and local printing run in the browser. Optional cloud saving requires the [private bucket and PDF renderer](cloud-pdfs.md). The optional shared-link format validator sends the **link URL** to a small Vercel function and never fetches a ChatGPT transcript.
- The print preview uses a same-origin window message; no conversation contents go into query parameters, cookies or persistent storage. Opening the preview contacts image hosts automatically. Importing alone does not request images.
- Keep the project restricted to your approved testers until you intentionally choose to make it public. A public Vercel production URL can still be accessed directly even with `noindex`. Search-engine opt-out is *not* authentication.
- Do not publish the URL or enable search indexing without owner approval. **No deployment is performed by this repository change.**

## Verify each preview/production deployment

1. Confirm `GET /api/health` returns `status: "ok"`.
2. Confirm `GET /print` sends `Cache-Control: no-store`, anti-framing and no-referrer headers, and that an uninitialized print tab cannot print a conversation.
3. Import `conversations.json` and a small `.md` file, choose a conversation, and open PDF preview. Confirm A4/Letter, equations and code are readable.
4. Import a sample with an online image. Verify no image request occurs during import, then open the single preview and check that the image loads.
5. Verify mobile-width controls and an actual Save as PDF print in Chrome. Firefox/Safari print fidelity remains unverified.
6. Inspect Vercel build logs and deployed assets for unexpected errors; compare release commit to passing GitHub Actions.
7. Approve public distribution and indexing separately from deployment.

## Validation commands

```bash
npm ci
npm run check
npm run test:browser
# Replace the URL with your accessible deployment origin.
npx playwright install chromium
node scripts/check-deployment.mjs https://your-project.vercel.app vercel
```

The Vercel check requires the explicit blocked retrieval mode and generates a PDF from synthetic pasted text. It does not certify link-only imports, authenticated saves or access to a protected preview. Test a signed-in cloud save and download separately.

The GitHub Actions quality gate exercises tests, TypeScript, ESLint, Next.js production build and Chromium/PDF regressions. It does not create a Vercel deployment, provision a project, or verify an actual Vercel hostname.

## Configuration

`vercel.json` is deliberately minimal:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "nextjs"
}
```

Vercel detects the framework defaults. The existing security headers and print no-store rules are configured in `next.config.ts` and exercised by the browser tests.
