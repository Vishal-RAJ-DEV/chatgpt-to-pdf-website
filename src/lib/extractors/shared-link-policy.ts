/**
 * Hosting-policy guard for optional server-side ChatGPT share retrieval.
 *
 * Vercel's current Acceptable Use Policy lists scraping and proxying among
 * prohibited activities. Keep this project on its browser-local import path
 * whenever it runs on Vercel, even if the opt-in flag was configured.
 */
export type SharedLinkServerRetrievalMode =
  | "enabled-by-configuration"
  | "disabled-by-default"
  | "blocked-by-vercel-policy";

export type SharedLinkPolicyEnvironment = Readonly<Record<string, string | undefined>>;

export function isVercelDeployment(env: SharedLinkPolicyEnvironment): boolean {
  return env.VERCEL === "1"
    || Boolean(env.VERCEL_ENV?.trim())
    || Boolean(env.VERCEL_URL?.trim());
}

export function getSharedLinkServerRetrievalMode(
  env: SharedLinkPolicyEnvironment = process.env,
): SharedLinkServerRetrievalMode {
  if (isVercelDeployment(env)) return "blocked-by-vercel-policy";

  return env.SHARED_LINK_SERVER_FETCH_ENABLED === "true"
    ? "enabled-by-configuration"
    : "disabled-by-default";
}
