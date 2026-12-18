import type { SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const authConfigured = Boolean(
  url &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) &&
  key?.startsWith("sb_publishable_"),
);

// One browser client per tab. Only the dedicated callback consumes auth codes.
// This session drives UI only. Future storage must enforce ownership with RLS.
let pending: Promise<SupabaseClient> | undefined;
export function getClient() {
  if (typeof window === "undefined" || !authConfigured || !url || !key)
    throw new Error("Account access is unavailable.");
  const endpoint = url,
    publishableKey = key;
  return (pending ??= import("@supabase/supabase-js")
    .then(({ createClient }) =>
      createClient(endpoint, publishableKey, {
        auth: {
          flowType: "pkce",
          detectSessionInUrl: false,
          persistSession: true,
          autoRefreshToken: true,
        },
      }),
    )
    .catch((error) => {
      pending = undefined;
      throw error;
    }));
}

export function authMessage(error: { code?: string; status?: number }) {
  if (error.status === 429)
    return "Too many attempts. Wait a few minutes and try again.";
  switch (error.code) {
    case "invalid_credentials":
      return "Check your email and password and try again.";
    case "email_not_confirmed":
      return "Verify your email before logging in.";
    case "weak_password":
      return "Choose a longer password with a mix of letters, numbers and symbols.";
    case "validation_failed":
      return "Check your email address and password.";
    default:
      return "We couldn’t complete that request. Please try again.";
  }
}

// Read provider availability only when the user opens the account dialog.
// This public endpoint never needs a user token or any conversation data.
export async function googleAvailable(signal: AbortSignal): Promise<boolean> {
  if (!authConfigured || !url || !key) return false;
  const response = await fetch(new URL("/auth/v1/settings", url), {
    headers: { apikey: key },
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Provider settings unavailable.");
  return (await response.json()).external?.google === true;
}
