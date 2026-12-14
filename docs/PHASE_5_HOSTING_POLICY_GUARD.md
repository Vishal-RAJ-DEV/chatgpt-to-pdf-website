# Phase 5 — hosting-policy guard and documentation alignment

**Scope:** prevent optional server-side ChatGPT share retrieval from being enabled on Vercel, and reconcile the deployment documentation with the collector that is already implemented.

## Why this phase exists

The audit identified a deployment-policy risk: the server-fetch helper can retrieve ChatGPT share pages on behalf of users. Vercel's current Acceptable Use Policy lists scraping and proxying among prohibited activities. The project already prefers a user-initiated browser-local import path, so relying on a remote fetch from Vercel is unnecessary.

The audit text also predates the merged long-thread capture implementation. The current bookmarklet already has bounded overlapping traversal, wait/settle logic, stable identities, continuity checks, gap recovery, repeated beginning/tail verification, cancellation, progress reporting and scroll restoration. The old feasibility document incorrectly described that collector as missing.

## What changed

- Add `src/lib/extractors/shared-link-policy.ts` as the single hosting-policy decision point.
- Detect Vercel via its runtime system environment markers: `VERCEL=1`, `VERCEL_ENV`, or `VERCEL_URL`.
- Give Vercel detection precedence over `SHARED_LINK_SERVER_FETCH_ENABLED=true`; the API does not call the remote fetch helper in this mode.
- Keep retrieval disabled by default on other hosts. The existing opt-in works only when no Vercel marker is present.
- Expose the runtime retrieval mode through `GET /api/shared-link/inspect` and include a distinct `retrievalReason` when a retrieval attempt is deliberately blocked.
- Correct `SHARED_LINK_FEASIBILITY.md`, `ARCHITECTURE.md`, `README.md`, and `ROADMAP.md` so they describe the implemented collector and current deployment guard consistently.
- Add unit and API regression tests proving that Vercel detection overrides the opt-in flag and prevents any remote fetch.

## Runtime behavior

| Environment | Opt-in flag | API retrieval mode | Remote fetch |
|---|---|---|---|
| Local / non-Vercel | unset or not `true` | `disabled-by-default` | No |
| Local / non-Vercel | `true` | `enabled-by-configuration` | Yes, controlled use only |
| Vercel | unset | `blocked-by-vercel-policy` | No |
| Vercel | `true` | `blocked-by-vercel-policy` | No |

Vercel's official system environment variable documentation states that `VERCEL=1` is available at build and runtime when system environment variables are exposed. The code also checks `VERCEL_ENV` and `VERCEL_URL` as additional markers.

## Validation

- Policy helper tests cover default-off, explicit non-Vercel opt-in, and all Vercel markers.
- API test sets the retrieval flag and `VERCEL=1`, replaces `fetch` with a counter, and asserts that the API returns `SERVER_RETRIEVAL_DISABLED` without invoking fetch.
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
- Website shared-link route: `src/app/api/shared-link/inspect/route.ts`.
- Website capture collector: `src/lib/extractors/shared-page-capture-script.ts`.
- Extension reference collector: `src/providers/chatgpt/chatgptCollector.ts`.
