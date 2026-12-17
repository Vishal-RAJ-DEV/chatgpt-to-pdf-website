/** Only a configured HTTPS origin may receive a public share. Never accept a path or credentials. */
export function importOrigin(value?: string): string {
  const raw = value?.trim().replace(/\/$/, "") ?? "";
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && url.origin === raw) return url.origin;
  } catch {
    // Report configuration errors without exposing the configured value.
  }
  throw new Error("Configure the share service with an HTTPS origin only.");
}
