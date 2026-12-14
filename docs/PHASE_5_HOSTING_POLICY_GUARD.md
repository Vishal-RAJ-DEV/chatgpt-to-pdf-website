# Phase 5 — hosting-policy guard and documentation alignment

**Scope:** prevent optional server-side ChatGPT share retrieval from being enabled on Vercel, and reconcile the deployment documentation with the collector that is already implemented.

## Why this phase exists

The audit identified a deployment-policy risk: the server-fetch helper can retrieve ChatGPT share pages on behalf of users. Vercel's current Acceptable Use Policy lists scraping and proxying among prohibited activities. The project already prefers a user-initiated browser-local import path, so relying on a remote fetch from Vercel is unnecessary.

The audit text also predates the merged long-thread capture implementation. The current bookmarklet already has bounded overlapping traversal, wait/settle logic, stable identities, continuity checks, gap recovery, repeated beginning/tail verification, cancellation, progress reporting and scroll restoration. The old feasibility document incorrectly described that collector as missing.

## What changed

- Add `src/lib/extractors/shared-link-policy.ts` as the single hosting-policy decision point.
- Detect Vercel using system environment markers: `VERCEL=1`, `VERCEL_ENV`, and `VERCEL_URL`.
- Also detect the Vercel request header `x-vercel-id`, so the guard does not depend only on exposed system environment variables.
- Give Vercel detection precedence over `SHARED_LINK_SERVER_FETCH_ENABLED=true`; the API does not call the remote fetch helper in this mode.
- Keep retrieval disabled by default on other hosts. The existing opt-in works only when no Vercel marker is present.
- Expose the runtime retrieval mode through `GET /api/shared-link/inspect` and include a distinct `retrievalReason` when a retrieval attempt is deliberately blocked.
- Add policy and API regression tests proving that environment markers and the Vercel request header override the opt-in flag and prevent any remote fetch.
- Correct `SHARED_LINK_FEASIBILITY.md`, `ARCHITECTURE.md`, `README.md`, and `ROADMAP.md` so they describe the implemented collector and current deployment boundary consistently.

## Runtime behavior

| Environment | Opt-in flag | API retrieval mode | Remote fetch |
|---|---|---|---|
| Local / non-Vercel | unset or not `true` | `disabled-by-default` | No |
| Local / non-Vercel | `true` | `enabled-by-configuration` | Yes, controlled use only |
| Vercel (environment marker or request header) | unset | `blocked-by-vercel-policy` | No |
| Vercel (environment marker or request header) | `true` | `blocked-by-vercel-policy` | No |

Vercel's system environment variables document `VERCEL=1`, `VERCEL_ENV`, and `VERCEL_URL`. Its request-header documentation also lists `x-vercel-id` as a header sent with requests to Vercel deployments. The code uses both signals. A caller-supplied header on a non-Vercel host can only cause a conservative false block; it cannot enable retrieval.

## Validation

- Policy helper tests cover default-off, explicit non-Vercel opt-in, system environment markers and the `x-vercel-id` request header.
- API tests set the retrieval flag while simulating Vercel environment/header markers, replace `fetch` with a counter, and assert the API returns `SERVER_RETRIEVAL_DISABLED` without invoking fetch.
- Existing controlled retrieval integration tests remain available in non-Vercel test environments.
- GitHub Actions runs the full Node test/typecheck/lint/production build suite and Chromium Playwright rendering/PDF suite.

## Boundaries and outstanding gates

- This code guard is a conservative deployment control, not a legal opinion about Vercel's policy. The app blocks server-side share retrieval on Vercel rather than depending on a policy interpretation.
- For other hosts, keep server retrieval disabled unless the exact use has been checked against that provider's terms.
- The guard does not prove that a public ChatGPT share is available or that its undocumented schema is supported.
- The Phase 3 sanitized-live fixture requirement remains open. The current checked-in protocol-2 sample is synthetic; a real authorized capture and manual source/preview/PDF comparison are still required.
- No ChatGPT credentials, cookies, private conversation URLs, or tokens are requested or forwarded.

## References

- [Vercel Acceptable Use Policy](https://vercel.com/legal/acceptable-use-policy) — last updated April 21, 2026.
- [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables) — documents `VERCEL=1`, `VERCEL_ENV`, and `VERCEL_URL`.
- [Vercel request headers](https://vercel.com/docs/headers/request-headers) — documents the `x-vercel-id` request header.
- Website shared-link route: `src/app/api/shared-link/inspect/route.ts`.
- Website capture collector: `src/lib/extractors/shared-page-capture-script.ts`.
- Extension reference collector: `src/providers/chatgpt/chatgptCollector.ts`.
