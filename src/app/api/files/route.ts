import { createClient } from "@supabase/supabase-js";
import { createSaveHandler } from "@/lib/cloud/save";

export const runtime = "nodejs";
export const maxDuration = 120;

const save = createSaveHandler((token) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (
    !url ||
    !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) ||
    !key?.startsWith("sb_publishable_")
  )
    throw Error("Missing configuration");
  return createClient(url, key, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
});

export async function POST(request: Request) {
  return save(request);
}
